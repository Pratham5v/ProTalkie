#!/usr/bin/env python3
"""
Validate the Voice AI evaluation dataset & held-out subset:
  1. Exact clip counts per bucket (total 75 eval + 15 held-out).
  2. Audio format compliance (AAC, 22,050 Hz, mono) via ffprobe.
  3. Parent-child transcript & lineage integrity for augmented clips.
  4. Disjointness between eval and held-out sets.
  5. Acoustic checks on digital silence & non-speech samples.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
from collections import Counter
from pathlib import Path

import numpy as np
import soundfile as sf

EXPECTED_COUNTS = {
    "librispeech_clean": 15,
    "librispeech_other": 10,
    "monsoon_en_in": 15,
    "musan_noise": 10,
    "digital_silence": 5,
    "augmented_noisy_10db": 10,
    "augmented_padded_silence": 10,
}

EXPECTED_HELD_OUT = {
    "librispeech_clean": 5,
    "librispeech_other": 5,
    "monsoon_en_in": 5,
}


def resolve_bin(name: str) -> tuple[str, bool]:
    if shutil.which(name):
        return name, False
    win_name = f"{name}.exe"
    if shutil.which(win_name):
        return win_name, True
    raise RuntimeError(f"Required binary '{name}' not found.")


def to_tool_path(path: Path, is_win: bool) -> str:
    if not is_win:
        return str(path)
    return subprocess.check_output(["wslpath", "-w", str(path)], text=True).strip()


def decode_m4a_peak_rms(m4a_path: Path, ffmpeg_bin: str, is_win: bool) -> tuple[float, float]:
    with tempfile.TemporaryDirectory() as tmpdir:
        wav_path = Path(tmpdir) / "check.wav"
        subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                to_tool_path(m4a_path, is_win),
                to_tool_path(wav_path, is_win),
            ],
            check=True,
        )
        pcm, _ = sf.read(str(wav_path), dtype="float32")
        peak = float(np.max(np.abs(pcm))) if len(pcm) else 0.0
        rms = float(np.sqrt(np.mean(np.square(pcm), dtype=np.float64))) if len(pcm) else 0.0
        return peak, rms


def load_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def main() -> int:
    base_dir = Path(__file__).resolve().parent
    manifest_path = base_dir / "manifest.jsonl"
    held_out_path = base_dir / "held_out_manifest.jsonl"

    eval_rows = load_jsonl(manifest_path)
    held_rows = load_jsonl(held_out_path)

    errors: list[str] = []

    # 1. Bucket counts
    counts = Counter(r["bucket"] for r in eval_rows)
    if len(eval_rows) != 75:
        errors.append(f"Expected 75 eval clips, found {len(eval_rows)}")
    for b, exp in EXPECTED_COUNTS.items():
        if counts[b] != exp:
            errors.append(f"Eval bucket '{b}': expected {exp}, got {counts[b]}")

    held_counts = Counter(r["bucket"] for r in held_rows)
    if len(held_rows) != 15:
        errors.append(f"Expected 15 held-out clips, found {len(held_rows)}")
    for b, exp in EXPECTED_HELD_OUT.items():
        if held_counts[b] != exp:
            errors.append(f"Held-out bucket '{b}': expected {exp}, got {held_counts[b]}")

    # 2. Disjointness
    eval_orig_ids = {(r["source_dataset"]["repo_id"], r["original_sample_id"]) for r in eval_rows}
    held_orig_ids = {(r["source_dataset"]["repo_id"], r["original_sample_id"]) for r in held_rows}
    overlap = eval_orig_ids & held_orig_ids
    if overlap:
        errors.append(f"Eval and held-out sets overlap on {len(overlap)} sample(s): {list(overlap)[:3]}")

    # 3. Parent lineage & format checks
    by_id = {r["sample_id"]: r for r in eval_rows}
    ffmpeg_bin, ffmpeg_win = resolve_bin("ffmpeg")

    for r in eval_rows + held_rows:
        m4a_path = base_dir / r["audio_path"]
        if not m4a_path.exists():
            errors.append(f"Missing audio file: {m4a_path}")
            continue
        if r["raw_audio_path"] is not None and not (base_dir / r["raw_audio_path"]).exists():
            errors.append(f"Missing raw audio file: {r['raw_audio_path']}")
        fmt = r["audio_format"]
        if fmt["codec_name"] != "aac" or fmt["sample_rate"] != 22050 or fmt["channels"] != 1:
            errors.append(f"Bad format on {r['sample_id']}: {fmt}")
        if r["duration_ms"] <= 0:
            errors.append(f"Non-positive duration on {r['sample_id']}")

        if r["parent_sample_id"]:
            parent = by_id.get(r["parent_sample_id"])
            if not parent:
                errors.append(f"Missing parent {r['parent_sample_id']} for {r['sample_id']}")
            elif parent["ground_truth_transcript"] != r["ground_truth_transcript"]:
                errors.append(f"Transcript mismatch between {r['sample_id']} and parent {parent['sample_id']}")

        if r["bucket"] == "digital_silence":
            peak, rms = decode_m4a_peak_rms(m4a_path, ffmpeg_bin, ffmpeg_win)
            if peak > 1e-4 or rms > 1e-5:
                errors.append(f"Digital silence {r['sample_id']} not silent: peak={peak}, rms={rms}")
        elif not r["has_speech"]:
            if r["ground_truth_transcript"] != "":
                errors.append(f"Non-speech clip {r['sample_id']} has non-empty transcript")

    if errors:
        print("VALIDATION FAILED:")
        for e in errors:
            print(" -", e)
        return 1

    print("VALIDATION PASSED!")
    print("Eval counts:", dict(counts))
    print("Held-out counts:", dict(held_counts))
    total_dur_s = sum(r["duration_ms"] for r in eval_rows) / 1000.0
    print(f"Total eval audio duration: {total_dur_s:.1f}s across {len(eval_rows)} clips")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
