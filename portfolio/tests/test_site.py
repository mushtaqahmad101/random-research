"""Builds the whole site with more and fewer entries than it has now. Run with: python -m unittest discover tests"""
import contextlib
import http.server
import io
import re
import shutil
import sys
import tempfile
import threading
import unittest
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402
from sitetools import keep  # noqa: E402

SKILL = """
[[skill]]
name = "Sample skill {n}"
tone = "sky"
icon = "target"
text = "One sentence about it."
tools = ["Python"]
used_in = ["{project}"]
"""


class Balance(HTMLParser):
    """Finds tags that are opened and never closed, or closed in the wrong order."""
    EMPTY = {"meta", "link", "img", "input", "br", "wbr", "use", "circle", "path", "hr", "source"}

    def __init__(self):
        super().__init__()
        self.open, self.wrong = [], []

    def handle_starttag(self, tag, attrs):
        if tag not in self.EMPTY:
            self.open.append(tag)

    def handle_startendtag(self, tag, attrs):
        pass

    def handle_endtag(self, tag):
        if tag in self.EMPTY:
            return
        if not self.open or self.open.pop() != tag:
            self.wrong.append(f"</{tag}> at line {self.getpos()[0]}")


class SiteTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.addCleanup(setattr, build, "CONTENT", build.CONTENT)
        self.content, self.out = Path(folder.name, "content"), Path(folder.name, "dist")
        shutil.copytree(ROOT / "content", self.content)
        build.CONTENT = self.content

    def add_project(self, name="sample-project", **changes):
        text = (self.content / "projects" / "_new-project.toml").read_text(encoding="utf-8")
        for key, value in changes.items():
            text = re.sub(rf"^(# )?{key} = .*$", lambda m: f"{key} = {value}", text, count=1, flags=re.M)
        (self.content / "projects" / f"{name}.toml").write_text(text, encoding="utf-8")

    def edit(self, file, old, new):
        path = self.content / file
        text = path.read_text(encoding="utf-8")
        self.assertIn(old, text)
        path.write_text(text.replace(old, new), encoding="utf-8")

    def make(self):
        self.assertTrue(build.build(self.out, quiet=True), build.check_links(self.out))
        pages = {p.relative_to(self.out).as_posix(): p.read_text(encoding="utf-8") for p in self.out.rglob("*.html")}
        for name, text in pages.items():
            check = Balance()
            check.feed(text)
            self.assertEqual((check.wrong, check.open), ([], []), name)
            self.assertEqual(len(re.findall(r"<h1[ >]", text)), 1, f"{name} needs exactly one main heading")
            self.assertNotIn("None", re.sub(r"<script.*?</script>", "", text, flags=re.S), name)
        return pages

    def test_the_site_as_it_is(self):
        pages = self.make()
        self.assertEqual(sorted(pages)[:4], ["404.html", "about/index.html", "contact/index.html", "cv/index.html"])
        self.assertIn("services/index.html", pages)
        self.assertIn('href="../work/cooling-tower-optimiser/"', pages["services/index.html"])
        self.assertIn('content="noindex"', pages["index.html"])

    def test_one_more_project_and_skill(self):
        self.add_project()
        with open(self.content / "skills.toml", "a", encoding="utf-8") as f:
            f.write(SKILL.format(n=7, project="sample-project"))
        pages = self.make()
        home, page = pages["index.html"], pages["work/sample-project/index.html"]
        self.assertIn('aria-label="Case study: Name of the project"', home)
        self.assertIn("Sample skill 7", home)
        self.assertIn('href="./work/sample-project/">Name of the project</a>', home)  # the link on the skill card
        for name, text in pages.items():
            self.assertIn('work/sample-project/">Name of the project</a></li>', text, f"footer of {name}")
        self.assertIn("One line for your CV.", pages["cv/index.html"])
        before = pages["work/seo-reporting-tool/index.html"]
        self.assertIn("Case study: Name of the project", before, "the next-project link of the page before it")
        self.assertIn("Case study: AI data assistant", page, "the last page leads back to the first")
        self.assertIn(">5</dd>", pages["about/index.html"], "the number of systems on the About page")

    def test_any_number_of_entries(self):
        for n in range(1, 6):
            self.add_project(f"sample-{n}", title=f'"Sample {n}"', big="true" if n % 2 else "false")
            with open(self.content / "skills.toml", "a", encoding="utf-8") as f:
                f.write(SKILL.format(n=6 + n, project=f"sample-{n}"))
            self.make()

    def test_a_card_with_only_the_needed_lines(self):
        (self.content / "projects" / "tiny.toml").write_text('title = "Tiny"\ntone = "sky"\nicon = "fan"\nphoto = "plant"\ncard = "Text"\ntools = ["Python"]\n', encoding="utf-8")
        home = self.make()["index.html"]
        self.assertIn("<h3>Tiny</h3>", home)
        self.assertFalse((self.out / "work" / "tiny").exists())

    def test_taking_projects_away(self):
        for name in ("visual-defect-inspection", "plant-disease-detection", "level-sensor-check", "training-pipeline"):
            (self.content / "projects" / f"{name}.toml").unlink()
        self.edit("skills.toml", '"generator-fault-detection", "training-pipeline"]', '"generator-fault-detection"]')
        self.edit("skills.toml", 'used_in = ["visual-defect-inspection", "plant-disease-detection"]', "used_in = []")
        self.assertNotIn("Smaller projects", self.make()["index.html"])

    def test_a_hidden_project_stays_off_the_site(self):
        self.add_project(hidden="true")
        self.assertNotIn("Name of the project", "".join(self.make().values()))

    def test_hiding_a_project_that_skills_name(self):
        self.edit("projects/seo-reporting-tool.toml", 'title = "Automated reporting tool"', 'hidden = true\ntitle = "Automated reporting tool"')
        self.assertNotIn("Automated reporting tool", "".join(self.make().values()))
        self.assertFalse((self.out / "og" / "seo-reporting-tool.png").exists())
        self.assertTrue((self.out / "og" / "home.png").exists())

    def test_the_card_shows_the_short_label_and_the_kind(self):
        three = 'facts = [{ value = "0.15 °C", label = "average error, 30 minutes ahead", short = "Avg error" }, { value = "9", label = "towers" }, { value = "51", label = "tests" }]'
        self.edit("projects/cooling-tower-optimiser.toml", 'icon = "sliders"', 'icon = "sliders"\n' + three)
        home = self.make()["index.html"]
        self.assertIn("<dt>Avg error</dt>", home)
        self.assertNotIn("average error, 30 minutes ahead", home)
        self.assertIn('<span class="card__kind">AI assistant</span>', home)
        self.edit("projects/cooling-tower-optimiser.toml", ', short = "Avg error"', "")
        self.assertIn("<dt>average error, 30 minutes ahead</dt>", self.make()["index.html"], "without a short label the card shows the long one")

    def test_only_photos_in_use_go_online(self):
        self.make()
        self.assertEqual(list(self.out.rglob("plant-*.webp")), [])
        self.assertTrue(list(self.out.rglob("equations-*.webp")))
        self.edit("home.toml", 'photo = "phone"', 'photo = "plant"')
        self.make()
        self.assertEqual(len(list(self.out.rglob("plant-*.webp"))), len(build.WIDTHS))

    def test_career_order(self):
        with open(self.content / "cv.toml", "a", encoding="utf-8") as f:
            f.write('\n[[course]]\ntitle = "Old course"\nat = "X"\nstart = "2020"\nend = "2021"\n')
        self.assertEqual([build.load()["career"][i]["title"] for i in (0, -1)], ["Data Scientist and AI Engineer", "Old course"])

    def test_mistakes_outside_the_projects(self):
        for file, old, new, words in (
            ("skills.toml", "[[skill]]", "[[skills]]", 'Did you mean "skill"?'),
            ("site.toml", 'url = ""', 'url = "example.dev"', "Write the whole address"),
            ("cv.toml", 'end = "present"', 'end = "now"', 'Write it like "Oct 2024"'),
        ):
            before = (self.content / file).read_text(encoding="utf-8")
            self.edit(file, old, new)
            with self.assertRaises(build.ContentError) as e:
                build.load()
            self.assertIn(words, str(e.exception))
            (self.content / file).write_text(before, encoding="utf-8")

    def test_a_mistake_stops_the_build(self):
        self.add_project(photo='"palnt"')
        with self.assertRaises(build.ContentError) as e:
            build.build(self.out, quiet=True)
        self.assertIn('Did you mean "plant"?', str(e.exception))

    def test_links_that_lead_nowhere_are_found(self):
        self.make()
        about = self.out / "about" / "index.html"
        text = about.read_text(encoding="utf-8")
        for right, wrong in (
            ('href="../contact/"', 'href="../contcat/"'),
            ('href="../contact/"', 'href="../contact/#nothing"'),
            ("/css/site.css", "/css/Site.css"),  # Windows would find it, a web host would not
        ):
            self.assertIn(right, text)
            about.write_text(text.replace(right, wrong), encoding="utf-8")
            self.assertEqual(len(build.check_links(self.out)), 1, wrong)

    def test_public_site(self):
        self.edit("site.toml", 'url = "" ', 'url = "https://example.com/me/" ')
        self.edit("site.toml", "published = false", "published = true")
        pages = self.make()
        self.assertNotIn("noindex", pages["index.html"])
        self.assertIn('<link rel="canonical" href="https://example.com/me/about/">', pages["about/index.html"])
        self.assertIn('content="noindex"', pages["404.html"])
        self.assertIn('href="/me/assets/', pages["404.html"], "the page for wrong addresses works in a sub-folder")
        sitemap = (self.out / "sitemap.xml").read_text(encoding="utf-8")
        self.assertEqual(sitemap.count("<loc>"), len(pages) - 1)
        self.assertIn("Sitemap: https://example.com/me/sitemap.xml", (self.out / "robots.txt").read_text(encoding="utf-8"))


