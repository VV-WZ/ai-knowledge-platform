import sys
import tempfile
import unittest
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SKILL_DIR / "scripts"))

import build_deck  # noqa: E402


class TestBuildDeck(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls.tmp.name) / "out.pptx"
        cls.spec_path = SKILL_DIR / "tests" / "fixtures" / "sample-deck.json"
        cls.spec = build_deck.load_json(cls.spec_path)
        tokens = build_deck.load_json(SKILL_DIR / "templates" / "design-tokens.json")
        builder = build_deck.DeckBuilder(cls.spec, tokens, cls.spec_path)
        builder.build(cls.out)
        from pptx import Presentation

        cls.prs = Presentation(str(cls.out))

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_slide_count(self):
        self.assertEqual(len(self.prs.slides), len(self.spec["slides"]))

    def test_output_exists(self):
        self.assertTrue(self.out.exists())
        self.assertGreater(self.out.stat().st_size, 10000)

    def test_speaker_notes(self):
        notes = self.prs.slides[1].notes_slide.notes_text_frame.text
        self.assertIn("代价与收益", notes)

    def test_all_fonts_are_token_font(self):
        names = set()
        for slide in self.prs.slides:
            for shape in slide.shapes:
                if not getattr(shape, "has_text_frame", False) or not shape.has_text_frame:
                    continue
                for para in shape.text_frame.paragraphs:
                    for run in para.runs:
                        if run.text.strip() and run.font.name:
                            names.add(run.font.name)
        self.assertEqual(names, {"微软雅黑"})

    def test_table_and_picture_counts(self):
        tables = 0
        pictures = 0
        for slide in self.prs.slides:
            for shape in slide.shapes:
                if getattr(shape, "has_table", False) and shape.has_table:
                    tables += 1
                if shape.shape_type == 13:
                    pictures += 1
        self.assertEqual(tables, 1)
        self.assertEqual(pictures, 1)

    def test_page_numbers(self):
        texts = []
        for shape in self.prs.slides[-1].shapes:
            if getattr(shape, "has_text_frame", False) and shape.has_text_frame:
                texts.append(shape.text_frame.text)
        self.assertIn("10", texts)

    def test_cover_has_no_page_number(self):
        texts = []
        for shape in self.prs.slides[0].shapes:
            if getattr(shape, "has_text_frame", False) and shape.has_text_frame:
                texts.append(shape.text_frame.text)
        self.assertIn("TEST-DECK · 2026 测试", texts)
        self.assertNotIn("01", texts)

    def test_fit_size_reduces_long_text(self):
        tokens = build_deck.load_json(SKILL_DIR / "templates" / "design-tokens.json")
        builder = build_deck.DeckBuilder(self.spec, tokens, self.spec_path)
        short = builder._fit_size("短标题", 29, 18, 11.63, 0.62)
        long = builder._fit_size("这是一个非常长的标题" * 6, 29, 18, 11.63, 0.62)
        self.assertLess(long, short)


if __name__ == "__main__":
    unittest.main()
