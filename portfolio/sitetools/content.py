"""Reads the content folder and checks every entry.

A mistake never ends in a broken page. The build stops and says in plain words which file to fix, and how.
"""
import difflib
import re
import tomllib

TONES = ("sky", "mint", "peach", "rose", "lilac", "slate")
UNIT = re.compile(r"(?<=\d) (?=(?:°C|kWh|kW|MWh|MW|kVA|GB|MB|ms|bar|%)(?![A-Za-z]))")


WHEN = re.compile(r"(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* )?\d{4}|present")


def tidy(text):
    """Takes stray spaces off the ends and keeps a number and its unit on one line: 30 °C, 59 kW."""
    return UNIT.sub("\u00a0", text.strip())


class Field:
    """One line of an entry: what kind of value it holds, whether it is needed, and an example for the error message."""

    def __init__(self, kind, example="", default=None, needed=False, choices=None):
        self.kind, self.example, self.default, self.needed, self.choices = kind, example, default, needed, choices


def need(kind, example, choices=None):
    return Field(kind, example, needed=True, choices=choices)


def maybe(kind, default=None, choices=None):
    return Field(kind, default=default, choices=choices)


KINDS = {"text": (str, "a text in quotes"), "number": ((int, float), "a number without quotes"), "yes/no": (bool, "true or false without quotes"),
         "texts": (list, 'a list such as ["one", "two"]'), "entries": (list, "a list of entries"), "table": (dict, "a group of lines under a [heading]")}

PHOTO = {"id": maybe("text"), "file": maybe("text"), "page": maybe("text"), "by": maybe("text"), "focus": maybe("text"), "zoom": maybe("text"), "alt": need("text", 'alt = "What the picture shows"')}
FACT = {"value": need("text", 'value = "51"'), "label": need("text", 'label = "tests, all passing"'), "short": maybe("text")}
ITEM = {"title": need("text", 'title = "Read and check"'), "text": need("text", 'text = "What happens in this step."'), "who": maybe("text"), "icon": maybe("text", choices="icons")}
DEMO = {"file": need("text", 'file = "cooling"', choices="demos"), "tab": maybe("text"), "title": need("text", 'title = "Nine towers, one target"'),
        "text": need("text", 'text = "What to try."'), "hint": maybe("text")}
PARTS = {
    "text": {"type": need("text", ""), "title": need("text", 'title = "The problem"'), "text": need("text", 'text = """\nFirst paragraph.\n"""')},
    "demo": {"type": need("text", ""), **DEMO},
    "steps": {"type": need("text", ""), "title": need("text", 'title = "How it works"'), "text": maybe("text"), "item": need("entries", "[[part.item]]")},
    "points": {"type": need("text", ""), "title": need("text", 'title = "Decisions that shaped it"'), "text": maybe("text"), "item": need("entries", "[[part.item]]")},
    "figures": {"type": need("text", ""), "title": need("text", 'title = "Results"'), "note": maybe("text"), "item": need("entries", "[[part.item]]")},
}
PROJECT = {
    "title": need("text", 'title = "Optimisation engine"'), "kind": maybe("text"), "order": maybe("number", 999), "big": maybe("yes/no", True), "hidden": maybe("yes/no", False),
    "tone": need("text", 'tone = "sky"', choices="tones"), "icon": need("text", 'icon = "fan"', choices="icons"), "photo": need("text", 'photo = "cooling"', choices="photos"),
    "card": need("text", 'card = "One or two sentences for the card."'), "tools": need("texts", 'tools = ["Python", "NumPy"]'),
    "facts": maybe("entries", []), "lead": maybe("text"), "description": maybe("text"), "my_part": maybe("text"), "scope": maybe("text"),
    "link": maybe("text"), "link_text": maybe("text", "See the code on GitHub"), "cv": maybe("texts", []), "demo": maybe("table"), "part": maybe("entries", []),
}
SKILL = {"name": need("text", 'name = "Machine learning"'), "tone": need("text", 'tone = "lilac"', choices="tones"), "icon": need("text", 'icon = "trend"', choices="icons"),
         "text": need("text", 'text = "One sentence about it."'), "tools": need("texts", 'tools = ["scikit-learn"]'), "used_in": need("texts", 'used_in = ["cooling-tower-optimiser"]', choices="projects")}
