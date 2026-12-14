"""Request-local first-window encoder reuse adapter for faster-whisper 1.2.1.

Avoids modifying site-packages or forking faster-whisper by isolating private-API
calls (`feature_extractor`, `encode`, `model.detect_language`, `generate_segments`,
`Tokenizer`, `TranscriptionOptions`, `get_suppressed_tokens`) in one adapter.

Upstream attribution:
  SYSTRAN/faster-whisper PR #1745 ("Reuse the encoder output of language
  detection for the first window") identified the same redundant encoder pass
  and first-window Mel-frame alignment (`features[:, :content_frames]`).

Compatibility:
  Tested and pinned for `faster-whisper==1.2.1` (`ctranslate2==4.9.3`).
  Uses an experimental language-probability heuristic guard (`min_lang_prob=0.5`);
  this heuristic does not guarantee accurate language detection and falls back to
  public `WhisperModel.transcribe()` on low-confidence clips.
"""

from __future__ import annotations

import logging
from typing import Any, Iterable, Optional, Tuple

import numpy as np
from faster_whisper.audio import pad_or_trim
from faster_whisper.tokenizer import Tokenizer
from faster_whisper.transcribe import (
    Segment,
    TranscriptionInfo,
    TranscriptionOptions,
    get_suppressed_tokens,
)

logger = logging.getLogger(__name__)

SUPPORTED_FASTER_WHISPER_VERSION = "1.2.1"

DEFAULT_TEMPERATURES = [0.0, 0.2, 0.4, 0.6, 0.8, 1.0]
DEFAULT_PREPEND_PUNCTUATIONS = "\"'“¿([{-"
DEFAULT_APPEND_PUNCTUATIONS = "\"'.。,，!！?？:：”)]}、"


def _build_transcription_options(
    tokenizer: Tokenizer,
    *,
    beam_size: int,
    temperature: float | list[float] | tuple[float, ...],
    clip_timestamps: str | list[float],
    multilingual: bool,
) -> TranscriptionOptions:
    temps = list(temperature) if isinstance(temperature, (list, tuple)) else [temperature]
    return TranscriptionOptions(
        beam_size=beam_size,
        best_of=5,
        patience=1,
        length_penalty=1,
        repetition_penalty=1,
        no_repeat_ngram_size=0,
        log_prob_threshold=-1.0,
        no_speech_threshold=0.6,
        compression_ratio_threshold=2.4,
        condition_on_previous_text=True,
        prompt_reset_on_temperature=0.5,
        temperatures=temps,
        initial_prompt=None,
        prefix=None,
        suppress_blank=True,
        suppress_tokens=get_suppressed_tokens(tokenizer, [-1]),
        without_timestamps=False,
        max_initial_timestamp=1.0,
        word_timestamps=False,
        prepend_punctuations=DEFAULT_PREPEND_PUNCTUATIONS,
        append_punctuations=DEFAULT_APPEND_PUNCTUATIONS,
        multilingual=multilingual,
        max_new_tokens=None,
        clip_timestamps=clip_timestamps,
        hallucination_silence_threshold=None,
        hotwords=None,
    )


def _fallback_reason(
    model: Any,
    *,
    language: Optional[str],
    vad_filter: bool,
    clip_timestamps: str | list[float],
    multilingual: bool,
    language_detection_segments: int,
) -> Optional[str]:
    if language is not None:
        return "explicit_language"
    if vad_filter:
        return "vad_filter_enabled"
    if clip_timestamps != "0":
        return "non_default_clip_timestamps"
    if multilingual:
        return "multilingual_per_segment"
    if language_detection_segments != 1:
        return "multi_segment_lang_detect"
    if not bool(getattr(getattr(model, "model", None), "is_multilingual", False)):
        return "non_multilingual_model"
    required = ("feature_extractor", "encode", "generate_segments", "hf_tokenizer")
    if not all(hasattr(model, attr) for attr in required) or not hasattr(model.model, "detect_language"):
        return "incompatible_private_api"
    return None


