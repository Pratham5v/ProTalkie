#!/usr/bin/env python3
"""
Build a deterministic, reproducible 75-clip evaluation dataset (+ 15-clip held-out subset)
matching the Walkie Talkie mobile app's exact audio recording format:
  - Container: M4A (MPEG-4)
  - Codec: AAC-LC
  - Sample rate: 22,050 Hz
  - Channels: 1 (mono)
  - Bitrate: 32 kbps

Original lossless source files are preserved under raw/.
All augmentations are performed in lossless PCM before the single final AAC encode.
"""

from __future__ import annotations

import argparse
import io
import json
import math
import os
import random
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf
from datasets import Audio, load_dataset
from huggingface_hub import HfApi, hf_hub_download

# Pinned upstream dataset metadata
UPSTREAM_SOURCES = {
    "librispeech_clean": {
        "repo_id": "openslr/librispeech_asr",
        "config": "clean",
        "split": "test",
        "revision": "71cacbfb7e2354c4226d01e70d77d5fca3d04ba1",
        "license": "cc-by-4.0",
    },
    "librispeech_other": {
        "repo_id": "openslr/librispeech_asr",
        "config": "other",
        "split": "test",
        "revision": "71cacbfb7e2354c4226d01e70d77d5fca3d04ba1",
        "license": "cc-by-4.0",
    },
    "monsoon_en_in": {
        "repo_id": "VoiceArena/MonsoonASR-Open-ASR-leaderboard-en-IN",
        "config": "default",
        "split": "test",
        "revision": "bc1da7b42ef6e2853123c97bf6d22067e4802d11",
        "license": "cc-by-4.0",
    },
    "musan_noise": {
        "repo_id": "FluidInference/musan",
        "config": "noise",
        "split": "noise",
        "revision": "3edcfdf89b56dbe6a395ff29f9c29489e03d1321",
        "license": "cc-by-4.0 (OpenSLR SLR17; FreeSound Public Domain & SoundBible CC)",
    },
}

TARGET_SAMPLE_RATE = 22050
TARGET_CHANNELS = 1
TARGET_BITRATE = "32k"

# Keywords to exclude from MUSAN noise so non-speech clips contain no intelligible speech
SPEECH_EXCLUSION_KEYWORDS = (
    "speech",
    "talk",
    "voice",
    "crowd",
    "chatter",
    "babble",
    "sing",
    "laugh",
    "scream",
    "whisper",
    "conversation",
    "dialogue",
    "announcer",
    "radio",
    "tv",
)


def resolve_bin(name: str) -> tuple[str, bool]:
    """Return (executable_path, is_windows_exe)."""
    if shutil.which(name):
        return name, False
    win_name = f"{name}.exe"
    if shutil.which(win_name):
        return win_name, True
    raise RuntimeError(f"Required binary '{name}' (or '{win_name}') not found in PATH.")


def to_tool_path(path: Path, is_win_exe: bool) -> str:
    if not is_win_exe:
        return str(path)
    out = subprocess.check_output(["wslpath", "-w", str(path)], text=True).strip()
    return out


def encode_to_m4a(src_path: Path, dst_path: Path, ffmpeg_bin: str, is_win: bool, force: bool) -> None:
    if dst_path.exists() and not force:
        return
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg_bin,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        to_tool_path(src_path, is_win),
        "-vn",
        "-ar",
        str(TARGET_SAMPLE_RATE),
        "-ac",
        str(TARGET_CHANNELS),
        "-c:a",
        "aac",
        "-b:a",
        TARGET_BITRATE,
        "-movflags",
        "+faststart",
        to_tool_path(dst_path, is_win),
    ]
    subprocess.run(cmd, check=True)