JOB = {"title": need("text", 'title = "Data Scientist and AI Engineer"'), "at": need("text", 'at = "Nexalyze"'), "start": need("text", 'start = "Oct 2024"'), "end": need("text", 'end = "present"'),
       "text": maybe("text"), "points": maybe("texts", []), "grade": maybe("text")}
GROUP = {"name": need("text", 'name = "Machine learning"'), "items": need("texts", 'items = ["scikit-learn"]')}
CV = {"summary": need("text", 'summary = "Two or three sentences."'), "photo": need("text", 'photo = "pipes"', choices="photos"), "interests": maybe("texts", []), "job": need("entries", "[[job]]"), "education": need("entries", "[[education]]"),
      "course": maybe("entries", []), "skill_group": need("entries", "[[skill_group]]"), "language": maybe("entries", [])}
SKILLS = {"skill": need("entries", "[[skill]]"), "also": maybe("texts", [])}
LANGUAGE = {"name": need("text", 'name = "English"'), "level": need("text", 'level = "professional"')}
TILE = {**FACT, "tone": need("text", 'tone = "mint"', choices="tones"), "photo": maybe("text", choices="photos")}
WAY = {"title": need("text", 'title = "Start simple"'), "text": need("text", 'text = "One or two sentences."'), "tone": need("text", 'tone = "mint"', choices="tones"),
       "icon": need("text", 'icon = "bulb"', choices="icons"), "photo": need("text", 'photo = "maths"', choices="photos")}
CARD = {**WAY, "link": maybe("text")}
ABOUT = {"title": need("text", 'title = "I\'m …"'), "lead": need("text", "lead = …"), "story_title": need("text", "story_title = …"), "story": need("text", "story = …"), "quote": maybe("text"),
         "ways_title": need("text", "ways_title = …"), "ways_text": maybe("text"), "tile": maybe("entries", []), "way": maybe("entries", [])}
QUESTION = {"q": need("text", 'q = "What are you working on now?"'), "a": need("text", 'a = "The answer."')}
CONTACT = {"title": need("text", "title = …"), "lead": need("text", "lead = …"), "photo": need("text", 'photo = "office"', choices="photos"), "question": maybe("entries", [])}
SERVICES = {"title": need("text", "title = …"), "lead": need("text", "lead = …"), "photo": need("text", 'photo = "circuit"', choices="photos"), "service": need("entries", "[[service]]")}
SERVICE = {"name": need("text", 'name = "Anomaly detection"'), "icon": need("text", 'icon = "pulse"', choices="icons"), "photo": need("text", 'photo = "signal"', choices="photos"),
           "text": need("text", 'text = "One sentence about it."'), "gets": need("texts", 'gets = ["What people get"]'), "proof": maybe("text")}
SECTION = {"title": need("text", 'title = "Projects"'), "text": maybe("text"), "lead": maybe("text")}
HOME = {"hello": maybe("text"), "title": need("text", "title = …"), "lead": need("text", "lead = …"), "job": need("text", 'job = "Data Scientist and AI Engineer"'),
        "since": maybe("text"), "line": maybe("entries", []), "card": maybe("entries", []), "projects": need("table", "[projects]"), "demos": need("table", "[demos]"), "small": need("table", "[small]"),
        "skills": need("table", "[skills]"), "about": need("table", "[about]"), "contact": need("table", "[contact]")}
SITE = {"site": need("table", "[site]"), "person": need("table", "[person]"), "page": need("table", "[page.home]")}
SITE_SITE = {"url": maybe("text", ""), "published": maybe("yes/no", False)}
SITE_PERSON = {k: need("text", f'{k} = "…"') for k in ("name", "role", "employer", "university", "email", "linkedin", "github", "cv")}
SITE_PAGE = {"title": need("text", 'title = "About me"'), "description": need("text", 'description = "One or two sentences for search engines."'), "photo": maybe("text", choices="photos")}
LINE = {"icon": need("text", 'icon = "cap"', choices="icons"), "title": need("text", 'title = "BS Mathematics"'), "text": maybe("text")}


def listed(names):
    names = [f'"{n}"' for n in names]
    return ", ".join(names[:-1]) + " or " + names[-1] if len(names) > 1 else "".join(names)


