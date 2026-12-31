"""Saves in the site what its pages would otherwise load from other servers: the Unsplash photos and the two fonts.

Run it with: python build.py --save. What is saved already is skipped.
Both may be used this way for free: the photos under https://unsplash.com/license, the fonts under the SIL Open Font License.
"""
import concurrent.futures
import re
import urllib.request

# Google sends the small, modern font files only to a modern browser
BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"
LETTERS = ("latin", "latin-ext")  # enough for English and for the names of the photographers


class SaveError(Exception):
    pass


def fetch(address, kind):
    """Gets one file and makes sure it is what it should be."""
    try:
        with urllib.request.urlopen(urllib.request.Request(address, headers={"User-Agent": BROWSER}), timeout=60) as answer:
            data = answer.read()
    except OSError as e:
        raise SaveError(f"Can't load {address} ({e}). Check your internet connection and try again.") from e
    if not {"photo": data[:4] == b"RIFF" and data[8:12] == b"WEBP", "font": data[:4] == b"wOF2", "font list": b"@font-face" in data}[kind]:
        raise SaveError(f"{address} did not send a {kind}")
    return data


OURS = re.compile(r".+-[0-9a-f]{6}-\d+\.webp")  # how saved photos are named


def save_photos(photos, widths):
    """Saves what is missing and removes saved photos that no entry uses any more. Your own pictures are never touched."""
    used = {photos.path(name, w) for name, p in photos.entries.items() if not p["file"] for w in widths}
    for old in photos.folder.glob("*.webp"):
        if OURS.fullmatch(old.name) and old not in used:
            old.unlink()
    jobs = [(name, w) for name in photos.waiting() for w in widths if not photos.path(name, w).exists()]
    if not jobs:
        return print("All photos are saved already.")
    photos.folder.mkdir(parents=True, exist_ok=True)
    total = 0
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        for (name, w), data in zip(jobs, pool.map(lambda job: fetch(photos.remote(*job, kind="fm=webp"), "photo"), jobs)):
            photos.path(name, w).write_bytes(data)
            total += len(data)
    print(f"Saved {len(jobs)} photo files, {total / 1e6:.1f} MB together, in {photos.folder}")


def save_fonts(address, folder):
    """fonts.css is written last. As long as it is missing, pages keep using the fonts from Google."""
    if (folder / "fonts.css").exists():
        return print("The fonts are saved already.")
    folder.mkdir(parents=True, exist_ok=True)
    rules, total = [], 0
    for letters, rule in re.findall(r"/\* ([\w-]+) \*/\s*(@font-face \{.*?\})", fetch(address, "font list").decode(), re.S):
        if letters not in LETTERS:
            continue
        name = f"{re.search(r"font-family: '([^']+)'", rule)[1].lower().replace(' ', '-')}-{letters}.woff2"
        source = re.search(r"url\(([^)]+)\)", rule)[1]
        data = fetch(source, "font")
        (folder / name).write_bytes(data)
        rules.append(rule.replace(source, name))
        total += len(data)
    if not rules:
        raise SaveError(f"{address} did not list any fonts")
    (folder / "fonts.css").write_text("\n".join(rules) + "\n", encoding="utf-8", newline="\n")
    print(f"Saved {len(rules)} font files, {total / 1e3:.0f} KB together, in {folder}")
