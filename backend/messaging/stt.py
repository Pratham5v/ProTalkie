"""
Stage 1 Baseline Speech-to-Text (STT) inference module.
Uses unquantized float32 faster-whisper on CPU with no VAD pre-filtering,
running asynchronously in a background daemon thread so Talkie upload & FCM
delivery latency remain unaffected.
"""

from __future__ import annotations

import logging
import os
import threading
import time
from functools import lru_cache
from pathlib import Path
from typing import Any

from django.conf import settings
from django.db import close_old_connections

logger = logging.getLogger(__name__)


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


def transcribe_audio_file(file_path: str | Path, duration_ms: int | None = None) -> dict[str, Any]:
    model = get_whisper_model()
    t0 = time.perf_counter()
    segments, info = model.transcribe(str(file_path), vad_filter=False)
    text = " ".join(seg.text.strip() for seg in segments if seg.text.strip()).strip()
    asr_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    rtf = round(asr_ms / float(duration_ms), 4) if duration_ms and duration_ms > 0 else None
    return {
        "transcript": text,
        "language": getattr(info, "language", None),
        "asr_ms": asr_ms,
        "audio_duration_ms": duration_ms,
        "rtf": rtf,
        "model": settings.STT_MODEL_SIZE,
        "compute_type": settings.STT_COMPUTE_TYPE,
        "vad_enabled": False,
    }


def _run_talkie_transcription(message_id: str, temp_path: str, duration_ms: int | None) -> None:
    from .models import Message

    close_old_connections()
    try:
        result = transcribe_audio_file(temp_path, duration_ms=duration_ms)
        Message.objects.filter(pk=message_id).update(
            transcript=result["transcript"],
            transcript_status="completed",
            transcript_meta={
                "model": result["model"],
                "compute_type": result["compute_type"],
                "vad_enabled": result["vad_enabled"],
                "asr_ms": result["asr_ms"],
                "audio_duration_ms": result["audio_duration_ms"],
                "rtf": result["rtf"],
                "language": result["language"],
            },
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