class Reader:
    """Collects every problem first, so you can fix them all in one go."""

    def __init__(self, folder, icons, demos):
        self.folder, self.problems = folder, []
        self.known = {"tones": TONES, "icons": sorted(icons), "demos": sorted(demos), "photos": (), "projects": ()}

    def say(self, where, text):
        self.problems.append(f"{where}: {text}")

    def toml(self, name):
        path = self.folder / name
        if not path.exists():
            self.say(f"content/{name}", "this file is missing")
            return {}
        try:
            return tomllib.loads(path.read_text(encoding="utf-8"))
        except tomllib.TOMLDecodeError as e:
            self.say(f"content/{name}", f"can't be read. {e}. Often a quote or a bracket is missing just before that place")
            return {}

    def entry(self, data, fields, where):
        """Checks one entry and fills in what was left out."""
        if not isinstance(data, dict):
            self.say(where, "this should be a group of lines, not a single value")
            return {k: f.default for k, f in fields.items()}
        for key in data:
            if key not in fields:
                near = difflib.get_close_matches(key, fields, 1)
                self.say(where, f'"{key}" is not a line this site knows.' + (f' Did you mean "{near[0]}"?' if near else f" It knows: {', '.join(fields)}"))
        done = {}
        for key, field in fields.items():
            value = data.get(key, field.default)
            if value is None or value == "":
                if field.needed:
                    self.say(where, f'"{key}" is missing. Add a line like: {field.example}')
                done[key] = None
                continue
            kind, words = KINDS[field.kind]
            wrong = not isinstance(value, kind) or (field.kind == "number" and isinstance(value, bool)) or (field.kind == "texts" and not all(isinstance(v, str) for v in value))
            if wrong:
                self.say(where, f'"{key}" should be {words}')
                done[key] = field.default
                continue
            if isinstance(value, str):
                value = tidy(value)
            elif field.kind == "texts":
                value = [tidy(v) for v in value]
            if field.choices and key in data:
                allowed = self.known[field.choices]
                for v in value if isinstance(value, list) else [value]:
                    if v not in allowed:
                        near = difflib.get_close_matches(v, allowed, 1)
                        place = {"photos": " Photos are listed in content/photos.toml.", "demos": " Demos are the files in src/js/demos.", "projects": " Use the file name of the project without .toml."}.get(field.choices, "")
                        self.say(where, f'"{key}" is "{v}", which does not exist.' + (f' Did you mean "{near[0]}"?' if near else f" Use {listed(allowed)}.") + place)
            done[key] = value
        return done

    def entries(self, data, fields, where, name):
        items = data if isinstance(data, list) else []
        return [self.entry(d, fields, f"{where}, {name} {i + 1}") for i, d in enumerate(items)]

    def photos(self):
        data = self.toml("photos.toml")
        done = {}
        for name, p in data.items():
            where = f"content/photos.toml, [{name}]"
            done[name] = self.entry(p, PHOTO, where) | {"name": name}
            if not (done[name]["id"] or done[name]["file"]):
                self.say(where, 'needs an "id" (a photo from Unsplash) or a "file" (your own picture in src/img/photos)')
        self.known["photos"] = tuple(done)
        return done

    def projects(self):
        found, names = [], []
        for path in sorted((self.folder / "projects").glob("*.toml")):
            if path.stem.startswith("_"):
                continue
            where = f"content/projects/{path.name}"
            if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", path.stem):
                self.say(where, "the file name becomes the web address, so use small letters, numbers and - only")
            p = self.entry(self.toml(f"projects/{path.name}"), PROJECT, where) | {"slug": path.stem, "where": where}
            p["facts"] = self.entries(p["facts"], FACT, where, "fact")
            if len(p["facts"]) not in (0, 3) and p["big"]:
                self.say(where, f'"facts" has {len(p["facts"])} entries. The card has room for exactly 3, or leave them out')
            if p["demo"] is not None:
                p["demo"] = self.entry(p["demo"], DEMO, f"{where}, [demo]")
            names.append(path.stem)
            parts = []
            for i, part in enumerate(p["part"]):
                here = f"{where}, part {i + 1}"
                kind = part.get("type")
                if kind not in PARTS:
                    self.say(here, f'"type" must be {listed(PARTS)}')
                    continue
                part = self.entry(part, PARTS[kind], here)
                if "item" in PARTS[kind]:
                    part["item"] = self.entries(part["item"], FACT if kind == "figures" else ITEM, here, "item")
                parts.append(part)
            p["part"] = parts
            p["page"] = bool(parts)
            if parts:
                for key, example in (("lead", 'lead = "Two or three sentences under the title."'), ("description", 'description = "One or two sentences for search engines."'), ("my_part", 'my_part = "The design and all of the code"')):
                    if not p[key]:
                        self.say(where, f'"{key}" is missing. A project with its own page needs it, for example: {example}')
            if p["description"] and len(p["description"]) > 200:
                self.say(where, f'"description" has {len(p["description"])} letters. Search engines cut it off after about 160, so keep it below 200')
            if not p["hidden"]:
                found.append(p)
        found.sort(key=lambda p: (p["order"], p["title"] or ""))
        self.known["projects"] = tuple(names)  # hidden ones too: a skill may go on naming them
        return found

    def everything(self):
        photos = self.photos()
        projects = self.projects()
        skills = self.entry(self.toml("skills.toml"), SKILLS, "content/skills.toml")
        cv = self.entry(self.toml("cv.toml"), CV, "content/cv.toml")
        for key, fields in (("job", JOB), ("education", JOB), ("course", JOB), ("skill_group", GROUP), ("language", LANGUAGE)):
            cv[key] = self.entries(cv[key], fields, "content/cv.toml", key)
        for key in ("job", "education", "course"):
            for i, e in enumerate(cv[key]):
                for line in ("start", "end"):
                    if e[line] and not WHEN.fullmatch(e[line]):
                        self.say(f"content/cv.toml, {key} {i + 1}", f'"{line}" is "{e[line]}". Write it like "Oct 2024", "2024" or "present"')
        about = self.entry(self.toml("about.toml"), ABOUT, "content/about.toml")
        about["tile"] = self.entries(about["tile"], TILE, "content/about.toml", "tile")
        about["way"] = self.entries(about["way"], WAY, "content/about.toml", "way")
        contact = self.entry(self.toml("contact.toml"), CONTACT, "content/contact.toml")
        contact["question"] = self.entries(contact["question"], QUESTION, "content/contact.toml", "question")
        services = self.entry(self.toml("services.toml"), SERVICES, "content/services.toml")
        services["service"] = self.entries(services["service"], SERVICE, "content/services.toml", "service")
        home = self.entry(self.toml("home.toml"), HOME, "content/home.toml")
        home["line"] = self.entries(home["line"], LINE, "content/home.toml", "line")
        home["card"] = self.entries(home["card"], CARD, "content/home.toml", "card")
        for key in ("projects", "demos", "small", "skills", "about", "contact"):
            home[key] = self.entry(home[key] or {}, SECTION, f"content/home.toml, [{key}]")
        site = self.entry(self.toml("site.toml"), SITE, "content/site.toml")
        address = self.entry(site["site"] or {}, SITE_SITE, "content/site.toml, [site]")
        if address["url"] and not re.fullmatch(r"https?://[^\s/?#]+(/[^\s?#]*)?", address["url"]):
            self.say("content/site.toml, [site]", f'"url" is "{address["url"]}". Write the whole address, for example "https://mushtaqahmad.dev"')
        pages = {}
        for key in ("home", "services", "about", "cv", "contact", "lost"):
            pages[key] = self.entry((site["page"] or {}).get(key, {}), SITE_PAGE, f"content/site.toml, [page.{key}]")
        return {
            "site": address, "person": self.entry(site["person"] or {}, SITE_PERSON, "content/site.toml, [person]"), "pages": pages,
            "photos": photos, "projects": projects, "cv": cv, "about": about, "contact": contact, "home": home, "services": services,
            "skills": self.entries(skills["skill"], SKILL, "content/skills.toml", "skill"), "also": skills["also"],
        }


def shape(count, most=4):
    """Picks the number of columns that leaves the fewest gaps, so rows look right with any number of cards.

    `free` is the number of empty places in the last row, `free2` the same when the screen only fits two columns.
    """
    if count <= most:
        cols = max(1, count)
    else:
        cols = min(range(most, 2 if most > 3 else 1, -1), key=lambda c: ((c - count % c) % c, -c))
    return {"cols": cols, "free": (cols - count % cols) % cols, "free2": count % 2, "count": count}
