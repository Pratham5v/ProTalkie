#!/usr/bin/env python3
"""
Rigorous STT + Explicit/Builtin/Off VAD benchmark on the frozen 75-clip evaluation dataset.
Records independent stage-level metrics when --vad-mode explicit is used.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import resource
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import time
from collections import defaultdict
from dataclasses import asdict
from pathlib import Path
from typing import Any

import numpy as np
import psutil
from faster_whisper import WhisperModel
from faster_whisper.audio import decode_audio
from faster_whisper.transcribe import restore_speech_timestamps
from messaging.asr.encoder_reuse import transcribe_with_encoder_reuse
from faster_whisper.vad import VadOptions, collect_chunks, get_speech_timestamps, get_vad_model
from jiwer import cer as compute_cer
from jiwer import wer as compute_wer

TARGET_VAD_SR = 16000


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


def run_explicit(clip_path: Path, model: WhisperModel, beam_size: int, reuse_encoder: bool = False, min_lang_prob: float = 0.5, temperatures: list[float] | None = None) -> dict[str, Any]:
    t_pipe0 = time.perf_counter()

    t_dec0 = time.perf_counter()
    audio = decode_audio(str(clip_path), sampling_rate=TARGET_VAD_SR)
    audio_decode_ms = round((time.perf_counter() - t_dec0) * 1000.0, 2)
    orig_dur_ms = round((audio.shape[0] / float(TARGET_VAD_SR)) * 1000.0, 2)

    t_vad0 = time.perf_counter()
    vad_options = VadOptions()
    speech_chunks = get_speech_timestamps(audio, vad_options)
    vad_ms = round((time.perf_counter() - t_vad0) * 1000.0, 2)

    if not speech_chunks:
        pipeline_ms = round((time.perf_counter() - t_pipe0) * 1000.0, 2)
        pipeline_rtf = round(pipeline_ms / orig_dur_ms, 4) if orig_dur_ms > 0 else None
        return {
            "hypothesis": "",
            "language": None,
            "asr_invoked": False,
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
            "vad_options": asdict(vad_options),
        }

    t_col0 = time.perf_counter()
    audio_chunks, _ = collect_chunks(audio, speech_chunks)
    retained_audio = np.concatenate(audio_chunks, axis=0)
    audio_collect_ms = round((time.perf_counter() - t_col0) * 1000.0, 2)
    retained_dur_ms = round((retained_audio.shape[0] / float(TARGET_VAD_SR)) * 1000.0, 2)

    t_asr0 = time.perf_counter()
    reuse_meta: dict[str, Any] = {'encoder_reuse_requested': reuse_encoder, 'encoder_reuse_applied': False, 'encoder_reuse_fallback_reason': None if reuse_encoder else 'disabled'}
    temps = temperatures if temperatures is not None else [0.0, 0.2, 0.4, 0.6, 0.8, 1.0]
    if reuse_encoder:
        seg_iter, info = transcribe_with_encoder_reuse(model, retained_audio, beam_size=beam_size, temperature=temps, min_lang_prob=min_lang_prob, meta_out=reuse_meta)
    else:
        seg_iter, info = model.transcribe(retained_audio, beam_size=beam_size, temperature=temps, vad_filter=False)
    raw_segments = list(seg_iter)
    asr_ms = round((time.perf_counter() - t_asr0) * 1000.0, 2)

    t_post0 = time.perf_counter()
    restored = list(restore_speech_timestamps(raw_segments, speech_chunks, TARGET_VAD_SR))
    hyp_raw = " ".join(s.text.strip() for s in restored if s.text.strip()).strip()
    postprocess_ms = round((time.perf_counter() - t_post0) * 1000.0, 2)

    pipeline_ms = round((time.perf_counter() - t_pipe0) * 1000.0, 2)
    pipeline_rtf = round(pipeline_ms / orig_dur_ms, 4) if orig_dur_ms > 0 else None
    asr_rtf = round(asr_ms / orig_dur_ms, 4) if orig_dur_ms > 0 else None

    return {
        "hypothesis": hyp_raw,
        "language": getattr(info, "language", None),
        "asr_invoked": True,
        "speech_segment_count": len(speech_chunks),
        "speech_chunks": speech_chunks,
        "segments": [
                        {
                            "start": round(float(s.start), 3),
                            "end": round(float(s.end), 3),
                            "text": s.text,
                            "token_count": len(s.tokens),
                            "avg_logprob": round(float(s.avg_logprob), 4),
                            "compression_ratio": round(float(s.compression_ratio), 4),
                            "no_speech_prob": round(float(s.no_speech_prob), 4),
                            "temperature": float(s.temperature),
                        }
                        for s in restored
                    ],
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
        "vad_options": asdict(vad_options),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Rigorous STT + VAD benchmark.")
    parser.add_argument("--manifest", type=Path, default=Path(__file__).resolve().parent / "manifest.jsonl")
    parser.add_argument("--model", default="base")
    parser.add_argument("--compute-type", default="int8")
    parser.add_argument("--beam-size", type=int, default=5)
    parser.add_argument("--reuse-encoder", action="store_true")
    parser.add_argument("--min-lang-prob", type=float, default=0.5)
    parser.add_argument("--temperatures", default="0.0,0.2,0.4,0.6,0.8,1.0")
    parser.add_argument("--cpu-threads", type=int, default=4)
    parser.add_argument("--num-workers", type=int, default=1)
    parser.add_argument("--vad-mode", choices=["off", "builtin", "explicit"], default="explicit")
    parser.add_argument("--warmup", type=int, default=2)
    parser.add_argument("--repeats", type=int, default=3)
    parser.add_argument("--stage-label", default="stage3_b2b_explicit_vad")
    parser.add_argument("--output-json", type=Path, default=None)
    args = parser.parse_args()
    temperatures = [float(x.strip()) for x in args.temperatures.split(",") if x.strip()]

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
    if args.vad_mode == "explicit":
        get_vad_model()(np.zeros(512, dtype=np.float32))
    model_load_ms = round((time.perf_counter() - t_load0) * 1000.0, 2)
    rss_after_load_mb = round(proc.memory_info().rss / (1024 * 1024), 2)

    # Warm-up both speech and non-speech paths
    if args.warmup > 0 and rows:
        speech_warmup = next((r for r in rows if r["has_speech"]), rows[0])
        nonspeech_warmup = next((r for r in rows if not r["has_speech"]), rows[0])
        for _ in range(args.warmup):
            for wrow in (speech_warmup, nonspeech_warmup):
                wp = base_dir / wrow["audio_path"]
                if args.vad_mode == "explicit":
                    run_explicit(wp, model, args.beam_size, reuse_encoder=args.reuse_encoder, min_lang_prob=args.min_lang_prob, temperatures=temperatures)
                else:
                    segs, _ = model.transcribe(str(wp), beam_size=args.beam_size, vad_filter=(args.vad_mode == "builtin"))
                    _ = list(segs)

    pass_results: dict[str, list[dict[str, Any]]] = {r["sample_id"]: [] for r in rows}
    pass_total_ms: list[float] = []
    t_bench_wall0 = time.perf_counter()
    t_bench_cpu0 = time.process_time()

    for rep in range(1, args.repeats + 1):
        t_pass0 = time.perf_counter()
        for row in rows:
            cp = base_dir / row["audio_path"]
            if args.vad_mode == "explicit":
                res = run_explicit(cp, model, args.beam_size, reuse_encoder=args.reuse_encoder, min_lang_prob=args.min_lang_prob, temperatures=temperatures)
            else:
                t0 = time.perf_counter()
                segs, info = model.transcribe(str(cp), beam_size=args.beam_size, vad_filter=(args.vad_mode == "builtin"))
                raw_segs = list(segs)
                hyp_raw = " ".join(s.text.strip() for s in raw_segs if s.text.strip()).strip()
                p_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                orig_ms = round(float(getattr(info, "duration", 0.0)) * 1000.0, 2)
                ret_ms = round(float(getattr(info, "duration_after_vad", 0.0)) * 1000.0, 2)
                res = {
                    "hypothesis": hyp_raw,
                    "language": getattr(info, "language", None),
                    "asr_invoked": True,
                    "speech_segment_count": None,
                    "speech_chunks": None,
                    "segments": [{"start": s.start, "end": s.end, "text": s.text} for s in raw_segs],
                    "audio_decode_ms": None,
                    "vad_ms": None,
                    "audio_collect_ms": None,
                    "asr_ms": None if args.vad_mode == "builtin" else p_ms,
                    "postprocess_ms": None,
                    "pipeline_ms": p_ms,
                    "original_audio_duration_ms": orig_ms,
                    "retained_audio_duration_ms": ret_ms,
                    "pipeline_rtf": round(p_ms / orig_ms, 4) if orig_ms > 0 else None,
                    "asr_rtf": None,
                    "vad_options": asdict(info.vad_options) if getattr(info, "vad_options", None) else None,
                }
            pass_results[row["sample_id"]].append(res)
        pass_ms = round((time.perf_counter() - t_pass0) * 1000.0, 2)
        pass_total_ms.append(pass_ms)
        print(f"  Pass {rep}/{args.repeats} complete ({pass_ms} ms)")

    peak_rss_mb = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0, 2)

    def med_opt(items: list[dict[str, Any]], key: str) -> float | None:
        vals = [x[key] for x in items if x[key] is not None]
        return round(statistics.median(vals), 4) if vals else None

    per_clip: list[dict[str, Any]] = []
    bucket_refs: dict[str, list[str]] = defaultdict(list)
    bucket_hyps: dict[str, list[str]] = defaultdict(list)
    all_refs: list[str] = []
    all_hyps: list[str] = []

    non_speech_total = 0
    non_speech_raw_nonempty = 0
    non_speech_lexical_nonempty = 0
    speech_empty_count = 0
    speech_vad_false_rejections = 0
    asr_invoked_count = 0
    asr_bypassed_count = 0

    all_ms: list[float] = []
    speech_ms: list[float] = []
    nonspeech_ms: list[float] = []
    decode_ms_list: list[float] = []
    vad_ms_list: list[float] = []
    collect_ms_list: list[float] = []
    asr_ms_list: list[float] = []
    post_ms_list: list[float] = []
    pipe_rtfs: list[float] = []
    asr_rtfs: list[float] = []

    total_orig_ms = 0.0
    total_ret_ms = 0.0
    vad_options_dict = None

    for row in rows:
        sid = row["sample_id"]
        runs = pass_results[sid]
        first = runs[0]
        if vad_options_dict is None and first["vad_options"] is not None:
            vad_options_dict = first["vad_options"]

        med_pipe_ms = med_opt(runs, "pipeline_ms") or 0.0
        med_dec_ms = med_opt(runs, "audio_decode_ms")
        med_vad_ms = med_opt(runs, "vad_ms")
        med_col_ms = med_opt(runs, "audio_collect_ms")
        med_asr_ms = med_opt(runs, "asr_ms")
        med_post_ms = med_opt(runs, "postprocess_ms")

        orig_ms = first["original_audio_duration_ms"] or float(row["duration_ms"])
        ret_ms = first["retained_audio_duration_ms"]
        total_orig_ms += orig_ms
        total_ret_ms += ret_ms
        pipe_rtf = round(med_pipe_ms / orig_ms, 4) if orig_ms > 0 else 0.0
        asr_rtf = round(med_asr_ms / orig_ms, 4) if (med_asr_ms is not None and orig_ms > 0) else None

        all_ms.append(med_pipe_ms)
        pipe_rtfs.append(pipe_rtf)
        if med_dec_ms is not None:
            decode_ms_list.append(med_dec_ms)
        if med_vad_ms is not None:
            vad_ms_list.append(med_vad_ms)
        if med_col_ms is not None:
            collect_ms_list.append(med_col_ms)
        if med_asr_ms is not None:
            asr_ms_list.append(med_asr_ms)
        if med_post_ms is not None:
            post_ms_list.append(med_post_ms)
        if asr_rtf is not None:
            asr_rtfs.append(asr_rtf)

        if first["asr_invoked"]:
            asr_invoked_count += 1
        else:
            asr_bypassed_count += 1

        hyp_raw = first["hypothesis"]
        ref_norm = normalize_text(row["ground_truth_transcript"])
        hyp_norm = normalize_text(hyp_raw)
        bucket = row["bucket"]

        clip_wer = None
        clip_cer = None
        if row["has_speech"]:
            speech_ms.append(med_pipe_ms)
            all_refs.append(ref_norm)
            all_hyps.append(hyp_norm)
            bucket_refs[bucket].append(ref_norm)
            bucket_hyps[bucket].append(hyp_norm)
            clip_wer = round(float(compute_wer(ref_norm, hyp_norm)), 4)
            clip_cer = round(float(compute_cer(ref_norm, hyp_norm)), 4)
            if not hyp_norm:
                speech_empty_count += 1
            if args.vad_mode != "off" and ret_ms == 0.0:
                speech_vad_false_rejections += 1
        else:
            nonspeech_ms.append(med_pipe_ms)
            non_speech_total += 1
            if hyp_raw.strip():
                non_speech_raw_nonempty += 1
            if hyp_norm:
                non_speech_lexical_nonempty += 1

        per_clip.append(
            {
                "sample_id": sid,
                "bucket": bucket,
                "has_speech": row["has_speech"],
                "original_audio_duration_ms": orig_ms,
                "retained_audio_duration_ms": ret_ms,
                "audio_retention_ratio": round(ret_ms / orig_ms, 4) if orig_ms > 0 else 0.0,
                "speech_segment_count": first["speech_segment_count"],
                "speech_chunks": first["speech_chunks"],
                "asr_invoked": first["asr_invoked"],
                "audio_decode_ms": med_dec_ms,
                "vad_ms": med_vad_ms,
                "audio_collect_ms": med_col_ms,
                "asr_ms": med_asr_ms,
                "postprocess_ms": med_post_ms,
                "pipeline_ms": med_pipe_ms,
                "pipeline_ms_passes": [x["pipeline_ms"] for x in runs],
                "pipeline_rtf": pipe_rtf,
                "asr_rtf": asr_rtf,
                "wer": clip_wer,
                "cer": clip_cer,
                "language": first["language"],
                "hypothesis": hyp_raw,
                "segments": first["segments"],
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
        "reuse_encoder": args.reuse_encoder,
        "temperatures": temperatures,
        "vad_mode": args.vad_mode,
        "vad_options": vad_options_dict,
        "timing_boundaries_note": (
            "audio_decode_ms = PyAV decode + 16kHz resample; vad_ms = Silero ONNX get_speech_timestamps; "
            "audio_collect_ms = collect_chunks + concatenate; asr_ms = WhisperModel.transcribe(retained_audio) "
            "(includes feature extraction, language detection, encoder, and decoder) + generator consumption; "
            "postprocess_ms = restore_speech_timestamps + text join; pipeline_ms = total end-to-end."
        ),
        "warmup_runs": args.warmup,
        "repeats": args.repeats,
        "pass_total_ms": pass_total_ms,
        "clips_total": len(rows),
        "speech_clips": len(all_refs),
        "non_speech_clips": non_speech_total,
        "asr_invoked_count": asr_invoked_count,
        "asr_bypassed_count": asr_bypassed_count,
        "model_load_ms": model_load_ms,
        "rss_before_mb": rss_before_mb,
        "rss_after_load_mb": rss_after_load_mb,
        "peak_rss_mb": peak_rss_mb,
        "overall_wer": overall_wer,
        "overall_cer": overall_cer,
        "bucket_wer": bucket_wer,
        "bucket_cer": bucket_cer,
        "non_speech_raw_nonempty_count": non_speech_raw_nonempty,
        "non_speech_raw_nonempty_rate": round(non_speech_raw_nonempty / non_speech_total, 4) if non_speech_total else 0.0,
        "non_speech_lexical_nonempty_count": non_speech_lexical_nonempty,
        "non_speech_lexical_nonempty_rate": round(non_speech_lexical_nonempty / non_speech_total, 4) if non_speech_total else 0.0,
        "speech_empty_transcript_count": speech_empty_count,
        "speech_empty_transcript_rate": round(speech_empty_count / len(all_refs), 4) if all_refs else 0.0,
        "speech_vad_false_rejection_count": speech_vad_false_rejections,
        "total_original_duration_s": round(total_orig_ms / 1000.0, 2),
        "total_retained_duration_s": round(total_ret_ms / 1000.0, 2),
        "overall_audio_retention_ratio": round(total_ret_ms / total_orig_ms, 4) if total_orig_ms > 0 else 0.0,
        "pipeline_ms_overall": latency_stats(all_ms),
        "pipeline_ms_speech": latency_stats(speech_ms),
        "pipeline_ms_nonspeech": latency_stats(nonspeech_ms),
        "stage_ms_audio_decode": latency_stats(decode_ms_list),
        "stage_ms_vad": latency_stats(vad_ms_list),
        "stage_ms_audio_collect": latency_stats(collect_ms_list),
        "stage_ms_asr_when_invoked": latency_stats(asr_ms_list),
        "stage_ms_postprocess": latency_stats(post_ms_list),
        "pipeline_rtf_mean": round(statistics.mean(pipe_rtfs), 4),
        "pipeline_rtf_p50": percentile(pipe_rtfs, 50),
        "pipeline_rtf_p95": percentile(pipe_rtfs, 95),
        "asr_rtf_when_invoked_mean": round(statistics.mean(asr_rtfs), 4) if asr_rtfs else None,
        "measured_wall_ms": round((time.perf_counter() - t_bench_wall0) * 1000.0, 2),
        "measured_cpu_ms": round((time.process_time() - t_bench_cpu0) * 1000.0, 2),
        "active_cores_mean": round((time.process_time() - t_bench_cpu0) / max(time.perf_counter() - t_bench_wall0, 1e-9), 2),
        "thread_util_pct": round(((time.process_time() - t_bench_cpu0) / max(time.perf_counter() - t_bench_wall0, 1e-9)) / max(args.cpu_threads, 1) * 100.0, 1),
        "clips": per_clip,
    }

    out_path = args.output_json or (base_dir / "results" / f"{args.stage_label}.json")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")

    print("\n=== BENCHMARK SUMMARY (B2B) ===")
    print(f"Stage: {summary['stage']} (vad_mode={args.vad_mode}, asr_invoked={asr_invoked_count}, bypassed={asr_bypassed_count})")
    print(f"Overall WER: {overall_wer * 100:.2f}% | Overall CER: {overall_cer * 100:.2f}%")
    print(f"Non-speech hallucinations: raw={non_speech_raw_nonempty}/{non_speech_total}, lexical={non_speech_lexical_nonempty}/{non_speech_total}")
    print(f"Pipeline ms overall: {summary['pipeline_ms_overall']} | speech: {summary['pipeline_ms_speech']} | non-speech: {summary['pipeline_ms_nonspeech']}")
    print(f"Stages (mean): decode={summary['stage_ms_audio_decode']['mean']}ms, vad={summary['stage_ms_vad']['mean']}ms, collect={summary['stage_ms_audio_collect']['mean']}ms, asr={summary['stage_ms_asr_when_invoked']['mean']}ms, post={summary['stage_ms_postprocess']['mean']}ms")
    print(f"Pipeline RTF: mean={summary['pipeline_rtf_mean']} | p50={summary['pipeline_rtf_p50']} | p95={summary['pipeline_rtf_p95']} | Peak RSS={peak_rss_mb} MB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
