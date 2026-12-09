import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SKILL_DIR / "scripts"))

import build_deck  # noqa: E402
import validate_deck  # noqa: E402


class TestValidateDeck(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.spec_path = SKILL_DIR / "tests" / "fixtures" / "sample-deck.json"
        cls.spec = json.loads(cls.spec_path.read_text(encoding="utf-8"))
        cls.tokens = json.loads((SKILL_DIR / "templates" / "design-tokens.json").read_text(encoding="utf-8"))

    def run_validator(self, spec):
        report = validate_deck.Report()
        validate_deck.validate(spec, self.spec_path, self.tokens, report)
        return report

    def test_fixture_has_no_errors(self):
        report = self.run_validator(self.spec)
        self.assertEqual(report.errors, [])

    def test_long_title_is_error(self):
        spec = copy.deepcopy(self.spec)
        spec["slides"][3]["title"] = "超长标题" * 12
        report = self.run_validator(spec)
        self.assertTrue(any("必然换行溢出" in e for e in report.errors))

    def test_missing_figure_is_error(self):
        spec = copy.deepcopy(self.spec)
        spec["slides"][7]["image"] = "not-exists.png"
        report = self.run_validator(spec)
        self.assertTrue(any("图片不存在" in e for e in report.errors))

    def test_bad_highlight_is_error(self):
        spec = copy.deepcopy(self.spec)
        spec["slides"][6]["table"]["highlight"] = [[99, 99]]
        report = self.run_validator(spec)
        self.assertTrue(any("越界" in e for e in report.errors))

    def test_evaluation_highlight_is_error(self):
        spec = copy.deepcopy(self.spec)
        spec["slides"][8]["highlight"] = 9
        report = self.run_validator(spec)
        self.assertTrue(any("越界" in e for e in report.errors))

    def test_unsupported_type_is_error(self):
        spec = copy.deepcopy(self.spec)
        spec["slides"][9]["type"] = "unknown"
        report = self.run_validator(spec)
        self.assertTrue(any("不支持的 type" in e for e in report.errors))

    def test_pptx_validation(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "deck.pptx"
            builder = build_deck.DeckBuilder(self.spec, self.tokens, self.spec_path)
            builder.build(out)
            report = validate_deck.Report()
            validate_deck.validate_pptx(out, self.tokens, report)
            self.assertEqual(report.errors, [])
            self.assertIn("PPTX 共 10 页", " ".join(report.info))


if __name__ == "__main__":
    unittest.main()
