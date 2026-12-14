#!/usr/bin/env python3
"""
Rigorous STT + built-in VAD benchmark on the frozen 75-clip evaluation dataset.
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
from dataclasses import asdict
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


def latency_stats(values: list[float]) -> dict[str, float]:
    if not values:
        return {"mean": 0.0, "p50": 0.0, "p95": 0.0}
    return {
        "mean": round(statistics.mean(values), 2),
        "p50": percentile(values, 50),
        "p95": percentile(values, 95),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Rigorous STT benchmark on frozen eval dataset.")
    parser.add_argument("--manifest", type=Path, default=Path(__file__).resolve().parent / "manifest.jsonl")
    parser.add_argument("--model", default="base")
    parser.add_argument("--compute-type", default="int8")
    parser.add_argument("--beam-size", type=int, default=5)
    parser.add_argument("--cpu-threads", type=int, default=4)
    parser.add_argument("--num-workers", type=int, default=1)
    parser.add_argument("--vad-filter", action="store_true")
    parser.add_argument("--warmup", type=int, default=2)
    parser.add_argument("--repeats", type=int, default=3)
    parser.add_argument("--stage-label", default="stage3_b2a_builtin_vad")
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

    # Warm-up both speech and non-speech paths (excluded from timing)
    if args.warmup > 0 and rows:
        speech_warmup = next((r for r in rows if r["has_speech"]), rows[0])
        nonspeech_warmup = next((r for r in rows if not r["has_speech"]), rows[0])
        for _ in range(args.warmup):
            for wrow in (speech_warmup, nonspeech_warmup):
                segs, _ = model.transcribe(
                    str(base_dir / wrow["audio_path"]),
                    beam_size=args.beam_size,
                    vad_filter=args.vad_filter,
                )
                _ = " ".join(s.text.strip() for s in segs if s.text.strip())

    clip_latencies: dict[str, list[float]] = {r["sample_id"]: [] for r in rows}
    clip_hyps: dict[str, str] = {}
    clip_langs: dict[str, str | None] = {}
    clip_dur_before_s: dict[str, float] = {}
    clip_dur_after_s: dict[str, float] = {}
    vad_options_dict: dict[str, Any] | None = None
    pass_total_ms: list[float] = []

    for rep in range(1, args.repeats + 1):
        t_pass0 = time.perf_counter()
        for row in rows:
            clip_path = base_dir / row["audio_path"]
            t0 = time.perf_counter()
            segments, info = model.transcribe(
                str(clip_path),
                beam_size=args.beam_size,
                vad_filter=args.vad_filter,
            )
            hyp_raw = " ".join(s.text.strip() for s in segments if s.text.strip()).strip()
            pipeline_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            clip_latencies[row["sample_id"]].append(pipeline_ms)
            if rep == 1:
                clip_hyps[row["sample_id"]] = hyp_raw
                clip_langs[row["sample_id"]] = getattr(info, "language", None)
                clip_dur_before_s[row["sample_id"]] = round(float(getattr(info, "duration", 0.0)), 4)
                clip_dur_after_s[row["sample_id"]] = round(float(getattr(info, "duration_after_vad", 0.0)), 4)
                if vad_options_dict is None and getattr(info, "vad_options", None) is not None:
                    vad_options_dict = asdict(info.vad_options)
        pass_ms = round((time.perf_counter() - t_pass0) * 1000.0, 2)
        pass_total_ms.append(pass_ms)
        print(f"  Pass {rep}/{args.repeats} complete ({pass_ms} ms)")

    peak_rss_mb = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0, 2)

    per_clip: list[dict[str, Any]] = []
    bucket_refs: dict[str, list[str]] = defaultdict(list)
    bucket_hyps: dict[str, list[str]] = defaultdict(list)
    all_refs: list[str] = []
    all_hyps: list[str] = []

    non_speech_total = 0
    non_speech_raw_nonempty = 0
    non_speech_lexical_nonempty = 0
    hallucination_examples: list[dict[str, Any]] = []

    speech_empty_count = 0
    speech_vad_false_rejections = 0

    all_ms: list[float] = []
    speech_ms: list[float] = []
    nonspeech_ms: list[float] = []
    rtfs: list[float] = []

    total_before_vad_s = 0.0
    total_after_vad_s = 0.0

    for row in rows:
        sid = row["sample_id"]
        dur_ms = int(row["duration_ms"])
        med_ms = round(statistics.median(clip_latencies[sid]), 2)
        rtf = round(med_ms / float(dur_ms), 4) if dur_ms > 0 else 0.0
        all_ms.append(med_ms)
        rtfs.append(rtf)

        dur_before_s = clip_dur_before_s[sid]
        dur_after_s = clip_dur_after_s[sid]
        total_before_vad_s += dur_before_s
        total_after_vad_s += dur_after_s
        retention = round(dur_after_s / dur_before_s, 4) if dur_before_s > 0 else 0.0

        hyp_raw = clip_hyps[sid]
        ref_norm = normalize_text(row["ground_truth_transcript"])
        hyp_norm = normalize_text(hyp_raw)
        bucket = row["bucket"]

        clip_wer = None
        clip_cer = None
        if row["has_speech"]:
            speech_ms.append(med_ms)
            all_refs.append(ref_norm)
            all_hyps.append(hyp_norm)
            bucket_refs[bucket].append(ref_norm)
            bucket_hyps[bucket].append(hyp_norm)
            clip_wer = round(float(compute_wer(ref_norm, hyp_norm)), 4)
            clip_cer = round(float(compute_cer(ref_norm, hyp_norm)), 4)
            if not hyp_norm:
                speech_empty_count += 1
            if args.vad_filter and dur_after_s == 0.0:
                speech_vad_false_rejections += 1
        else:
            nonspeech_ms.append(med_ms)
            non_speech_total += 1
            if hyp_raw.strip():
                non_speech_raw_nonempty += 1
            if hyp_norm:
                non_speech_lexical_nonempty += 1
                hallucination_examples.append(
                    {"sample_id": sid, "bucket": bucket, "hallucinated_text": hyp_raw}
                )

        per_clip.append(
            {
                "sample_id": sid,
                "bucket": bucket,
                "has_speech": row["has_speech"],
                "duration_ms": dur_ms,
                "duration_before_vad_s": dur_before_s,
                "duration_after_vad_s": dur_after_s,
                "audio_retention_ratio": retention,
                "pipeline_ms_passes": clip_latencies[sid],
                "pipeline_ms_median": med_ms,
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

    summary = {
        "stage": args.stage_label,
        "model": args.model,
        "compute_type": args.compute_type,
        "cpu_threads": args.cpu_threads,
        "num_workers": args.num_workers,
        "beam_size": args.beam_size,
        "vad_enabled": args.vad_filter,
        "vad_options": vad_options_dict,
        "instrumentation_limitations": [
            "Built-in vad_filter=True does not expose standalone VAD-only runtime (vad_ms).",
            "In faster-whisper 1.2.1, when duration_after_vad == 0 and language is None, detect_language() still runs on empty features before decoder short-circuits.",
        ],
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
        "non_speech_hallucinations": non_speech_lexical_nonempty,
        "non_speech_hallucination_rate": round(non_speech_lexical_nonempty / non_speech_total, 4) if non_speech_total else 0.0,
        "non_speech_raw_nonempty_count": non_speech_raw_nonempty,
        "non_speech_raw_nonempty_rate": round(non_speech_raw_nonempty / non_speech_total, 4) if non_speech_total else 0.0,
        "non_speech_lexical_nonempty_count": non_speech_lexical_nonempty,
        "non_speech_lexical_nonempty_rate": round(non_speech_lexical_nonempty / non_speech_total, 4) if non_speech_total else 0.0,
        "hallucination_examples": hallucination_examples,
        "speech_empty_transcript_count": speech_empty_count,
        "speech_empty_transcript_rate": round(speech_empty_count / len(all_refs), 4) if all_refs else 0.0,
        "speech_vad_false_rejection_count": speech_vad_false_rejections,
        "total_duration_before_vad_s": round(total_before_vad_s, 2),
        "total_duration_after_vad_s": round(total_after_vad_s, 2),
        "overall_audio_retention_ratio": round(total_after_vad_s / total_before_vad_s, 4) if total_before_vad_s > 0 else 0.0,
        "pipeline_ms_overall": latency_stats(all_ms),
        "pipeline_ms_speech": latency_stats(speech_ms),
        "pipeline_ms_nonspeech": latency_stats(nonspeech_ms),
        "rtf_mean": round(statistics.mean(rtfs), 4),
        "rtf_p50": percentile(rtfs, 50),
        "rtf_p95": percentile(rtfs, 95),
        "clips": per_clip,
    }

    out_path = args.output_json or (base_dir / "results" / f"{args.stage_label}.json")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")

    print("\n=== BENCHMARK SUMMARY (B2A) ===")
    print(f"Stage: {summary['stage']} ({args.model}, {args.compute_type}, vad={args.vad_filter})")
    print(f"Overall WER: {overall_wer * 100:.2f}% | Overall CER: {overall_cer * 100:.2f}%")
    print(f"Bucket WER:  { {k: f'{v*100:.2f}%' for k, v in bucket_wer.items()} }")
    print(f"Non-speech lexical hallucinations: {non_speech_lexical_nonempty}/{non_speech_total} ({summary['non_speech_lexical_nonempty_rate']*100:.1f}%) | raw non-empty: {non_speech_raw_nonempty}/{non_speech_total}")
    print(f"Speech empty transcripts: {speech_empty_count}/{len(all_refs)} | VAD false rejections: {speech_vad_false_rejections}")
    print(f"Audio duration: {total_before_vad_s:.2f}s -> {total_after_vad_s:.2f}s (retention={summary['overall_audio_retention_ratio']*100:.1f}%)")
    print(f"Pipeline ms overall: {summary['pipeline_ms_overall']} | speech: {summary['pipeline_ms_speech']} | non-speech: {summary['pipeline_ms_nonspeech']}")
    print(f"RTF: mean={summary['rtf_mean']} | p50={summary['rtf_p50']} | p95={summary['rtf_p95']} | Kernel Peak RSS={peak_rss_mb} MB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
