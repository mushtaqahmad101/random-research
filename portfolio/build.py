"""Builds the website from the content folder.

    python build.py              build the site into dist/
    python build.py --serve      build it and show it at http://localhost:4173
    python build.py --export     also make the CV as a PDF and the pictures for shared links (needs Google Chrome)
    python build.py --save       save the photos and fonts in the site, so pages load nothing from other servers

Needs Python 3.12 or newer and nothing else. dist/ is what you upload to a web host.
"""
import argparse
import base64
import datetime as dt
import functools
import hashlib
import html
import http.server
import json
import posixpath
import re
import shutil
import sys
import tempfile
import threading
from pathlib import Path
from urllib.parse import urlsplit

from sitetools.content import Reader, shape
from sitetools.export import ExportError, export
from sitetools.keep import SaveError, save_fonts, save_photos
from sitetools.template import Safe, TemplateError, Templates

ROOT = Path(__file__).resolve().parent
PARTS = ("css", "js", "img", "fonts")  # folders in src that pages load from. fonts appears after --save
CONTENT, SRC, DIST = ROOT / "content", ROOT / "src", ROOT / "dist"
WIDTHS = (480, 800, 1200, 1800)  # every saved photo exists in these widths
FONTS = "https://fonts.googleapis.com/css2?family=Sofia+Sans:wght@400..800&family=Sofia+Sans+Condensed:wght@600..900&display=swap"
EXPORTED = SRC / "exported.txt"  # remembers which texts the CV file and the sharing pictures were made from


class ContentError(Exception):
    pass


# ---------------------------------------------------------------- helpers for the templates

def sentence(items):
    """["a", "b", "c"] becomes "a, b, c"."""
    return ", ".join(items)


def few(items, most=5):
    return ", ".join(items[:most])


def short(address):
    """An address without https:// and without the slash at the end."""
    return re.sub(r"^https?://(www\.)?", "", address).rstrip("/")


def breakable(text):
    """Lets a long address break after a slash or before the @ instead of in the middle of a word."""
    return Safe(re.sub(r"(?<=/)(?=.)|(?=@)", "<wbr>", html.escape(text)))


def make_prose(root):
    def prose(text):
        """Turns text into paragraphs. An empty line starts a new one, [words](address) becomes a link."""
        def link(m):
            address = root + m[2].lstrip("/") if m[2].startswith("/") else m[2]
            return f'<a href="{address}"{"" if address.startswith((root, "#", "mailto:")) else " rel=noopener"}>{m[1]}</a>'

        parts = [p.strip() for p in re.split(r"\n\s*\n", (text or "").strip()) if p.strip()]
        return Safe("\n".join(f"<p>{re.sub(r'\[([^\]]+)\]\(([^)\s]+)\)', link, html.escape(' '.join(p.split()), quote=True))}</p>" for p in parts))
    return prose


class Photos:
    """Finds each photo: saved in several sizes, one file of your own, or still on Unsplash."""

    def __init__(self, entries):
        self.entries, self.folder = entries, SRC / "img" / "photos"

    def path(self, name, width):
        """The id is part of the name, so a new id never shows the old photo."""
        return self.folder / f"{name}-{hashlib.sha256(self.entries[name]['id'].encode()).hexdigest()[:6]}-{width}.webp"

    def use(self, names):
        """Keeps only the photos that pages show. The others stay in the list, but are not copied to the site."""
        self.entries = {n: p for n, p in self.entries.items() if n in names}
        return {p["file"] for p in self.entries.values() if p["file"]} | {self.path(n, w).name for n, p in self.entries.items() if not p["file"] for w in WIDTHS}

    def is_saved(self, name):
        return all(self.path(name, w).exists() for w in WIDTHS)

    def waiting(self):
        return [n for n, p in self.entries.items() if not p["file"] and not self.is_saved(n)]

    def remote(self, name, width, kind="auto=format"):
        return f"https://images.unsplash.com/{self.entries[name]['id']}?{kind}&fit=max&q=72&w={width}"

    def helper(self, assets):
        def photo(name, sizes="100vw", cls="", alt=None, eager=False):
            if name not in self.entries:
                raise ContentError(f'There is no photo called "{name}" in content/photos.toml')
            p = self.entries[name]
            attrs = [f'class="{cls}"'] if cls else []
            if p["file"]:
                attrs.append(f'src="{assets}img/photos/{html.escape(p["file"])}"')
            else:
                address = (lambda w: f"{assets}img/photos/{self.path(name, w).name}") if self.is_saved(name) else (lambda w: html.escape(self.remote(name, w)))
                attrs += [f'src="{address(800)}"', f'srcset="{", ".join(f"{address(w)} {w}w" for w in WIDTHS)}"', f'sizes="{sizes}"']
            attrs.append('width="1200" height="800"')
            attrs.append('fetchpriority="high"' if eager else 'loading="lazy" decoding="async"')
            style = ([f'object-position: {p["focus"]}'] if p["focus"] else []) + ([f'--zoom: {p["zoom"]}; --from: {p["focus"] or "50% 50%"}'] if p["zoom"] else [])
            if style:
                attrs.append(f'style="{html.escape("; ".join(style), quote=True)}"')
            attrs.append(f'alt="{html.escape(p["alt"] if alt is None else alt, quote=True)}"')
            return Safe(f'<img {" ".join(attrs)}>')
        return photo


