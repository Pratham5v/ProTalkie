#!/usr/bin/env python3
"""
Rigorous STT benchmark on the frozen 75-clip evaluation dataset.
- Excludes downloads via local_files_only=True
- Pins cpu_threads and num_workers=1
- Runs warm-up passes before timing
- Runs N repeated passes (default 3) and uses per-clip median latency/RTF
- Measures true kernel peak RSS via resource.getrusage(RUSAGE_SELF).ru_maxrss
- Computes corpus-level WER & CER (via jiwer) on speech clips only
- Tracks non-speech false transcriptions separately
"""

from __future__ import annotations

import argparse
import json
import os
import re
import resource
import statistics
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

import psutil
from faster_whisper import WhisperModel
from jiwer import cer as compute_cer
from jiwer import wer as compute_wer


def normalize_text(text: str) -> str:
    text = text.lower().strip()
    text = re.sub(r"[^a-z0-9'\s]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def percentile(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = (len(ordered) - 1) * (p / 100.0)
    lo = int(idx)
    hi = min(lo + 1, len(ordered) - 1)
    frac = idx - lo
    return round(ordered[lo] * (1.0 - frac) + ordered[hi] * frac, 4)


def main() -> int:
    parser = argparse.ArgumentParser(description="Rigorous STT benchmark on frozen eval dataset.")
    parser.add_argument("--manifest", type=Path, default=Path(__file__).resolve().parent / "manifest.jsonl")
    parser.add_argument("--model", default="base")
    parser.add_argument("--compute-type", default="float32")
    parser.add_argument("--beam-size", type=int, default=5)
    parser.add_argument("--cpu-threads", type=int, default=4)
    parser.add_argument("--num-workers", type=int, default=1)
    parser.add_argument("--warmup", type=int, default=2)
    parser.add_argument("--repeats", type=int, default=3)
    parser.add_argument("--stage-label", default="stage1_fp32_rigorous")
    parser.add_argument("--output-json", type=Path, default=None)
    args = parser.parse_args()

    base_dir = args.manifest.resolve().parent
    rows = [json.loads(line) for line in args.manifest.read_text(encoding="utf-8").splitlines() if line.strip()]

    proc = psutil.Process(os.getpid())
    rss_before_mb = round(proc.memory_info().rss / (1024 * 1024), 2)

    t_load0 = time.perf_counter()
    model = WhisperModel(
        args.model,
        device="cpu",
        compute_type=args.compute_type,
        cpu_threads=args.cpu_threads,
        num_workers=args.num_workers,
        local_files_only=True,
    )
    model_load_ms = round((time.perf_counter() - t_load0) * 1000.0, 2)
    rss_after_load_mb = round(proc.memory_info().rss / (1024 * 1024), 2)

    # Warm-up runs (excluded from timing)
    if args.warmup > 0 and rows:
        warmup_clip = base_dir / rows[0]["audio_path"]
        for _ in range(args.warmup):
            segs, _ = model.transcribe(str(warmup_clip), beam_size=args.beam_size, vad_filter=False)
            _ = " ".join(s.text.strip() for s in segs if s.text.strip())

    # Repeated passes
    clip_latencies: dict[str, list[float]] = {r["sample_id"]: [] for r in rows}
    clip_hyps: dict[str, str] = {}
    clip_langs: dict[str, str | None] = {}
    pass_total_ms: list[float] = []

    for rep in range(1, args.repeats + 1):
        t_pass0 = time.perf_counter()
        for row in rows:
            clip_path = base_dir / row["audio_path"]
            t0 = time.perf_counter()
            segments, info = model.transcribe(str(clip_path), beam_size=args.beam_size, vad_filter=False)
            hyp_raw = " ".join(s.text.strip() for s in segments if s.text.strip()).strip()
            asr_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            clip_latencies[row["sample_id"]].append(asr_ms)
            if rep == 1:
                clip_hyps[row["sample_id"]] = hyp_raw
                clip_langs[row["sample_id"]] = getattr(info, "language", None)
        pass_ms = round((time.perf_counter() - t_pass0) * 1000.0, 2)
        pass_total_ms.append(pass_ms)
        print(f"  Pass {rep}/{args.repeats} complete ({pass_ms} ms)")

    # True kernel peak RSS (ru_maxrss is in KB on Linux)
    peak_rss_mb = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0, 2)

    per_clip: list[dict[str, Any]] = []
    bucket_refs: dict[str, list[str]] = defaultdict(list)
    bucket_hyps: dict[str, list[str]] = defaultdict(list)
    all_refs: list[str] = []
    all_hyps: list[str] = []

    non_speech_total = 0
    non_speech_hallucinations = 0
    hallucination_examples: list[dict[str, Any]] = []

    asr_times_ms: list[float] = []
    rtfs: list[float] = []

    for row in rows:
        sid = row["sample_id"]
        dur_ms = int(row["duration_ms"])
        passes = clip_latencies[sid]
        med_ms = round(statistics.median(passes), 2)
        rtf = round(med_ms / float(dur_ms), 4) if dur_ms > 0 else 0.0
        asr_times_ms.append(med_ms)
        rtfs.append(rtf)

        hyp_raw = clip_hyps[sid]
        ref_norm = normalize_text(row["ground_truth_transcript"])
        hyp_norm = normalize_text(hyp_raw)
        bucket = row["bucket"]

        clip_wer = None
        clip_cer = None
        if row["has_speech"]:
            all_refs.append(ref_norm)
            all_hyps.append(hyp_norm)
            bucket_refs[bucket].append(ref_norm)
            bucket_hyps[bucket].append(hyp_norm)
            clip_wer = round(float(compute_wer(ref_norm, hyp_norm)), 4)
            clip_cer = round(float(compute_cer(ref_norm, hyp_norm)), 4)
        else:
            non_speech_total += 1
            if hyp_norm:
                non_speech_hallucinations += 1
                hallucination_examples.append(
                    {"sample_id": sid, "bucket": bucket, "hallucinated_text": hyp_raw}
                )

        per_clip.append(
            {
                "sample_id": sid,
                "bucket": bucket,
                "has_speech": row["has_speech"],
                "duration_ms": dur_ms,
                "asr_ms_passes": passes,
                "asr_ms_median": med_ms,
                "rtf": rtf,
                "wer": clip_wer,
                "cer": clip_cer,
                "language": clip_langs[sid],
                "hypothesis": hyp_raw,
            }
        )

    bucket_wer = {b: round(float(compute_wer(bucket_refs[b], bucket_hyps[b])), 4) for b in bucket_refs}
    bucket_cer = {b: round(float(compute_cer(bucket_refs[b], bucket_hyps[b])), 4) for b in bucket_refs}
    overall_wer = round(float(compute_wer(all_refs, all_hyps)), 4)
    overall_cer = round(float(compute_cer(all_refs, all_hyps)), 4)
    hallucination_rate = round(non_speech_hallucinations / non_speech_total, 4) if non_speech_total else 0.0

    summary = {
        "stage": args.stage_label,
        "model": args.model,
        "compute_type": args.compute_type,
        "cpu_threads": args.cpu_threads,
        "num_workers": args.num_workers,
        "beam_size": args.beam_size,
        "vad_enabled": False,
        "warmup_runs": args.warmup,
        "repeats": args.repeats,
        "pass_total_ms": pass_total_ms,
        "clips_total": len(rows),
        "speech_clips": len(all_refs),
        "non_speech_clips": non_speech_total,
        "model_load_ms": model_load_ms,
        "rss_before_mb": rss_before_mb,
        "rss_after_load_mb": rss_after_load_mb,
        "peak_rss_mb": peak_rss_mb,
        "overall_wer": overall_wer,
        "overall_cer": overall_cer,
        "bucket_wer": bucket_wer,
        "bucket_cer": bucket_cer,
        "non_speech_hallucinations": non_speech_hallucinations,
        "non_speech_hallucination_rate": hallucination_rate,
        "hallucination_examples": hallucination_examples,
        "asr_ms_mean": round(statistics.mean(asr_times_ms), 2),
        "asr_ms_p50": percentile(asr_times_ms, 50),
        "asr_ms_p95": percentile(asr_times_ms, 95),
        "rtf_mean": round(statistics.mean(rtfs), 4),
        "rtf_p50": percentile(rtfs, 50),
        "rtf_p95": percentile(rtfs, 95),
        "clips": per_clip,
    }

    out_path = args.output_json or (base_dir / "results" / f"{args.stage_label}.json")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")

    print("\n=== BENCHMARK SUMMARY ===")
    print(f"Stage: {summary['stage']} ({args.model}, {args.compute_type}, threads={args.cpu_threads}, beam={args.beam_size})")
    print(f"Overall WER: {overall_wer * 100:.2f}% | Overall CER: {overall_cer * 100:.2f}%")
    print(f"Bucket WER:  { {k: f'{v*100:.2f}%' for k, v in bucket_wer.items()} }")
    print(f"Non-speech hallucinations: {non_speech_hallucinations}/{non_speech_total} ({hallucination_rate * 100:.1f}%)")
    print(f"Latency (asr_ms): mean={summary['asr_ms_mean']}ms | p50={summary['asr_ms_p50']}ms | p95={summary['asr_ms_p95']}ms")
    print(f"RTF:              mean={summary['rtf_mean']} | p50={summary['rtf_p50']} | p95={summary['rtf_p95']}")
    print(f"Model load (local): {model_load_ms}ms | RSS load={rss_after_load_mb} MB | Kernel Peak RSS={peak_rss_mb} MB")
    print(f"Saved report -> {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
