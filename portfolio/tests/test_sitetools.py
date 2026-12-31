"""Run with: python -m unittest discover tests"""
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from sitetools.content import Reader, shape, tidy  # noqa: E402
from sitetools.template import Safe, TemplateError, Templates  # noqa: E402


def render(text, **values):
    with tempfile.TemporaryDirectory() as d:
        Path(d, "t.html").write_text(text, encoding="utf-8")
        Path(d, "inner.html").write_text("[{{ x }}]", encoding="utf-8")
        return Templates(Path(d)).render("t.html", **values)


class TemplateTests(unittest.TestCase):
    def test_values_are_made_safe(self):
        self.assertEqual(render("{{ a }}", a='<b> & "c"'), "&lt;b&gt; &amp; &quot;c&quot;")
        self.assertEqual(render("{{ a }}", a=Safe("<b>")), "<b>")

    def test_loops_and_conditions(self):
        text = "{% for x in xs %}{% if loop.first %}first {% elif x == 3 %}three {% else %}other {% endif %}{% endfor %}"
        self.assertEqual(render(text, xs=[1, 2, 3]), "first other three ")
        self.assertEqual(render("{% if not a and b %}yes{% endif %}", a=0, b=1), "yes")
        self.assertEqual(render("{{ a.b if a.b else 'none' }}", a={}), "none")

    def test_include_set_and_functions(self):
        self.assertEqual(render('{% for x in xs %}{% include "inner.html" %}{% endfor %}', xs=[1, 2]), "[1][2]")
        self.assertEqual(render("{% set y = a + 1 %}{{ y }}", a=1), "2")
        self.assertEqual(render("{{ a | up }}{{ up('b') }}", a="a", up=str.upper), "AB")

    def test_a_tag_alone_on_a_line_leaves_no_gap(self):
        self.assertEqual(render("a\n  {% if x %}\nb\n  {% endif %}\nc", x=1), "a\nb\nc")

    def test_mistakes_say_where(self):
        for text, words in (("a\n{{ nope }}", "line 2"), ("{% if a %}", "never closed"), ("{{ a.b }}", "empty"), ("{% endfor %}", "closes nothing"), ("{{ a.__class__() }}", "line 1")):
            with self.assertRaises(TemplateError) as e:
                render(text, a={})
            self.assertIn(words, str(e.exception))


class ShapeTests(unittest.TestCase):
    def test_rows_never_have_more_than_two_gaps(self):
        for most in (3, 4):
            for n in range(1, 25):
                s = shape(n, most)
                self.assertLessEqual(s["free"], 2 if n > 1 else 0, (n, most, s))
                self.assertEqual((n + s["free"]) % s["cols"], 0)

    def test_usual_counts(self):
        self.assertEqual([shape(n)["cols"] for n in (1, 2, 3, 4, 5, 6, 7, 8, 9)], [1, 2, 3, 4, 3, 3, 4, 4, 3])
        self.assertEqual([shape(n, 3)["cols"] for n in (3, 4, 5, 6)], [3, 2, 3, 3])


class ContentTests(unittest.TestCase):
    def reader(self, files):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        for name, text in files.items():
            path = Path(d.name, name)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
        return Reader(Path(d.name), {"fan", "chat"}, {"cooling"})

    PHOTO = '[tower]\nid = "photo-1"\nalt = "A tower"\n'

    def project(self, text):
        r = self.reader({"photos.toml": self.PHOTO, "projects/my-project.toml": text})
        r.photos()
        return r.projects(), r.problems

    def test_a_good_project_passes(self):
        found, problems = self.project('title = "A"\ntone = "sky"\nicon = "fan"\nphoto = "tower"\ncard = "Text"\ntools = ["Python"]\n')
        self.assertEqual(problems, [])
        self.assertEqual((found[0]["slug"], found[0]["page"]), ("my-project", False))

    def test_mistakes_are_explained(self):
        _, problems = self.project('titel = "A"\ntone = "blue"\nicon = "fam"\nphoto = "towr"\ncard = "Text"\ntools = "Python"\n')
        text = "\n".join(problems)
        for words in ('Did you mean "title"?', '"title" is missing', '"tone" is "blue"', 'Did you mean "fan"?', 'Did you mean "tower"?', '"tools" should be a list'):
            self.assertIn(words, text)

    def test_a_page_needs_its_texts(self):
        _, problems = self.project('title = "A"\ntone = "sky"\nicon = "fan"\nphoto = "tower"\ncard = "Text"\ntools = ["Python"]\n[[part]]\ntype = "text"\ntitle = "The problem"\ntext = "Hm"\n')
        self.assertEqual(len([p for p in problems if "A project with its own page needs it" in p]), 3)

    def test_numbers_stay_with_their_units(self):
        self.assertEqual(tidy(" back at 30 °C, 59 kW or 5 bar "), "back at 30\u00a0°C, 59\u00a0kW or 5\u00a0bar")
        self.assertEqual(tidy("9 barrels, 30 minutes"), "9 barrels, 30 minutes")

    def test_broken_file_is_named(self):
        _, problems = self.project('title = "A\n')
        self.assertIn("content/projects/my-project.toml: can't be read", problems[0])


if __name__ == "__main__":
    unittest.main()
