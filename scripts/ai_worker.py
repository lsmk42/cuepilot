#!/usr/bin/env python3
"""Run one optional All-In-One MLX music-structure analysis."""

from __future__ import annotations

import contextlib
import io
import json
import math
import sys
from pathlib import Path
from typing import Any


def result_payload(result: Any) -> dict[str, object]:
    bpm = float(result.bpm)
    downbeats = [float(value) for value in result.downbeats]
    segments = [
        {
            "start": float(segment.start),
            "end": float(segment.end),
            "label": str(segment.label).strip(),
        }
        for segment in result.segments
    ]

    if not math.isfinite(bpm) or bpm <= 0:
        raise ValueError("The model returned an invalid tempo.")
    if any(not math.isfinite(value) or value < 0 for value in downbeats):
        raise ValueError("The model returned invalid downbeat times.")
    if not segments or any(
        not math.isfinite(segment["start"])
        or not math.isfinite(segment["end"])
        or segment["start"] < 0
        or segment["end"] <= segment["start"]
        or not segment["label"]
        for segment in segments
    ):
        raise ValueError("The model did not return valid labeled sections.")

    return {"bpm": bpm, "downbeats": downbeats, "segments": segments}


def analyze_file(audio_path: Path) -> dict[str, object]:
    try:
        import allin1_mlx
    except ImportError as error:
        raise RuntimeError(
            "Local AI dependencies are missing. Install requirements-ai.txt and run the server from .venv-ai."
        ) from error

    allin1_mlx.configure()
    with contextlib.redirect_stdout(io.StringIO()):
        results = allin1_mlx.analyze(
            paths=[audio_path],
            device="mlx",
            model="harmonix-all",
            include_activations=False,
            include_embeddings=False,
            multiprocess=False,
            keep_byproducts=False,
            mlx_compile=False,
        )
    if not results:
        raise ValueError("The local AI model returned no analysis for this track.")
    return result_payload(results[0])


def main() -> int:
    if len(sys.argv) != 2:
        print("Usage: ai_worker.py AUDIO_FILE", file=sys.stderr)
        return 2
    try:
        payload = analyze_file(Path(sys.argv[1]))
    except (ImportError, RuntimeError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1
    sys.stdout.write(json.dumps(payload, allow_nan=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
