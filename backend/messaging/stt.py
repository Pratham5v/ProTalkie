"""
Stage 3B Speech-to-Text (STT) inference module.
Supports configurable VAD modes: 'off', 'builtin', and 'explicit' (default).

In 'explicit' mode:
  1. Decode & resample audio once to 16 kHz mono float32.
  2. Run bundled Silero VAD (silero_vad_v6.onnx via ONNX Runtime) explicitly.
  3. If 0 speech segments are detected, short-circuit immediately as 'no_speech'
     without initializing or invoking Whisper (no feature extraction, no language detection).
  4. Otherwise collect retained speech chunks, run Whisper with vad_filter=False,
     consume segments, and restore timestamps to the original audio timeline.

Compatibility note: Encapsulates faster-whisper==1.2.1 internal VAD/audio APIs
(decode_audio, VadOptions, get_speech_timestamps, collect_chunks, restore_speech_timestamps).
"""

from __future__ import annotations

import logging
import os
import threading
import time
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np
from django.conf import settings

from messaging.asr.encoder_reuse import transcribe_with_encoder_reuse
from django.db import close_old_connections

logger = logging.getLogger(__name__)

TARGET_VAD_SAMPLE_RATE = 16000


def resolve_vad_mode() -> str:
    mode = getattr(settings, "STT_VAD_MODE", "").strip().lower()
    if mode in ("off", "builtin", "explicit"):
        return mode
    return "builtin" if getattr(settings, "STT_VAD_FILTER", True) else "off"


@lru_cache(maxsize=1)
def get_whisper_model():
    from faster_whisper import WhisperModel

    return WhisperModel(
        settings.STT_MODEL_SIZE,
        device="cpu",
        compute_type=settings.STT_COMPUTE_TYPE,
        cpu_threads=settings.STT_CPU_THREADS,
        num_workers=1,
    )


def warmup_vad_runtime() -> None:
    """Warm up bundled Silero VAD ONNX Runtime session with a 512-sample silent frame."""
    from faster_whisper.vad import get_vad_model

    vad_model = get_vad_model()
    vad_model(np.zeros(512, dtype=np.float32))


def _serialize_segments(segments: list[Any]) -> list[dict[str, Any]]:
    return [
        {
            "start": round(float(s.start), 3),
            "end": round(float(s.end), 3),
            "text": s.text,
            "token_count": len(getattr(s, "tokens", []) or []),
            "avg_logprob": round(float(s.avg_logprob), 4) if getattr(s, "avg_logprob", None) is not None else None,
            "compression_ratio": round(float(s.compression_ratio), 4) if getattr(s, "compression_ratio", None) is not None else None,
            "no_speech_prob": round(float(s.no_speech_prob), 4) if getattr(s, "no_speech_prob", None) is not None else None,
            "temperature": float(s.temperature) if getattr(s, "temperature", None) is not None else None,
        }
        for s in segments
    ]