def transcribe_with_encoder_reuse(
    model: Any,
    audio: np.ndarray,
    *,
    beam_size: int = 5,
    language: Optional[str] = None,
    temperature: float | list[float] | tuple[float, ...] = DEFAULT_TEMPERATURES,
    clip_timestamps: str | list[float] = "0",
    multilingual: bool = False,
    language_detection_segments: int = 1,
    language_detection_threshold: float = 0.5,
    min_lang_prob: Optional[float] = 0.5,
    chunk_length: Optional[int] = None,
    vad_filter: bool = False,
    meta_out: Optional[dict[str, Any]] = None,
) -> Tuple[Iterable[Segment], TranscriptionInfo]:
    """Transcribe a 16 kHz waveform reusing window-0 encoder output for language detection.

    Strictly request-local: no encoder outputs or languages are cached across calls.
    Falls back to public `model.transcribe(...)` for unsupported configs or when
    `language_probability < min_lang_prob` (experimental heuristic guard).
    """
    def _set_meta(applied: bool, reason: Optional[str], lang: Optional[str] = None, prob: Optional[float] = None):
        if meta_out is not None:
            meta_out.update({
                "encoder_reuse_requested": True,
                "encoder_reuse_applied": applied,
                "encoder_reuse_fallback_reason": reason,
                "detected_language": lang,
                "language_probability": round(float(prob), 4) if prob is not None else None,
            })

    def _public_fallback(reason: str, det_lang: Optional[str] = None, det_prob: Optional[float] = None):
        segs, info = model.transcribe(
            audio,
            language=language,
            beam_size=beam_size,
            temperature=temperature,
            clip_timestamps=clip_timestamps,
            multilingual=multilingual,
            vad_filter=vad_filter,
            chunk_length=chunk_length,
            language_detection_segments=language_detection_segments,
            language_detection_threshold=language_detection_threshold,
        )
        _set_meta(
            False,
            reason,
            getattr(info, "language", det_lang),
            getattr(info, "language_probability", det_prob),
        )
        return segs, info

    reason = _fallback_reason(
        model,
        language=language,
        vad_filter=vad_filter,
        clip_timestamps=clip_timestamps,
        multilingual=multilingual,
        language_detection_segments=language_detection_segments,
    )
    if reason is not None:
        return _public_fallback(reason)

    sampling_rate = model.feature_extractor.sampling_rate
    duration = float(audio.shape[0]) / float(sampling_rate)
    features = model.feature_extractor(audio, chunk_length=chunk_length)

    # Match generate_segments() window 0 exactly: content_frames = features.shape[-1] - 1.
    content_frames = features.shape[-1] - 1
    if content_frames <= 0:
        return _public_fallback("empty_or_short_features")

    segment_size = min(model.feature_extractor.nb_max_frames, content_frames)
    first_window = pad_or_trim(features[:, :segment_size])

    # Request-local StorageView; passed only to window 0 of generate_segments().
    encoder_output = model.encode(first_window)
    results = model.model.detect_language(encoder_output)[0]
    all_language_probs = [(token[2:-2], float(prob)) for (token, prob) in results]
    detected_language, language_probability = all_language_probs[0]

    if min_lang_prob is not None and language_probability < min_lang_prob:
        logger.debug(
            "Encoder reuse skipped: detected language=%s prob=%.4f < min_lang_prob=%.4f",
            detected_language,
            language_probability,
            min_lang_prob,
        )
        return _public_fallback("low_language_probability", detected_language, language_probability)

    tokenizer = Tokenizer(
        model.hf_tokenizer,
        model.model.is_multilingual,
        task="transcribe",
        language=detected_language,
    )
    options = _build_transcription_options(
        tokenizer,
        beam_size=beam_size,
        temperature=temperature,
        clip_timestamps=clip_timestamps,
        multilingual=multilingual,
    )
    segments = model.generate_segments(
        features,
        tokenizer,
        options,
        False,
        encoder_output,
    )
    info = TranscriptionInfo(
        language=detected_language,
        language_probability=language_probability,
        duration=duration,
        duration_after_vad=duration,
        transcription_options=options,
        vad_options=None,
        all_language_probs=all_language_probs,
    )
    _set_meta(True, None, detected_language, language_probability)
    return segments, info