def probe_audio(path: Path, ffprobe_bin: str, is_win: bool) -> dict[str, Any]:
    cmd = [
        ffprobe_bin,
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        to_tool_path(path, is_win),
    ]
    raw = subprocess.check_output(cmd, text=True)
    info = json.loads(raw)
    stream = next((s for s in info.get("streams", []) if s.get("codec_type") == "audio"), {})
    fmt = info.get("format", {})
    dur_s = float(stream.get("duration") or fmt.get("duration") or 0.0)
    return {
        "container": fmt.get("format_name", ""),
        "codec_name": stream.get("codec_name", ""),
        "sample_rate": int(stream.get("sample_rate") or 0),
        "channels": int(stream.get("channels") or 0),
        "bit_rate": int(stream.get("bit_rate") or fmt.get("bit_rate") or 0),
        "duration_ms": int(round(dur_s * 1000)),
    }


def read_audio_mono_float(path: Path) -> tuple[np.ndarray, int]:
    data, sr = sf.read(str(path), dtype="float32", always_2d=True)
    mono = data.mean(axis=1)
    return mono, sr


def resample_linear(audio: np.ndarray, orig_sr: int, target_sr: int) -> np.ndarray:
    if orig_sr == target_sr or len(audio) == 0:
        return audio
    new_len = int(round(len(audio) * target_sr / orig_sr))
    old_idx = np.linspace(0.0, len(audio) - 1, num=len(audio), dtype=np.float64)
    new_idx = np.linspace(0.0, len(audio) - 1, num=new_len, dtype=np.float64)
    return np.interp(new_idx, old_idx, audio).astype(np.float32)


def active_rms(audio: np.ndarray) -> float:
    """Compute RMS over active frames (> -40 dB relative to peak) so silence padding doesn't skew SNR."""
    if len(audio) == 0:
        return 0.0
    peak = float(np.max(np.abs(audio)))
    if peak < 1e-7:
        return 0.0
    mask = np.abs(audio) >= (peak * 0.01)
    active = audio[mask] if np.any(mask) else audio
    return float(np.sqrt(np.mean(np.square(active), dtype=np.float64)))


def mix_at_snr(speech: np.ndarray, noise: np.ndarray, snr_db: float) -> tuple[np.ndarray, float]:
    if len(noise) == 0:
        raise ValueError("Noise array is empty")
    if len(noise) < len(speech):
        reps = int(math.ceil(len(speech) / len(noise)))
        noise = np.tile(noise, reps)
    noise_seg = noise[: len(speech)].copy()

    s_rms = active_rms(speech)
    n_rms = float(np.sqrt(np.mean(np.square(noise_seg), dtype=np.float64)))
    if s_rms < 1e-7 or n_rms < 1e-7:
        return speech.copy(), 0.0

    target_n_rms = s_rms / (10.0 ** (snr_db / 20.0))
    scaled_noise = noise_seg * (target_n_rms / n_rms)
    mixed = speech + scaled_noise

    peak = float(np.max(np.abs(mixed)))
    if peak > 0.98:
        mixed = mixed * (0.98 / peak)
    actual_snr = 20.0 * math.log10(s_rms / float(np.sqrt(np.mean(np.square(scaled_noise), dtype=np.float64))))
    return mixed.astype(np.float32), round(actual_snr, 2)