def _transcribe_explicit_vad(file_path: str | Path, model_loader=get_whisper_model, reuse_encoder: bool | None = None) -> dict[str, Any]:
    from faster_whisper.audio import decode_audio
    from faster_whisper.transcribe import restore_speech_timestamps
    from faster_whisper.vad import VadOptions, collect_chunks, get_speech_timestamps

    t_pipe0 = time.perf_counter()

    # 1. Decode & resample once
    t_dec0 = time.perf_counter()
    audio = decode_audio(str(file_path), sampling_rate=TARGET_VAD_SAMPLE_RATE)
    audio_decode_ms = round((time.perf_counter() - t_dec0) * 1000.0, 2)
    orig_dur_ms = round((audio.shape[0] / float(TARGET_VAD_SAMPLE_RATE)) * 1000.0, 2)

    # 2. Explicit Silero VAD with exact default VadOptions
    t_vad0 = time.perf_counter()
    vad_options = VadOptions()
    speech_chunks = get_speech_timestamps(audio, vad_options)
    vad_ms = round((time.perf_counter() - t_vad0) * 1000.0, 2)

    # 3. Short-circuit immediately when no speech is detected
    if not speech_chunks:
        pipeline_ms = round((time.perf_counter() - t_pipe0) * 1000.0, 2)
        pipeline_rtf = round(pipeline_ms / orig_dur_ms, 4) if orig_dur_ms > 0 else None
        return {
            "transcript": "",
            "language": None,
            "vad_mode": "explicit",
            "vad_enabled": True,
            "asr_invoked": False,
            "is_no_speech": True,
            "speech_segment_count": 0,
            "speech_chunks": [],
            "segments": [],
            "audio_decode_ms": audio_decode_ms,
            "vad_ms": vad_ms,
            "audio_collect_ms": None,
            "asr_ms": None,
            "postprocess_ms": None,
            "pipeline_ms": pipeline_ms,
            "original_audio_duration_ms": orig_dur_ms,
            "retained_audio_duration_ms": 0.0,
            "pipeline_rtf": pipeline_rtf,
            "asr_rtf": None,
            "model": settings.STT_MODEL_SIZE,
            "compute_type": settings.STT_COMPUTE_TYPE,
        }

    # 4. Collect retained waveform
    t_col0 = time.perf_counter()
    audio_chunks, _ = collect_chunks(audio, speech_chunks)
    retained_audio = np.concatenate(audio_chunks, axis=0)
    audio_collect_ms = round((time.perf_counter() - t_col0) * 1000.0, 2)
    retained_dur_ms = round((retained_audio.shape[0] / float(TARGET_VAD_SAMPLE_RATE)) * 1000.0, 2)

    # 5. Whisper inference (vad_filter=False; includes feature extraction, lang detect, encoder/decoder)
    model = model_loader()
    t_asr0 = time.perf_counter()
    beam_size = getattr(settings, 'STT_BEAM_SIZE', 5)
    temperatures = getattr(settings, 'STT_TEMPERATURES', [0.0, 0.2, 0.4, 0.6, 0.8, 1.0])
    use_reuse = getattr(settings, 'STT_REUSE_ENCODER', False) if reuse_encoder is None else reuse_encoder
    min_lang_prob = getattr(settings, 'STT_REUSE_ENCODER_MIN_LANG_PROB', 0.5)
    reuse_meta: dict[str, Any] = {
        'encoder_reuse_requested': use_reuse,
        'encoder_reuse_applied': False,
        'encoder_reuse_fallback_reason': None if use_reuse else 'disabled',
    }
    if use_reuse:
        seg_iter, info = transcribe_with_encoder_reuse(
            model, retained_audio, beam_size=beam_size, temperature=temperatures, min_lang_prob=min_lang_prob, meta_out=reuse_meta
        )
    else:
        seg_iter, info = model.transcribe(retained_audio, vad_filter=False, beam_size=beam_size, temperature=temperatures)
    raw_segments = list(seg_iter)
    asr_ms = round((time.perf_counter() - t_asr0) * 1000.0, 2)

    # 6. Postprocess: restore timestamps to original audio timeline and join text
    t_post0 = time.perf_counter()
    restored = list(restore_speech_timestamps(raw_segments, speech_chunks, TARGET_VAD_SAMPLE_RATE))
    text = " ".join(seg.text.strip() for seg in restored if seg.text.strip()).strip()
    postprocess_ms = round((time.perf_counter() - t_post0) * 1000.0, 2)

    pipeline_ms = round((time.perf_counter() - t_pipe0) * 1000.0, 2)
    pipeline_rtf = round(pipeline_ms / orig_dur_ms, 4) if orig_dur_ms > 0 else None
    asr_rtf = round(asr_ms / orig_dur_ms, 4) if orig_dur_ms > 0 else None

    return {
        "transcript": text,
        "language": getattr(info, "language", None),
        "vad_mode": "explicit",
        "beam_size": beam_size,
        "temperatures": temperatures,
        "reuse_encoder": use_reuse,
        "encoder_reuse_requested": reuse_meta["encoder_reuse_requested"],
        "encoder_reuse_applied": reuse_meta["encoder_reuse_applied"],
        "encoder_reuse_fallback_reason": reuse_meta["encoder_reuse_fallback_reason"],
        "language_probability": round(float(getattr(info, "language_probability", 0.0)), 4) if getattr(info, "language_probability", None) is not None else None,
        "vad_enabled": True,
        "asr_invoked": True,
        "is_no_speech": False,
        "speech_segment_count": len(speech_chunks),
        "speech_chunks": speech_chunks,
        "segments": _serialize_segments(restored),
        "audio_decode_ms": audio_decode_ms,
        "vad_ms": vad_ms,
        "audio_collect_ms": audio_collect_ms,
        "asr_ms": asr_ms,
        "postprocess_ms": postprocess_ms,
        "pipeline_ms": pipeline_ms,
        "original_audio_duration_ms": orig_dur_ms,
        "retained_audio_duration_ms": retained_dur_ms,
        "pipeline_rtf": pipeline_rtf,
        "asr_rtf": asr_rtf,
        "model": settings.STT_MODEL_SIZE,
        "compute_type": settings.STT_COMPUTE_TYPE,
    }


