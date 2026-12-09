import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SKILL_DIR / "scripts"))

import build_explainer  # noqa: E402


class TestBuildExplainer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.spec_path = SKILL_DIR / "tests" / "fixtures" / "sample-deck.json"
        cls.out = Path(cls.tmp.name) / "deck.html"
        cls.warnings = build_explainer.build(
            cls.spec_path,
            cls.out,
            SKILL_DIR / "templates" / "explainer.template.html",
            embed=True,
        )
        cls.html = cls.out.read_text(encoding="utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_html_exists(self):
        self.assertTrue(self.out.exists())
        self.assertGreater(len(self.html), 5000)

    def test_title_and_meta(self):
        self.assertIn("<title>测试解读</title>", self.html)
        self.assertIn("TEST-DECK", self.html)

    def test_deck_json_embedded_and_parseable(self):
        match = re.search(r"const DECK = (\{.*?\});\nconst slides", self.html, re.S)
        self.assertIsNotNone(match)
        data = json.loads(match.group(1))
        self.assertEqual(len(data["slides"]), 10)
        figure = [s for s in data["slides"] if s["type"] == "figure"][0]
        self.assertTrue(figure["image"].startswith("data:image/png;base64,"))

    def test_interactive_hooks(self):
        self.assertIn("window.ExplainerQA", self.html)
        self.assertIn("explainer:ask", self.html)
        self.assertIn("ArrowRight", self.html)
        self.assertIn("localStorage", self.html)

    def test_no_script_breakout(self):
        self.assertEqual(self.html.count("</script>"), 1)
        self.assertEqual(self.warnings, [])


if __name__ == "__main__":
    unittest.main()