def sample_speech_from_hf(
    source_key: str,
    total_needed: int,
    min_dur_s: float,
    max_dur_s: float,
    raw_dir: Path,
    rng: random.Random,
    scan_limit: int = 400,
) -> list[dict[str, Any]]:
    meta = UPSTREAM_SOURCES[source_key]
    ds = load_dataset(
        meta["repo_id"],
        meta["config"],
        split=meta["split"],
        revision=meta["revision"],
        streaming=True,
    ).cast_column("audio", Audio(decode=False))

    candidates: list[dict[str, Any]] = []
    seen_speakers: set[str] = set()

    for idx, row in enumerate(ds):
        if idx >= scan_limit and len(candidates) >= total_needed * 3:
            break
        audio_info = row["audio"]
        raw_bytes = audio_info.get("bytes")
        orig_path = audio_info.get("path") or f"{row['id']}.wav"
        ext = Path(orig_path).suffix.lower() or ".wav"
        if not raw_bytes:
            continue

        # Measure duration losslessly in memory
        try:
            with sf.SoundFile(io.BytesIO(raw_bytes)) as f:
                dur_s = len(f) / float(f.samplerate)
        except Exception:
            continue

        if not (min_dur_s <= dur_s <= max_dur_s):
            continue

        text = (row.get("text") or "").strip()
        if not text:
            continue

        spk = str(row.get("speaker_id") or "")
        candidates.append(
            {
                "original_sample_id": str(row["id"]),
                "speaker_id": spk or None,
                "text": text,
                "duration_s": dur_s,
                "ext": ext,
                "raw_bytes": raw_bytes,
                "language": "en-IN" if source_key == "monsoon_en_in" else "en",
            }
        )
        if spk:
            seen_speakers.add(spk)

    if len(candidates) < total_needed:
        raise RuntimeError(f"Only found {len(candidates)} candidates for {source_key}, needed {total_needed}.")

    # Deterministic shuffle, preferring speaker diversity where available
    rng.shuffle(candidates)
    selected: list[dict[str, Any]] = []
    used_speakers: set[str] = set()
    # First pass: unique speakers
    for c in candidates:
        if len(selected) >= total_needed:
            break
        if c["speaker_id"] and c["speaker_id"] not in used_speakers:
            selected.append(c)
            used_speakers.add(c["speaker_id"])
    # Second pass: fill remaining if fewer unique speakers than total_needed
    if len(selected) < total_needed:
        selected_ids = {c["original_sample_id"] for c in selected}
        for c in candidates:
            if len(selected) >= total_needed:
                break
            if c["original_sample_id"] not in selected_ids:
                selected.append(c)

    # Save raw files deterministically
    src_raw_dir = raw_dir / source_key
    src_raw_dir.mkdir(parents=True, exist_ok=True)
    for c in selected:
        raw_path = src_raw_dir / f"{c['original_sample_id']}{c['ext']}"
        if not raw_path.exists():
            raw_path.write_bytes(c["raw_bytes"])
        c["raw_path"] = raw_path
        del c["raw_bytes"]

    return selected


def parse_musan_annotations(text: str) -> dict[str, str]:
    annotations: dict[str, str] = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split(None, 1)
        if len(parts) == 2:
            annotations[parts[0]] = parts[1].lower()
    return annotations


