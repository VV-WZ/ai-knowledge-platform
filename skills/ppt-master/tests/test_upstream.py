import subprocess
import sys
import unittest
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parents[1]
SCRIPT = SKILL_DIR / "scripts" / "check_upstream.py"
RECORD = SKILL_DIR / "upstream" / "UPSTREAM.md"


class TestUpstream(unittest.TestCase):
    def test_record_exists_and_has_versions(self):
        self.assertTrue(RECORD.exists())
        text = RECORD.read_text(encoding="utf-8")
        self.assertIn("6.10.1", text)
        self.assertIn("6.11.0", text)
        self.assertIn("hugohe3/ppt-master", text)

    def test_check_script_runs(self):
        result = subprocess.run(
            [sys.executable, str(SCRIPT)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=60,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("overlay_version", result.stdout)
        self.assertIn("Global Trae skill", result.stdout)


if __name__ == "__main__":
    unittest.main()
