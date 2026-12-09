"""Run the full backend test suite and write a JUnit report under var/test-reports."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REPORT_DIR = ROOT / "var" / "test-reports"


def main() -> int:
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    python = ROOT / ".venv" / "Scripts" / "python.exe"
    if not python.exists():
        python = Path(sys.executable)
    command = [
        str(python),
        "-m",
        "pytest",
        "-q",
        f"--junitxml={REPORT_DIR / 'junit.xml'}",
    ]
    print("running:", " ".join(command))
    completed = subprocess.run(command, cwd=ROOT / "services" / "backend")
    return completed.returncode


if __name__ == "__main__":
    raise SystemExit(main())