def sample_musan_noise(
    count: int,
    raw_dir: Path,
    rng: random.Random,
    trim_min_s: float = 4.0,
    trim_max_s: float = 7.0,
) -> list[dict[str, Any]]:
    meta = UPSTREAM_SOURCES["musan_noise"]
    api = HfApi()
    repo_files = api.list_repo_files(meta["repo_id"], repo_type="dataset", revision=meta["revision"])

    # Download ANNOTATIONS & LICENSE files for provenance
    src_raw_dir = raw_dir / "musan_noise"
    src_raw_dir.mkdir(parents=True, exist_ok=True)
    annotations: dict[str, str] = {}
    for subdir in ("noise/free-sound", "noise/sound-bible"):
        for doc_name in ("ANNOTATIONS", "LICENSE"):
            rel = f"{subdir}/{doc_name}"
            if rel in repo_files:
                local = Path(
                    hf_hub_download(
                        repo_id=meta["repo_id"],
                        filename=rel,
                        repo_type="dataset",
                        revision=meta["revision"],
                    )
                )
                target_doc = src_raw_dir / f"{subdir.replace('/', '_')}_{doc_name}"
                shutil.copyfile(local, target_doc)
                if doc_name == "ANNOTATIONS":
                    annotations.update(parse_musan_annotations(local.read_text(errors="ignore")))

    wav_files = sorted(f for f in repo_files if f.startswith("noise/") and f.endswith(".wav"))
    clean_wavs = []
    for f in wav_files:
        stem = Path(f).stem
        desc = annotations.get(stem, "") + " " + f.lower()
        if any(kw in desc for kw in SPEECH_EXCLUSION_KEYWORDS):
            continue
        clean_wavs.append((f, annotations.get(stem, "")))

    rng.shuffle(clean_wavs)
    chosen = clean_wavs[:count]
    results: list[dict[str, Any]] = []
    for rel_path, desc in chosen:
        cached = Path(
            hf_hub_download(
                repo_id=meta["repo_id"],
                filename=rel_path,
                repo_type="dataset",
                revision=meta["revision"],
            )
        )
        raw_out = src_raw_dir / Path(rel_path).name
        if not raw_out.exists():
            shutil.copyfile(cached, raw_out)
        with sf.SoundFile(str(raw_out)) as f:
            dur_s = len(f) / float(f.samplerate)
        clip_dur_s = round(rng.uniform(trim_min_s, min(trim_max_s, max(trim_min_s, dur_s))), 2)
        results.append(
            {
                "original_sample_id": Path(rel_path).stem,
                "repo_path": rel_path,
                "annotation": desc or "unannotated environmental noise",
                "raw_path": raw_out,
                "target_trim_s": min(clip_dur_s, dur_s),
            }
        )
    return results