def transcribe_audio_file(file_path: str | Path, duration_ms: int | None = None) -> dict[str, Any]:
    vad_mode = resolve_vad_mode()
    if vad_mode == "explicit":
        return _transcribe_explicit_vad(file_path)

    model = get_whisper_model()
    vad_enabled = vad_mode == "builtin"
    t0 = time.perf_counter()
    beam_size = getattr(settings, 'STT_BEAM_SIZE', 5)
    temperatures = getattr(settings, 'STT_TEMPERATURES', [0.0, 0.2, 0.4, 0.6, 0.8, 1.0])
    segments, info = model.transcribe(str(file_path), vad_filter=vad_enabled, beam_size=beam_size, temperature=temperatures)
    raw_segments = list(segments)
    text = " ".join(seg.text.strip() for seg in raw_segments if seg.text.strip()).strip()
    pipeline_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    orig_dur_ms = round(float(getattr(info, "duration", 0.0)) * 1000.0, 2) or (float(duration_ms) if duration_ms else 0.0)
    retained_dur_ms = round(float(getattr(info, "duration_after_vad", orig_dur_ms / 1000.0)) * 1000.0, 2)
    pipeline_rtf = round(pipeline_ms / orig_dur_ms, 4) if orig_dur_ms > 0 else None
    is_no_speech = vad_enabled and retained_dur_ms == 0.0 and not text

    return {
        "transcript": text,
        "language": getattr(info, "language", None),
        "vad_mode": vad_mode,
        "beam_size": beam_size,
        "vad_enabled": vad_enabled,
        "asr_invoked": True,
        "is_no_speech": is_no_speech,
        "speech_segment_count": None,
        "segments": _serialize_segments(raw_segments),
        "audio_decode_ms": None,
        "vad_ms": None,
        "audio_collect_ms": None,
        "asr_ms": None if vad_enabled else pipeline_ms,
        "postprocess_ms": None,
        "pipeline_ms": pipeline_ms,
        "original_audio_duration_ms": orig_dur_ms,
        "retained_audio_duration_ms": retained_dur_ms,
        "pipeline_rtf": pipeline_rtf,
        "asr_rtf": None if vad_enabled else pipeline_rtf,
        "model": settings.STT_MODEL_SIZE,
        "compute_type": settings.STT_COMPUTE_TYPE,
    }


def _run_talkie_transcription(message_id: str, temp_path: str, duration_ms: int | None) -> None:
    from .models import Message

    close_old_connections()
    try:
        result = transcribe_audio_file(temp_path, duration_ms=duration_ms)
        status = "no_speech" if result["is_no_speech"] else "completed"
        meta = {
            "model": result["model"],
            "compute_type": result["compute_type"],
            "vad_mode": result["vad_mode"],
            "vad_enabled": result["vad_enabled"],
            "asr_invoked": result["asr_invoked"],
            "speech_segment_count": result["speech_segment_count"],
            "audio_decode_ms": result["audio_decode_ms"],
            "vad_ms": result["vad_ms"],
            "audio_collect_ms": result["audio_collect_ms"],
            "asr_ms": result["asr_ms"],
            "postprocess_ms": result["postprocess_ms"],
            "pipeline_ms": result["pipeline_ms"],
            "original_audio_duration_ms": result["original_audio_duration_ms"],
            "retained_audio_duration_ms": result["retained_audio_duration_ms"],
            "pipeline_rtf": result["pipeline_rtf"],
            "asr_rtf": result["asr_rtf"],
            "language": result["language"],
        }
        Message.objects.filter(pk=message_id).update(
            transcript=result["transcript"],
            transcript_status=status,
            transcript_meta=meta,
        )
    except Exception:
        logger.warning("Talkie transcription failed for %s", message_id, exc_info=True)
        Message.objects.filter(pk=message_id).update(transcript_status="failed")
    finally:
        close_old_connections()
        try:
            os.remove(temp_path)
        except OSError:
            pass


def enqueue_talkie_transcription(message_id, temp_path: str, duration_ms: int | None) -> None:
    threading.Thread(
        target=_run_talkie_transcription,
        args=(str(message_id), temp_path, duration_ms),
        daemon=True,
    ).start()