def make_icon(assets, names):
    def icon(name):
        if name not in names:
            raise ContentError(f'There is no icon called "{name}" in src/img/icons.svg')
        return Safe(f'<svg class="icon" aria-hidden="true" focusable="false"><use href="{assets}img/icons.svg#{name}"/></svg>')
    return icon


# ---------------------------------------------------------------- what search engines and shared links read

def structured_data(page, data, url):
    person = data["person"]
    me = {
        "@type": "Person", "@id": f"{url}/#me" if url else "#me", "name": person["name"], "jobTitle": data["cv"]["job"][0]["title"],
        "worksFor": {"@type": "Organization", "name": person["employer"]},
        "alumniOf": {"@type": "CollegeOrUniversity", "name": person["university"]},
        "knowsAbout": [s["name"] for s in data["services"]["service"]], "sameAs": [person["linkedin"], person["github"]],
    }
    if url:
        me |= {"url": f"{url}/", "image": f"{url}/mushtaq-ahmad.jpg"}
    if page["kind"] == "home":
        nodes = [{"@type": "WebSite", "name": person["name"], "description": page["description"], "inLanguage": "en", "author": {"@id": me["@id"]}, **({"url": f"{url}/"} if url else {})}, me]
    elif page["kind"] in ("about", "cv"):
        nodes = [{"@type": "ProfilePage", "name": page["title"], "inLanguage": "en", "mainEntity": me}]
    elif page["kind"] == "work":
        article = {"@type": "TechArticle", "headline": page["heading"], "description": page["description"], "inLanguage": "en", "author": me}
        if url:
            article |= {"url": page["address"], "image": page["image"]}
        nodes = [article]
    elif page["kind"] == "services":
        nodes = [{"@type": "Service", "name": s["name"], "description": s["text"], "provider": me} for s in data["services"]["service"]]
    elif page["kind"] == "contact":
        nodes = [{"@type": "ContactPage", "name": page["title"], "inLanguage": "en", "mainEntity": me}]
    else:
        return Safe("")
    if url and page["path"] and page["kind"] != "home":
        steps = [("Home", f"{url}/"), (page["heading"], page["address"])]
        nodes.append({"@type": "BreadcrumbList", "itemListElement": [{"@type": "ListItem", "position": i + 1, "name": n, "item": a} for i, (n, a) in enumerate(steps)]})
    text = json.dumps({"@context": "https://schema.org", "@graph": nodes}, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    return Safe(f'<script type="application/ld+json">{text}</script>')


def meta_tags(page, person, url, live):
    e = functools.partial(html.escape, quote=True)
    tags = [("property", "og:type", "article" if page["kind"] == "work" else "website"), ("property", "og:site_name", person["name"]), ("property", "og:locale", "en_GB"),
            ("property", "og:title", page["title"]), ("property", "og:description", page["description"]), ("name", "twitter:card", "summary_large_image")]
    if url:
        tags += [("property", "og:url", page["address"]), ("property", "og:image", page["image"]), ("property", "og:image:width", "1200"), ("property", "og:image:height", "630"),
                 ("property", "og:image:alt", f'{page["heading"]}, {person["name"]}')]
    lines = [f'<meta {kind}="{name}" content="{e(value)}">' for kind, name, value in tags]
    if url and page["kind"] != "lost":
        lines.append(f'<link rel="canonical" href="{e(page["address"])}">')
    if not live or page["kind"] == "lost":
        lines.append('<meta name="robots" content="noindex">')
    return Safe("\n".join(lines))


# ---------------------------------------------------------------- the build

def load():
    icons = set(re.findall(r'<symbol id="([\w-]+)"', (SRC / "img" / "icons.svg").read_text(encoding="utf-8")))
    demos = {f.stem for f in (SRC / "js" / "demos").glob("*.js")}
    reader = Reader(CONTENT, icons, demos)
    data = reader.everything()
    if reader.problems:
        raise ContentError("Nothing was built. Please fix this first:\n" + "\n".join(f"  {p}" for p in reader.problems))
    data["icons"] = icons
    prepare(data)
    return data


def photo_names(value):
    """Every photo that some entry asks for."""
    if isinstance(value, dict):
        own = {value["photo"]} if isinstance(value.get("photo"), str) else set()
        return own.union(*(photo_names(v) for k, v in value.items() if k != "next"))  # "next" leads round in a circle
    return set().union(*(photo_names(v) for v in value)) if isinstance(value, list) else set()


def prepare(data):
    """Everything on the pages that follows from the entries: neighbours, colours of the bands, links between skills and projects."""
    projects = data["projects"]
    pages = [p for p in projects if p["page"]]
    for i, p in enumerate(pages):
        p["next"] = pages[(i + 1) % len(pages)] if len(pages) > 1 else None
        for k, part in enumerate(p["part"]):
            part["id"] = f"part-{k + 1}"
            part["band"] = "band" if k % 2 == 0 else "band band--alt"
    big = [p for p in projects if p["big"]]
    data |= {"big": big, "small": [p for p in projects if not p["big"]], "case_studies": pages, "demos": [p for p in projects if p["demo"]], "cv_projects": [p for p in projects if p["cv"]]}
    words = "No One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve".split()
    count = words[len(big)] if len(big) < len(words) else str(len(big))
    for entry in data["home"]["line"]:
        entry["title"] = entry["title"].replace("{projects}", count)
    data["home"]["projects"]["text"] = (data["home"]["projects"].get("text") or "").replace("{projects}", count)
    for c in data["home"]["card"]:
        c["text"] = c["text"].replace("{email}", data["person"]["email"])
    look = {"job": ("mint", "briefcase"), "course": ("mint", "book"), "education": ("mint", "cap")}
    career = [{**entry, "tone": look[kind][0], "icon": look[kind][1]} for kind in look for entry in data["cv"][kind]]
    months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()

    def newest_first(entry):
        def when(text):
            month, _, year = text.rpartition(" ")
            return (int(year), months.index(month[:3]) if month else 11) if year.isdigit() else (9999, 0)  # a year alone counts as its end
        return when(entry["end"]), when(entry["start"])

    data["career"] = sorted(career, key=newest_first, reverse=True)


def asset_version():
    """One short code for all styles, scripts and pictures. It changes when any of them changes, so browsers never show old ones."""
    h = hashlib.sha256()
    for folder in PARTS:
        for f in sorted((SRC / folder).rglob("*")):
            if f.is_file():
                h.update(f.relative_to(SRC).as_posix().encode() + f.read_bytes())
    return h.hexdigest()[:8]


def smaller_css(text):
    """Leaves out notes and line breaks."""
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    return re.sub(r"\s*([{};])\s*", r"\1", re.sub(r"\s+", " ", text)).replace(";}", "}").strip() + "\n"


def list_pages(data):
    texts = data["pages"]
    page = lambda path, template, kind, heading, **more: {"path": path, "template": f"pages/{template}.html", "kind": kind, "heading": heading, "demos": False, **more}
    yield page("", "home", "home", data["person"]["name"], **{**texts["home"], "demos": bool(data["demos"])}, picture="home")
    for p in data["case_studies"]:
        yield page(f"work/{p['slug']}/", "project", "work", p["title"], title=f"{p['title']} | {data['person']['name']}", description=p["description"], picture=p["slug"], project=p) | {"demos": any(x["type"] == "demo" for x in p["part"])}
    yield page("services/", "services", "services", "Services", **texts["services"], picture="home")
    yield page("about/", "about", "about", f"About {data['person']['name']}", **texts["about"], picture="about")
    yield page("cv/", "cv", "cv", "CV", **texts["cv"], picture="about")
    yield page("contact/", "contact", "contact", "Contact", **texts["contact"], picture="home")
    yield page("404.html", "404", "lost", "Page not found", **texts["lost"], picture="home")


def shown_on_paper(data):
    """A short code for everything the CV file and the sharing pictures show. It changes when one of these texts changes."""
    projects = [{k: p[k] for k in ("slug", "title", "tone", "icon", "card", "tools", "facts", "cv", "page")} for p in data["projects"]]
    for p in projects:
        p["facts"] = [{k: f[k] for k in ("value", "label")} for f in p["facts"]]
    return hashlib.sha256(json.dumps([data["site"]["url"], data["person"], data["cv"], data["home"]["title"], data["about"]["title"], projects], sort_keys=True).encode()).hexdigest()[:16]


def make_paper():
    """Makes the CV file and the sharing pictures, from pages that exist only for that moment."""
    data = load()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        build(Path(folder), quiet=True, paper=True)
        names = [f.stem for f in Path(folder, "paper").glob("*.html") if f.stem != "cv"]
        with server(0, folder) as s:
            threading.Thread(target=s.serve_forever, daemon=True).start()
            for old in (SRC / "static" / "og").glob("*.png"):
                if old.stem not in names:
                    old.unlink()  # its project is gone or hidden
            export(f"http://127.0.0.1:{s.server_address[1]}", SRC / "static" / data["person"]["cv"], names, SRC / "static" / "og")
            s.shutdown()
    EXPORTED.write_text(shown_on_paper(data) + "\n", encoding="utf-8")


def build(target=DIST, quiet=False, paper=False):
    data = load()
    site, person = data["site"], data["person"]
    url = (site["url"] or "").rstrip("/")
    top = f"{urlsplit(url).path}/"  # "/", or "/folder/" when the site lives in a folder of a web address
    live = bool(site["published"] and url)
    if target.exists():
        shutil.rmtree(target)
    version = asset_version()
    photos = Photos(data["photos"])
    shown = photos.use(photo_names({k: v for k, v in data.items() if k != "photos"}))
    for folder in PARTS:
        if (SRC / folder).exists():
            shutil.copytree(SRC / folder, target / "assets" / version / folder, ignore=lambda place, names: [n for n in names if Path(place).name == "photos" and n not in shown])
    for css in (target / "assets" / version / "css").glob("*.css"):
        css.write_text(smaller_css(css.read_text(encoding="utf-8")), encoding="utf-8", newline="\n")
    shutil.copytree(SRC / "static", target, dirs_exist_ok=True)

    waiting = photos.waiting()
    font_files = sorted(f.name for f in (SRC / "fonts").glob("*-latin.woff2")) if (SRC / "fonts" / "fonts.css").exists() else []
    templates = Templates(SRC / "templates", sentence=sentence, few=few, short=short, breakable=breakable, length=len, grid=lambda items, most: shape(len(items), most))
    pages = list(list_pages(data))
    for picture in (target / "og").glob("*.png"):
        if picture.stem not in {p["picture"] for p in pages}:
            picture.unlink()  # nothing of a hidden or removed project goes online

    def values_for(page, root, paper=False):
        assets = f"{root}assets/{version}/"
        skills = [s | {"projects": [{"title": p["title"], "address": f"{root}work/{p['slug']}/" if p["page"] else p["link"] or f"{root}#work"} for p in data["projects"] if p["slug"] in s["used_in"]]} for s in data["skills"]]
        proof = {p["slug"]: {"title": p["title"], "address": f"{root}work/{p['slug']}/" if p["page"] else p["link"] or f"{root}#work"} for p in data["projects"]}
        services = data["services"] | {"service": [s | {"proof": proof.get(s["proof"])} for s in data["services"]["service"]]}
        return {
            "services": services, **{k: data[k] for k in ("site", "person", "home", "about", "cv", "contact", "also", "big", "small", "demos", "case_studies", "cv_projects", "career")},
            "skills": skills, "page": page, "p": page.get("project"), "next": (page.get("project") or {}).get("next"), "root": root, "assets": assets, "paper": paper,
            "fonts": f"{assets}fonts/fonts.css" if font_files else FONTS, "font_files": font_files, "waiting": waiting, "year": dt.date.today().year,
            "photo": photos.helper(assets), "frame_sizes": "(max-width: 860px) 100vw, 644px", "icon": make_icon(assets, data["icons"]), "prose": make_prose(root),
        }

    def save(out, text):
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(text, encoding="utf-8", newline="\n")

    for page in pages:
        picture = page["picture"] if (SRC / "static" / "og" / f"{page['picture']}.png").exists() else "home"
        page |= {"address": f"{url}/{page['path']}", "image": f"{url}/og/{picture}.png"}
        page["meta"], page["json_ld"] = meta_tags(page, person, url, live), structured_data(page, data, url)
        values = values_for(page, top if page["kind"] == "lost" else "../" * page["path"].count("/") or "./")
        save(target / (page["path"] if page["kind"] == "lost" else page["path"] + "index.html"), templates.render("layout.html", **values, content=templates.render(page["template"], **values)))
        if paper:
            values = values_for(page, "../", paper=True)
            if page["kind"] in ("home", "about", "work"):
                save(target / "paper" / f"{page['picture']}.html", templates.render("share.html", **values))
            elif page["kind"] == "cv":
                save(target / "paper" / "cv.html", templates.render("layout.html", **values, content=templates.render(page["template"], **values)))

    (target / "robots.txt").write_text(f"User-agent: *\nAllow: /\nSitemap: {url}/sitemap.xml\n" if live else "User-agent: *\nDisallow: /\n", encoding="utf-8")
    if live:
        rows = "".join(f"<url><loc>{html.escape(p['address'])}</loc></url>" for p in pages if p["kind"] != "lost")
        (target / "sitemap.xml").write_text(f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{rows}</urlset>\n', encoding="utf-8")
    (target / "_headers").write_text(server_headers(waiting, font_files), encoding="utf-8", newline="\n")
    problems = check_links(target, top)
    if not quiet:
        report(data, pages, site, url, live, waiting, font_files, problems)
    return not problems


def server_headers(waiting, font_files):
    """Rules for the web host. Pages may only load what the site really uses, so nothing foreign can run in them."""
    own = re.findall(r"<script>(.*?)</script>", (SRC / "templates" / "layout.html").read_text(encoding="utf-8"), re.S)
    scripts = " ".join(f"'sha256-{base64.b64encode(hashlib.sha256(s.encode()).digest()).decode()}'" for s in own)
    rules = [
        "default-src 'self'", f"script-src 'self' {scripts}", "img-src 'self' data:" + (" https://images.unsplash.com" if waiting else ""),
        "style-src 'self' 'unsafe-inline'" + ("" if font_files else " https://fonts.googleapis.com"), "font-src 'self'" + ("" if font_files else " https://fonts.gstatic.com"),
        "form-action 'self' mailto:", "base-uri 'self'", "object-src 'none'", "frame-ancestors 'none'",
    ]
    return (SRC / "static" / "_headers").read_text(encoding="utf-8").replace("/*\n", f"/*\n  Content-Security-Policy: {'; '.join(rules)}\n", 1)


def report(data, pages, site, url, live, waiting, font_files, problems):
    print(f"Built {len(pages)} pages into {DIST} ({'public' if live else 'private preview, hidden from search engines'})")
    for p in problems:
        print("  broken link:", p)
    if site["published"] and not url:
        print('Note: "published" is true, but "url" in content/site.toml is empty. The site stays hidden from search engines.')
    elsewhere = ([f"{len(waiting)} photos from Unsplash"] if waiting else []) + ([] if font_files else ["the fonts from Google"])
    if elsewhere:
        print(f"Note: pages still load {' and '.join(elsewhere)}. To save them in the site, run: python build.py --save")
    if not EXPORTED.exists() or EXPORTED.read_text(encoding="utf-8").strip() != shown_on_paper(data):
        print("Note: the CV or a project changed after the CV file and the sharing pictures were made. To renew them, run: python build.py --export")


def check_links(target, top="/"):
    """Every link, picture and script on every page must exist, with the same capital letters (web hosts care, Windows does not), and so must every #section."""
    files = {f.relative_to(target).as_posix() for f in target.rglob("*") if f.is_file()}
    pages = {name: (target / name).read_text(encoding="utf-8") for name in sorted(files) if name.endswith(".html")}
    ids, bad = {}, []
    for name, text in pages.items():
        found = re.findall(r'\sid="([^"]+)"', text)
        ids[name] = set(found)
        bad += [f"{name} uses the id {i} twice" for i in sorted({i for i in found if found.count(i) > 1})]
    for name, text in pages.items():
        addresses = re.findall(r'\s(?:href|src|poster|action)="([^"]+)"', text) + [a.split()[0] for s in re.findall(r'\ssrcset="([^"]+)"', text) for a in s.split(", ")]
        for ref in sorted(set(addresses)):
            if re.match(r"(https?:|mailto:|data:|tel:)", ref):
                continue
            place, _, section = html.unescape(ref).partition("#")
            place = place.partition("?")[0]
            to = name
            if place:
                to = posixpath.normpath(place.removeprefix(top) if place.startswith("/") else posixpath.join(posixpath.dirname(name), place))
                if to not in files:
                    to = posixpath.normpath(f"{to}/index.html")  # the address of a folder shows its index.html
            if to not in files:
                bad.append(f"{name} -> {ref}")
            elif section and to in ids and section not in ids[to]:
                bad.append(f"{name} -> {ref} (there is no such section)")
    return bad


# ---------------------------------------------------------------- preview

class PreviewServer(http.server.ThreadingHTTPServer):
    request_queue_size = 128  # a page asks for many files at the same moment


class Preview(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    renew = False  # with --serve, an open page loads itself again after every build
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".webp": "image/webp", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_error(self, code, message=None, explain=None):
        page = Path(self.directory) / "404.html"
        if code == 404 and page.exists():
            body = page.read_bytes()
            self.send_response(404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            super().send_error(code, message, explain)

    def do_GET(self):
        if not self.renew:
            return super().do_GET()
        page = Path(self.translate_path(self.path))
        if self.path.split("?")[0].endswith("/"):
            page /= "index.html"
        try:
            built = str((Path(self.directory) / "index.html").stat().st_mtime_ns)
            if self.path == "/__built":
                body, kind = built.encode(), "text/plain"
            elif page.suffix == ".html" and page.is_file():
                body, kind = page.read_bytes() + RENEW.replace("BUILT", built).encode(), "text/html"
            else:
                return super().do_GET()
        except OSError:  # a build is replacing the files at this moment
            return self.send_error(503)
        self.send_response(200)
        self.send_header("Content-Type", f"{kind}; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class RenewingPreview(Preview):
    renew = True


# Only the preview adds this to a page. The files in dist/ never contain it.
RENEW = """<script>setInterval(async () => { try { const r = await fetch('/__built'); if (r.ok && await r.text() !== 'BUILT') location.reload(); } catch {} }, 2000);</script>"""


def server(port, folder=DIST, handler=Preview):
    return PreviewServer(("127.0.0.1", port), functools.partial(handler, directory=str(folder)))


def main():
    ap = argparse.ArgumentParser(description="Build the website")
    ap.add_argument("--serve", action="store_true", help="show the site on this computer after building")
    ap.add_argument("--port", type=int, default=4173)
    ap.add_argument("--export", action="store_true", help="make the CV as a PDF and the pictures for shared links")
    ap.add_argument("--save", action="store_true", help="save the photos and fonts in the site")
    args = ap.parse_args()
    try:
        if args.save:
            save_photos(Photos(load()["photos"]), WIDTHS)
            save_fonts(FONTS, SRC / "fonts")
        ok = build(quiet=args.export)
        if args.export:
            make_paper()
            ok = build()
    except (ContentError, TemplateError, ExportError, SaveError) as e:
        sys.exit(str(e))
    if args.serve:
        with server(args.port, handler=RenewingPreview) as s:
            print(f"Open http://localhost:{args.port}  (Ctrl+C stops it)")
            try:
                s.serve_forever()
            except KeyboardInterrupt:
                pass
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