FONT_LIST = """/* cyrillic */
@font-face { font-family: 'Sofia Sans'; src: url(ADDRESS/cyrillic.woff2) format('woff2'); }
/* latin-ext */
@font-face { font-family: 'Sofia Sans'; src: url(ADDRESS/ext.woff2) format('woff2'); }
/* latin */
@font-face { font-family: 'Sofia Sans'; src: url(ADDRESS/a.woff2) format('woff2'); }
/* latin */
@font-face { font-family: 'Sofia Sans Condensed'; src: url(ADDRESS/b.woff2) format('woff2'); }
"""


class SaveTests(unittest.TestCase):
    """Saves photos and fonts from a small stand-in server on this computer."""

    def setUp(self):
        asked = self.asked = []

        class Stand(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                asked.append(self.path)
                home = f"http://127.0.0.1:{self.server.server_address[1]}"
                body = {"/fonts": FONT_LIST.replace("ADDRESS", home).encode(), "/wrong": b"<html>Sorry</html>"}.get(self.path, b"wOF2" + b"x" * 99 if self.path.endswith(".woff2") else b"RIFF\0\0\0\0WEBP" + b"x" * 99)
                self.send_response(200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Stand)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.home = f"http://127.0.0.1:{server.server_address[1]}"
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.src = Path(folder.name, "src")
        self.dist = Path(folder.name, "dist")
        quiet = contextlib.redirect_stdout(io.StringIO())
        quiet.__enter__()
        self.addCleanup(quiet.__exit__, None, None, None)

    def test_saved_files_replace_the_other_servers(self):
        shutil.copytree(ROOT / "src", self.src, ignore=shutil.ignore_patterns("photos", "fonts"))
        self.addCleanup(setattr, build, "SRC", build.SRC)
        build.SRC = self.src
        photos = build.Photos(build.load()["photos"])
        real = photos.remote
        photos.remote = lambda *a, **k: real(*a, **k).replace("https://images.unsplash.com", self.home)
        keep.save_photos(photos, build.WIDTHS)
        self.assertEqual(photos.waiting(), [])
        for own in (ROOT / "src" / "img" / "photos").glob("chart-*"):
            shutil.copy(own, photos.folder)
        keep.save_fonts(self.home + "/fonts", self.src / "fonts")
        self.assertEqual(sorted(f.name for f in (self.src / "fonts").iterdir()), ["fonts.css", "sofia-sans-condensed-latin.woff2", "sofia-sans-latin-ext.woff2", "sofia-sans-latin.woff2"])
        count = len(self.asked)
        keep.save_photos(photos, build.WIDTHS)
        keep.save_fonts(self.home + "/fonts", self.src / "fonts")
        self.assertEqual(len(self.asked), count, "saved files are not loaded again")
        photos.entries["cooling"]["id"] += "-new"
        (photos.folder / "my-own.webp").write_bytes(b"mine")
        self.assertEqual(photos.waiting(), ["cooling"], "a new id needs a new photo")
        keep.save_photos(photos, build.WIDTHS)
        self.assertEqual(len(list(photos.folder.glob("cooling-*"))), len(build.WIDTHS), "the old photo is removed")
        self.assertTrue((photos.folder / "my-own.webp").exists())
        photos.entries["cooling"]["id"] = photos.entries["cooling"]["id"].removesuffix("-new")
        keep.save_photos(photos, build.WIDTHS)
        self.assertTrue(build.build(self.dist))
        for f in [*self.dist.rglob("*.html"), *self.dist.rglob("*.css"), self.dist / "_headers"]:
            text = re.sub(r'<a [^>]*>', "", f.read_text(encoding="utf-8"))
            for place in ("fonts.googleapis.com", "fonts.gstatic.com", "images.unsplash.com", "127.0.0.1"):
                self.assertNotIn(place, text, f)
        self.assertIn('as="font"', (self.dist / "index.html").read_text(encoding="utf-8"))

    def test_a_wrong_answer_is_not_saved(self):
        with self.assertRaisesRegex(keep.SaveError, "did not send a font list"):
            keep.save_fonts(self.home + "/wrong", self.src / "fonts")
        self.assertFalse((self.src / "fonts" / "fonts.css").exists())
        with self.assertRaisesRegex(keep.SaveError, "Check your internet connection"):
            keep.fetch("http://127.0.0.1:9/nothing", "photo")


if __name__ == "__main__":
    unittest.main()
