"""Build a small supplemental multilingual correctness suite (separate from the 75-clip English eval).

Targets (~30 clips):
- 10 Hindi (google/fleurs hi_in test)
- 5 Tamil (google/fleurs ta_in test)
- 5 Spanish (google/fleurs es_419 test)
- 5 Hindi-English code-switching (dianavdavidson/MUCS-Hinglish)
- 5 very short utterances (<= 2.5s across FLEURS test splits)
"""

import json
import tempfile
from pathlib import Path

import av
from datasets import Audio, load_dataset

BASE = Path(__file__).resolve().parent
OUT_DIR = BASE / "clips" / "multilingual"
MANIFEST_PATH = BASE / "multilingual_manifest.jsonl"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def probe_duration_bytes(raw_bytes: bytes, suffix: str = ".wav") -> float:
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(raw_bytes)
        tmp_path = Path(tmp.name)
    try:
        with av.open(str(tmp_path)) as container:
            if container.duration:
                return float(container.duration) / 1_000_000.0
            stream = container.streams.audio[0]
            if stream.duration and stream.time_base:
                return float(stream.duration * stream.time_base)
        return 0.0
    finally:
        tmp_path.unlink(missing_ok=True)


def save_m4a_from_bytes(raw_bytes: bytes, suffix: str, dest: Path) -> float:
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(raw_bytes)
        tmp_path = Path(tmp.name)
    try:
        with av.open(str(tmp_path)) as inp, av.open(str(dest), mode="w") as out:
            out_stream = out.add_stream("aac", rate=22050, layout="mono")
            out_stream.bit_rate = 32000
            resampler = av.AudioResampler(format="fltp", layout="mono", rate=22050)
            for frame in inp.decode(audio=0):
                for resampled in resampler.resample(frame):
                    for packet in out_stream.encode(resampled):
                        out.mux(packet)
            for packet in out_stream.encode(None):
                out.mux(packet)
    finally:
        tmp_path.unlink(missing_ok=True)
    with av.open(str(dest)) as container:
        return round(float(container.duration) / 1_000_000.0, 3) if container.duration else 0.0


def collect_fleurs(lang_code: str, bucket: str, target_n: int, max_dur: float = 15.0, min_dur: float = 2.5, prefix: str = ""):
    print(f"Streaming google/fleurs ({lang_code}) for {bucket}...")
    ds = load_dataset("google/fleurs", lang_code, split="test", streaming=True)
    ds = ds.cast_column("audio", Audio(decode=False))
    rows = []
    seen = set()
    for i, item in enumerate(ds):
        audio_info = item["audio"]
        raw_bytes = audio_info.get("bytes")
        if not raw_bytes and audio_info.get("path"):
            raw_bytes = Path(audio_info["path"]).read_bytes()
        if not raw_bytes:
            continue
        suffix = Path(audio_info.get("path") or "audio.wav").suffix or ".wav"
        dur = probe_duration_bytes(raw_bytes, suffix)
        if dur < min_dur or dur > max_dur:
            continue
        uid = str(item.get("id", i))
        if uid in seen:
            continue
        seen.add(uid)
        idx = len(rows) + 1
        sid = f"{prefix or bucket}_{idx:03d}"
        dest = OUT_DIR / f"{sid}.m4a"
        actual_dur = save_m4a_from_bytes(raw_bytes, suffix, dest)
        rows.append({
            "sample_id": sid,
            "bucket": bucket,
            "source_dataset": f"google/fleurs:{lang_code}:test",
            "original_id": uid,
            "expected_language": lang_code.split("_")[0],
            "audio_path": str(dest.relative_to(BASE)).replace("\\", "/"),
            "duration_sec": actual_dur,
            "transcript": (item.get("transcription") or item.get("raw_transcription") or "").strip(),
            "reference_valid": True,
        })
        if len(rows) >= target_n:
            break
    print(f"  Collected {len(rows)} clips for {bucket}")
    return rows


def collect_mucs_hinglish(target_n: int = 5):
    print("Streaming AdityK2409/mucs for code_switching...", flush=True)
    rows = []
    for ds_id, splits in [
        ("AdityK2409/mucs", ["train", "test", "validation"]),
    ]:
        for split_name in splits:
            try:
                ds = load_dataset(ds_id, split=split_name, streaming=True)
                ds = ds.cast_column("audio", Audio(decode=False))
                for i, item in enumerate(ds):
                    audio_info = item["audio"]
                    raw_bytes = audio_info.get("bytes")
                    if not raw_bytes and audio_info.get("path"):
                        raw_bytes = Path(audio_info["path"]).read_bytes()
                    if not raw_bytes:
                        continue
                    suffix = Path(audio_info.get("path") or "audio.wav").suffix or ".wav"
                    dur = probe_duration_bytes(raw_bytes, suffix)
                    if dur < 1.5 or dur > 15.0:
                        continue
                    text = (item.get("text") or item.get("transcription") or item.get("sentence") or "").strip()
                    if not text:
                        continue
                    idx = len(rows) + 1
                    sid = f"mucs_cs_{idx:03d}"
                    dest = OUT_DIR / f"{sid}.m4a"
                    actual_dur = save_m4a_from_bytes(raw_bytes, suffix, dest)
                    rows.append({
                        "sample_id": sid,
                        "bucket": "hindi_english_code_switch",
                        "source_dataset": f"{ds_id}:{split_name}",
                        "original_id": str(item.get("id", i)),
                        "expected_language": "hi_en",
                        "audio_path": str(dest.relative_to(BASE)).replace("\\", "/"),
                        "duration_sec": actual_dur,
                        "transcript": text,
                        "reference_valid": False if ds_id == "AdityK2409/mucs" else True,
                    })
                    if len(rows) >= target_n:
                        print(f"  Collected {len(rows)} clips for hindi_english_code_switch", flush=True)
                        return rows
            except Exception as e:
                print(f"  {ds_id}:{split_name} failed: {e}", flush=True)
    return rows


def main():
    all_rows = []
    all_rows.extend(collect_fleurs("hi_in", "hindi", 10, max_dur=15.0, min_dur=2.5, prefix="fleurs_hi"))
    all_rows.extend(collect_fleurs("ta_in", "tamil", 5, max_dur=15.0, min_dur=2.5, prefix="fleurs_ta"))
    all_rows.extend(collect_fleurs("es_419", "spanish", 5, max_dur=15.0, min_dur=2.5, prefix="fleurs_es"))
    all_rows.extend(collect_mucs_hinglish(5))
    all_rows.extend(collect_fleurs("hi_in", "very_short", 3, max_dur=4.5, min_dur=0.6, prefix="short_hi"))
    all_rows.extend(collect_fleurs("es_419", "very_short", 2, max_dur=4.5, min_dur=0.6, prefix="short_es"))

    with MANIFEST_PATH.open("w", encoding="utf-8") as f:
        for r in all_rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"Wrote {len(all_rows)} clips to {MANIFEST_PATH}")


if __name__ == "__main__":
    main()