def build_record(
    sample_id: str,
    parent_sample_id: str | None,
    source_key: str | None,
    original_sample_id: str,
    speaker_id: str | None,
    bucket: str,
    language: str,
    raw_path: Path | None,
    m4a_path: Path,
    base_dir: Path,
    transcript: str,
    has_speech: bool,
    augmentation: dict[str, Any] | None,
    ffprobe_bin: str,
    is_win: bool,
) -> dict[str, Any]:
    fmt = probe_audio(m4a_path, ffprobe_bin, is_win)
    if source_key:
        src_meta = dict(UPSTREAM_SOURCES[source_key])
    else:
        src_meta = {
            "repo_id": "programmatic/digital-silence",
            "config": "pcm_zero",
            "split": "generated",
            "revision": "v1",
            "license": "CC0-1.0",
        }
    return {
        "sample_id": sample_id,
        "parent_sample_id": parent_sample_id,
        "source_dataset": src_meta,
        "original_sample_id": original_sample_id,
        "speaker_id": speaker_id,
        "bucket": bucket,
        "language": language,
        "raw_audio_path": str(raw_path.relative_to(base_dir)) if raw_path else None,
        "audio_path": str(m4a_path.relative_to(base_dir)),
        "duration_ms": fmt["duration_ms"],
        "ground_truth_transcript": transcript,
        "has_speech": has_speech,
        "augmentation": augmentation,
        "audio_format": fmt,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Build Walkie Talkie Voice AI evaluation dataset.")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--output-dir", type=Path, default=Path(__file__).resolve().parent)
    parser.add_argument("--min-duration-s", type=float, default=1.5)
    parser.add_argument("--max-duration-s", type=float, default=12.0)
    parser.add_argument("--snr-db", type=float, default=10.0)
    parser.add_argument("--pad-min-s", type=float, default=2.0)
    parser.add_argument("--pad-max-s", type=float, default=4.0)
    parser.add_argument("--force", action="store_true", help="Re-encode existing M4A files.")
    args = parser.parse_args()

    rng = random.Random(args.seed)
    base_dir: Path = args.output_dir.resolve()
    raw_dir = base_dir / "raw"
    clips_dir = base_dir / "clips"
    held_out_dir = base_dir / "held_out"
    for d in (raw_dir, clips_dir, held_out_dir):
        d.mkdir(parents=True, exist_ok=True)

    ffmpeg_bin, ffmpeg_win = resolve_bin("ffmpeg")
    ffprobe_bin, ffprobe_win = resolve_bin("ffprobe")

    print(f"[1/6] Sampling LibriSpeech test-clean (15 eval + 5 held-out)...")
    ls_clean_all = sample_speech_from_hf(
        "librispeech_clean", 20, args.min_duration_s, args.max_duration_s, raw_dir, rng
    )
    ls_clean_eval, ls_clean_held = ls_clean_all[:15], ls_clean_all[15:20]

    print(f"[2/6] Sampling LibriSpeech test-other (10 eval + 5 held-out)...")
    ls_other_all = sample_speech_from_hf(
        "librispeech_other", 15, args.min_duration_s, args.max_duration_s, raw_dir, rng
    )
    ls_other_eval, ls_other_held = ls_other_all[:10], ls_other_all[10:15]

    print(f"[3/6] Sampling Monsoon ASR en-IN test (15 eval + 5 held-out)...")
    monsoon_all = sample_speech_from_hf(
        "monsoon_en_in", 20, args.min_duration_s, args.max_duration_s, raw_dir, rng
    )
    monsoon_eval, monsoon_held = monsoon_all[:15], monsoon_all[15:20]

    print(f"[4/6] Sampling MUSAN non-speech noise (10 clips)...")
    musan_eval = sample_musan_noise(10, raw_dir, rng)

    manifest: list[dict[str, Any]] = []
    held_out_manifest: list[dict[str, Any]] = []

    speech_parents: list[dict[str, Any]] = []

    print("[5/6] Encoding primary 55 eval clips + 15 held-out clips to 22.05kHz mono 32kbps M4A...")
    # Primary speech clips (15 + 10 + 15 = 40)
    for bucket, items in (
        ("librispeech_clean", ls_clean_eval),
        ("librispeech_other", ls_other_eval),
        ("monsoon_en_in", monsoon_eval),
    ):
        for i, item in enumerate(items, start=1):
            sid = f"{bucket}_{i:03d}"
            m4a_path = clips_dir / f"{sid}.m4a"
            encode_to_m4a(item["raw_path"], m4a_path, ffmpeg_bin, ffmpeg_win, args.force)
            rec = build_record(
                sample_id=sid,
                parent_sample_id=None,
                source_key=bucket,
                original_sample_id=item["original_sample_id"],
                speaker_id=item["speaker_id"],
                bucket=bucket,
                language=item["language"],
                raw_path=item["raw_path"],
                m4a_path=m4a_path,
                base_dir=base_dir,
                transcript=item["text"],
                has_speech=True,
                augmentation=None,
                ffprobe_bin=ffprobe_bin,
                is_win=ffprobe_win,
            )
            manifest.append(rec)
            speech_parents.append({**item, "sample_id": sid, "source_key": bucket})

    # Held-out speech clips (5 + 5 + 5 = 15)
    for bucket, items in (
        ("librispeech_clean", ls_clean_held),
        ("librispeech_other", ls_other_held),
        ("monsoon_en_in", monsoon_held),
    ):
        for i, item in enumerate(items, start=1):
            sid = f"heldout_{bucket}_{i:03d}"
            m4a_path = held_out_dir / f"{sid}.m4a"
            encode_to_m4a(item["raw_path"], m4a_path, ffmpeg_bin, ffmpeg_win, args.force)
            held_out_manifest.append(
                build_record(
                    sample_id=sid,
                    parent_sample_id=None,
                    source_key=bucket,
                    original_sample_id=item["original_sample_id"],
                    speaker_id=item["speaker_id"],
                    bucket=bucket,
                    language=item["language"],
                    raw_path=item["raw_path"],
                    m4a_path=m4a_path,
                    base_dir=base_dir,
                    transcript=item["text"],
                    has_speech=True,
                    augmentation=None,
                    ffprobe_bin=ffprobe_bin,
                    is_win=ffprobe_win,
                )
            )

    # MUSAN noise non-speech clips (10)
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        for i, item in enumerate(musan_eval, start=1):
            sid = f"musan_noise_{i:03d}"
            m4a_path = clips_dir / f"{sid}.m4a"
            if not m4a_path.exists() or args.force:
                wav_data, sr = read_audio_mono_float(item["raw_path"])
                trim_samples = int(round(item["target_trim_s"] * sr))
                seg = wav_data[:trim_samples]
                tmp_wav = tmp / f"{sid}.wav"
                sf.write(str(tmp_wav), seg, sr, subtype="PCM_16")
                encode_to_m4a(tmp_wav, m4a_path, ffmpeg_bin, ffmpeg_win, True)
            manifest.append(
                build_record(
                    sample_id=sid,
                    parent_sample_id=None,
                    source_key="musan_noise",
                    original_sample_id=item["original_sample_id"],
                    speaker_id=None,
                    bucket="musan_noise",
                    language="none",
                    raw_path=item["raw_path"],
                    m4a_path=m4a_path,
                    base_dir=base_dir,
                    transcript="",
                    has_speech=False,
                    augmentation={
                        "type": "trim_segment",
                        "trim_duration_s": round(item["target_trim_s"], 2),
                        "annotation": item["annotation"],
                    },
                    ffprobe_bin=ffprobe_bin,
                    is_win=ffprobe_win,
                )
            )

        # Digital silence clips (5)
        silence_durations = [2.0, 3.0, 4.0, 5.0, 7.0]
        for i, dur_s in enumerate(silence_durations, start=1):
            sid = f"digital_silence_{i:03d}"
            m4a_path = clips_dir / f"{sid}.m4a"
            if not m4a_path.exists() or args.force:
                zeros = np.zeros(int(round(dur_s * TARGET_SAMPLE_RATE)), dtype=np.float32)
                tmp_wav = tmp / f"{sid}.wav"
                sf.write(str(tmp_wav), zeros, TARGET_SAMPLE_RATE, subtype="PCM_16")
                encode_to_m4a(tmp_wav, m4a_path, ffmpeg_bin, ffmpeg_win, True)
            manifest.append(
                build_record(
                    sample_id=sid,
                    parent_sample_id=None,
                    source_key=None,
                    original_sample_id=f"silence_{dur_s:.1f}s",
                    speaker_id=None,
                    bucket="digital_silence",
                    language="none",
                    raw_path=None,
                    m4a_path=m4a_path,
                    base_dir=base_dir,
                    transcript="",
                    has_speech=False,
                    augmentation={"type": "digital_silence", "target_duration_s": dur_s},
                    ffprobe_bin=ffprobe_bin,
                    is_win=ffprobe_win,
                )
            )

        print("[6/6] Generating 20 augmented clips (10 noisy @ ~10 dB SNR + 10 padded silence)...")
        # Select 4 clean, 3 other, 3 monsoon for noisy; and 4 clean, 3 other, 3 monsoon for padded
        clean_p = [p for p in speech_parents if p["source_key"] == "librispeech_clean"]
        other_p = [p for p in speech_parents if p["source_key"] == "librispeech_other"]
        monsoon_p = [p for p in speech_parents if p["source_key"] == "monsoon_en_in"]

        noisy_parents = clean_p[:4] + other_p[:3] + monsoon_p[:3]
        padded_parents = clean_p[4:8] + other_p[3:6] + monsoon_p[3:6]

        for i, parent in enumerate(noisy_parents, start=1):
            sid = f"noisy_10db_{i:03d}"
            m4a_path = clips_dir / f"{sid}.m4a"
            noise_item = musan_eval[(i - 1) % len(musan_eval)]
            speech_pcm, s_sr = read_audio_mono_float(parent["raw_path"])
            noise_pcm, n_sr = read_audio_mono_float(noise_item["raw_path"])
            speech_22k = resample_linear(speech_pcm, s_sr, TARGET_SAMPLE_RATE)
            noise_22k = resample_linear(noise_pcm, n_sr, TARGET_SAMPLE_RATE)
            mixed, actual_snr = mix_at_snr(speech_22k, noise_22k, args.snr_db)
            if not m4a_path.exists() or args.force:
                tmp_wav = tmp / f"{sid}.wav"
                sf.write(str(tmp_wav), mixed, TARGET_SAMPLE_RATE, subtype="PCM_16")
                encode_to_m4a(tmp_wav, m4a_path, ffmpeg_bin, ffmpeg_win, True)
            manifest.append(
                build_record(
                    sample_id=sid,
                    parent_sample_id=parent["sample_id"],
                    source_key=parent["source_key"],
                    original_sample_id=parent["original_sample_id"],
                    speaker_id=parent["speaker_id"],
                    bucket="augmented_noisy_10db",
                    language=parent["language"],
                    raw_path=parent["raw_path"],
                    m4a_path=m4a_path,
                    base_dir=base_dir,
                    transcript=parent["text"],
                    has_speech=True,
                    augmentation={
                        "type": "noise_mix",
                        "target_snr_db": args.snr_db,
                        "actual_snr_db": actual_snr,
                        "noise_source_id": noise_item["original_sample_id"],
                    },
                    ffprobe_bin=ffprobe_bin,
                    is_win=ffprobe_win,
                )
            )

        for i, parent in enumerate(padded_parents, start=1):
            sid = f"padded_silence_{i:03d}"
            m4a_path = clips_dir / f"{sid}.m4a"
            lead_s = round(rng.uniform(args.pad_min_s, args.pad_max_s), 2)
            trail_s = round(rng.uniform(args.pad_min_s, args.pad_max_s), 2)
            if not m4a_path.exists() or args.force:
                speech_pcm, s_sr = read_audio_mono_float(parent["raw_path"])
                speech_22k = resample_linear(speech_pcm, s_sr, TARGET_SAMPLE_RATE)
                lead = np.zeros(int(round(lead_s * TARGET_SAMPLE_RATE)), dtype=np.float32)
                trail = np.zeros(int(round(trail_s * TARGET_SAMPLE_RATE)), dtype=np.float32)
                padded = np.concatenate([lead, speech_22k, trail])
                tmp_wav = tmp / f"{sid}.wav"
                sf.write(str(tmp_wav), padded, TARGET_SAMPLE_RATE, subtype="PCM_16")
                encode_to_m4a(tmp_wav, m4a_path, ffmpeg_bin, ffmpeg_win, True)
            manifest.append(
                build_record(
                    sample_id=sid,
                    parent_sample_id=parent["sample_id"],
                    source_key=parent["source_key"],
                    original_sample_id=parent["original_sample_id"],
                    speaker_id=parent["speaker_id"],
                    bucket="augmented_padded_silence",
                    language=parent["language"],
                    raw_path=parent["raw_path"],
                    m4a_path=m4a_path,
                    base_dir=base_dir,
                    transcript=parent["text"],
                    has_speech=True,
                    augmentation={
                        "type": "silence_pad",
                        "leading_silence_ms": int(round(lead_s * 1000)),
                        "trailing_silence_ms": int(round(trail_s * 1000)),
                    },
                    ffprobe_bin=ffprobe_bin,
                    is_win=ffprobe_win,
                )
            )

    manifest_path = base_dir / "manifest.jsonl"
    with manifest_path.open("w", encoding="utf-8") as f:
        for row in manifest:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")

    held_out_path = base_dir / "held_out_manifest.jsonl"
    with held_out_path.open("w", encoding="utf-8") as f:
        for row in held_out_manifest:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")

    print(f"Done! Wrote {len(manifest)} eval clips -> {manifest_path}")
    print(f"      Wrote {len(held_out_manifest)} held-out clips -> {held_out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
