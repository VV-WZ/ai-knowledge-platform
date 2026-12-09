#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Check the upstream ppt-master version and this project overlay's status.

This script is read-only. It never copies, deletes, or overwrites anything.
It compares:
  1. the version recorded in upstream/UPSTREAM.md,
  2. the version of the globally installed Trae skill (if present),
  3. optionally, the latest SKILL.md on GitHub (--check-remote).
"""

from __future__ import annotations

import argparse
import os
import re
import urllib.request
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parent.parent
RECORD = SKILL_DIR / "upstream" / "UPSTREAM.md"
REMOTE_URL = "https://raw.githubusercontent.com/hugohe3/ppt-master/main/skills/ppt-master/SKILL.md"
VERSION_RE = re.compile(r'version:\s*"([^"]+)"')


def read_record(path: Path) -> dict:
    data = {}
    if not path.exists():
        return data
    for line in path.read_text(encoding="utf-8").splitlines():
        match = re.match(r"^([A-Za-z0-9_]+):\s*(.*)$", line.strip())
        if match:
            data[match.group(1)] = match.group(2).strip()
    return data


def skill_version(skill_md: Path) -> str | None:
    if not skill_md.exists():
        return None
    match = VERSION_RE.search(skill_md.read_text(encoding="utf-8", errors="ignore"))
    return match.group(1) if match else None


def remote_version(url: str, timeout: float = 10.0):
    try:
        with urllib.request.urlopen(url, timeout=timeout) as response:
            text = response.read().decode("utf-8", errors="ignore")
        match = VERSION_RE.search(text)
        return match.group(1) if match else None, None
    except Exception as exc:
        return None, str(exc)


def main():
    parser = argparse.ArgumentParser(description="Check upstream ppt-master version")
    parser.add_argument("--check-remote", action="store_true", help="fetch the latest SKILL.md from GitHub")
    args = parser.parse_args()
    record = read_record(RECORD)
    print("== Project overlay ==")
    print("overlay_version:", record.get("project_overlay_version", "unknown"))
    print("upstream_repo:", record.get("upstream_repo", "unknown"))
    print("recorded_installed:", record.get("installed_version", "unknown"))
    print("recorded_downloaded:", record.get("downloaded_version", "unknown"))

    candidates = [
        Path(os.path.expanduser("~/.trae-cn/skills/ppt-master/SKILL.md")),
        Path(os.path.expanduser("~/.trae/skills/ppt-master/SKILL.md")),
    ]
    print("== Global Trae skill ==")
    found = False
    installed = None
    for path in candidates:
        version = skill_version(path)
        if version:
            found = True
            installed = version
            print(f"{path}: {version}")
    if not found:
        print("not installed (or SKILL.md not found)")
    recorded = record.get("installed_version")
    if installed and recorded and installed != recorded:
        print(f"NOTE: global {installed} differs from recorded {recorded}; update UPSTREAM.md after verification.")

    python = Path(os.path.expanduser("~/.ppt-master/venv/Scripts/python.exe"))
    print("== Runtime ==")
    print(f"venv python: {python} ({'found' if python.exists() else 'missing'})")

    if args.check_remote:
        print("== Remote ==")
        version, error = remote_version(REMOTE_URL)
        if error:
            print("remote check failed:", error)
        else:
            print("latest upstream:", version)

    print("== How to update (manual, never overwrites this overlay) ==")
    print("npx skills add hugohe3/ppt-master -g -y --agent trae-cn --copy")
    print("Then re-run: python scripts/check_upstream.py")


if __name__ == "__main__":
    main()
