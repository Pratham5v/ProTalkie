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
  Falls back to public `WhisperModel.transcribe()` whenever preconditions are
  not met or if an incompatible internal signature raises AttributeError/TypeError.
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
    chunk_length: Optional[int] = None,
    vad_filter: bool = False,
) -> Tuple[Iterable[Segment], TranscriptionInfo]:
    """Transcribe a 16 kHz waveform reusing window-0 encoder output for language detection.

    Strictly request-local: no encoder outputs or languages are cached across calls.
    Falls back to public `model.transcribe(...)` for any unsupported configuration.
    """
    can_reuse = (
        language is None
        and not vad_filter
        and clip_timestamps == "0"
        and not multilingual
        and language_detection_segments == 1
        and bool(getattr(getattr(model, "model", None), "is_multilingual", False))
    )
    if not can_reuse:
        return model.transcribe(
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

    try:
        sampling_rate = model.feature_extractor.sampling_rate
        duration = float(audio.shape[0]) / float(sampling_rate)
        features = model.feature_extractor(audio, chunk_length=chunk_length)

        # Match generate_segments() window 0 exactly: content_frames = features.shape[-1] - 1.
        content_frames = features.shape[-1] - 1
        if content_frames <= 0:
            return model.transcribe(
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

        segment_size = min(model.feature_extractor.nb_max_frames, content_frames)
        first_window = pad_or_trim(features[:, :segment_size])

        # Request-local StorageView; passed only to window 0 of generate_segments().
        encoder_output = model.encode(first_window)
        results = model.model.detect_language(encoder_output)[0]
        all_language_probs = [(token[2:-2], float(prob)) for (token, prob) in results]
        detected_language, language_probability = all_language_probs[0]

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
        return segments, info
    except (AttributeError, TypeError) as exc:
        logger.warning(
            "Encoder reuse adapter incompatible with faster-whisper runtime (%s); "
            "falling back to public model.transcribe().",
            exc,
        )
        return model.transcribe(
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
