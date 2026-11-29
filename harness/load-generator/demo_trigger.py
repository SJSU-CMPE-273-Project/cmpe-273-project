"""Bounded HTTP trigger for the public adapter smoke demo.

Only one fixed, small loadgen invocation is allowed at a time. No request body,
command, target, rate, duration, or destination is accepted from callers.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST = "0.0.0.0"
PORT = int(os.environ.get("DEMO_TRIGGER_PORT", "8099"))
COOLDOWN_SECONDS = 30
DEMO_TARGET = os.environ.get("DEMO_TARGET", "adapter")
if DEMO_TARGET not in {"adapter", "iggy"}:
    DEMO_TARGET = "adapter"
lock = threading.Lock()
active = False
last_started = 0.0
last_result: dict | None = None
last_error: str | None = None


def smoke_command(run_tag: str) -> list[str]:
    return [
        sys.executable, "-m", "loadgen", "run",
        "--target", DEMO_TARGET, "--phase", "3s@1",
        "--accounts", "1", "--run-tag", run_tag,
    ]


def run_smoke() -> None:
    global active, last_result, last_error
    run_tag = "pub" + uuid.uuid4().hex[:8]
    command = smoke_command(run_tag)
    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
            env=os.environ.copy(),
        )
        summary_line = next(
            (line for line in reversed(result.stdout.splitlines()) if line.startswith('{')),
            None,
        )
        summary = json.loads(summary_line) if summary_line else None
        with lock:
            if result.returncode == 0 and summary is not None:
                last_result = {"run_tag": run_tag, "target": DEMO_TARGET, "exit_code": 0, **summary}
                last_error = None
            else:
                last_result = {"run_tag": run_tag, "exit_code": result.returncode}
                last_error = "smoke run did not complete successfully"
    except (subprocess.TimeoutExpired, OSError, json.JSONDecodeError):
        with lock:
            last_result = {"run_tag": run_tag, "exit_code": 1}
            last_error = "smoke run failed or timed out"
    finally:
        with lock:
            active = False


class Handler(BaseHTTPRequestHandler):
    server_version = "RelayGuardDemo/1"

    def log_message(self, _format: str, *_args: object) -> None:
        return

    def send_json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        if self.path != "/status":
            self.send_json(404, {"error": "not found"})
            return
        with lock:
            self.send_json(200, {
                "active": active,
                "target": DEMO_TARGET,
                "last_result": last_result,
                "last_error": last_error,
                "cooldown_seconds": max(0, int(COOLDOWN_SECONDS - (time.monotonic() - last_started))),
            })

    def do_POST(self) -> None:
        global active, last_started
        if self.path != "/run":
            self.send_json(404, {"error": "not found"})
            return
        # Ignore caller data; this endpoint has exactly one fixed safe action.
        with lock:
            now = time.monotonic()
            if active:
                self.send_json(409, {"error": "a smoke run is already active"})
                return
            if now - last_started < COOLDOWN_SECONDS:
                self.send_json(429, {"error": "smoke run cooldown active"})
                return
            active = True
            last_started = now
        threading.Thread(target=run_smoke, daemon=True).start()
        scope = "full-ingest-path" if DEMO_TARGET == "iggy" else "adapter-only"
        self.send_json(202, {"status": "started", "scope": scope, "target": DEMO_TARGET, "max_events": 3})


if __name__ == "__main__":
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
