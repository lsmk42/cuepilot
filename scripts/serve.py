#!/usr/bin/env python3
"""Serve CuePilot locally without accepting remote connections."""

from __future__ import annotations

import argparse
import importlib.util
import json
import platform
import subprocess
import sys
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit


PROJECT_ROOT = Path(__file__).resolve().parent.parent
AI_WORKER = PROJECT_ROOT / "scripts" / "ai_worker.py"
AI_STATUS_PATH = "/api/ai-status"
AI_ANALYZE_PATH = "/api/ai-analyze"
AI_TIMEOUT_SECONDS = 900
MAX_AUDIO_BYTES = 512 * 1024 * 1024
AI_AUDIO_EXTENSIONS = {".aac", ".flac", ".m4a", ".mp3", ".ogg", ".wav"}
AI_ANALYSIS_LOCK = threading.Lock()


def local_ai_status() -> dict[str, object]:
    if sys.platform != "darwin" or platform.machine() not in {"arm64", "aarch64"}:
        return {
            "available": False,
            "message": "Local AI cueing requires an Apple Silicon Mac.",
        }
    if sys.version_info < (3, 10):
        return {
            "available": False,
            "message": "Local AI cueing requires Python 3.10 or newer. See the README setup steps.",
        }
    if importlib.util.find_spec("mlx") is None or importlib.util.find_spec("allin1_mlx") is None:
        return {
            "available": False,
            "message": "Install the optional local-AI dependencies, then start CuePilot with that Python environment.",
        }
    return {
        "available": True,
        "message": "Local AI is ready. The first analysis may download model weights; audio stays on this Mac.",
    }


class CuePilotHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args: object, **kwargs: object) -> None:
        super().__init__(*args, directory=str(PROJECT_ROOT), **kwargs)

    def do_GET(self) -> None:
        request_path = urlsplit(self.path).path
        if request_path == AI_STATUS_PATH:
            self.send_json(200, local_ai_status())
            return
        if request_path == "/" and self.path == "/":
            self.send_response(302)
            self.send_header("Location", "/app/")
            self.end_headers()
            return
        super().do_GET()

    def do_POST(self) -> None:
        if urlsplit(self.path).path != AI_ANALYZE_PATH:
            self.send_error(404)
            return
        if self.headers.get("Origin") != f"http://127.0.0.1:{self.server.server_port}":
            self.send_json(403, {"error": "AI analysis requests must come from CuePilot on this Mac."})
            return
        status = local_ai_status()
        if not status["available"]:
            self.send_json(503, {"error": status["message"]})
            return
        if not AI_ANALYSIS_LOCK.acquire(blocking=False):
            self.send_json(409, {"error": "Another local AI analysis is already running."})
            return

        try:
            self.process_ai_request()
        finally:
            AI_ANALYSIS_LOCK.release()

    def process_ai_request(self) -> None:
        temporary_path = None
        try:
            try:
                content_length = int(self.headers.get("Content-Length", ""))
            except ValueError:
                self.send_json(411, {"error": "The audio upload must include a valid content length."})
                return
            if content_length <= 0:
                self.send_json(400, {"error": "The audio upload is empty."})
                return
            if content_length > MAX_AUDIO_BYTES:
                self.send_json(413, {"error": "This track is too large for local AI analysis (512 MB maximum)."})
                return

            uploaded_name = unquote(self.headers.get("X-Audio-Filename", "track.wav"))
            extension = Path(uploaded_name.replace("\\", "/")).suffix.lower()
            if extension not in AI_AUDIO_EXTENSIONS:
                supported = ", ".join(sorted(AI_AUDIO_EXTENSIONS))
                self.send_json(415, {"error": f"Local AI supports these audio extensions: {supported}."})
                return

            with tempfile.NamedTemporaryFile(prefix="cuepilot-ai-", suffix=extension, delete=False) as audio_file:
                temporary_path = Path(audio_file.name)
                remaining = content_length
                while remaining:
                    chunk = self.rfile.read(min(1024 * 1024, remaining))
                    if not chunk:
                        self.send_json(400, {"error": "The audio upload ended before the whole track was received."})
                        return
                    audio_file.write(chunk)
                    remaining -= len(chunk)

            try:
                completed = subprocess.run(
                    [sys.executable, str(AI_WORKER), str(temporary_path)],
                    capture_output=True,
                    check=False,
                    text=True,
                    timeout=AI_TIMEOUT_SECONDS,
                )
            except subprocess.TimeoutExpired:
                self.send_json(504, {"error": "Local AI analysis timed out. Try again or use the regular auto-cue analyzer."})
                return
            except OSError as error:
                self.send_json(503, {"error": f"Could not start the local AI worker: {error}"})
                return

            if completed.returncode != 0:
                details = (completed.stderr or completed.stdout).strip()
                message = details[-2000:] if details else "The local AI worker failed without an error message."
                self.send_json(500, {"error": message})
                return
            try:
                result = json.loads(completed.stdout)
            except json.JSONDecodeError:
                self.send_json(500, {"error": "The local AI worker returned an invalid analysis result."})
                return
            if not isinstance(result, dict):
                self.send_json(500, {"error": "The local AI worker returned an invalid analysis result."})
                return
            self.send_json(200, result)
        except OSError as error:
            self.send_json(500, {"error": f"Could not store or process the temporary audio upload: {error}"})
        finally:
            if temporary_path is not None:
                temporary_path.unlink(missing_ok=True)

    def send_json(self, status: int, payload: dict[str, object]) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; "
            "script-src 'self'; "
            "style-src 'self'; "
            "img-src 'self' data:; "
            "media-src 'self' blob:; "
            "connect-src 'self'; "
            "object-src 'none'; "
            "base-uri 'self'; "
            "frame-ancestors 'none'",
        )
        super().end_headers()


def main() -> None:
    parser = argparse.ArgumentParser(description="Run CuePilot on this Mac.")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()

    server = ThreadingHTTPServer(("127.0.0.1", args.port), CuePilotHandler)
    print(f"CuePilot is available at http://127.0.0.1:{args.port}/")
    print(f"Local AI: {local_ai_status()['message']}")
    print("This server is bound to loopback only. Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
