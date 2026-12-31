"""Makes the files that need a browser: the CV as a PDF and the pictures that show up when somebody shares a page.

Run it with: python build.py --export. It uses the Chrome or Edge that is already on the computer, without a window.
"""
import concurrent.futures
import os
import shutil
import subprocess
import tempfile
from pathlib import Path


class ExportError(Exception):
    pass


def find_browser():
    for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"):
        if path := shutil.which(name):
            return path
    folders = [os.environ[k] for k in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA") if k in os.environ]
    places = [Path(f, tail) for tail in ("Google/Chrome/Application/chrome.exe", "Microsoft/Edge/Application/msedge.exe") for f in folders]
    places += [Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"), Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge")]
    for place in places:
        if place.exists():
            return str(place)
    raise ExportError("Google Chrome was not found. Install it, or open the CV page, print it and choose \"Save as PDF\".")


def draw(browser, address, out, *options):
    """Opens one page, waits until fonts and pictures are there and saves it. Keeps the old file if something goes wrong."""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        fresh = Path(folder, out.name)
        kind = "--print-to-pdf" if out.suffix == ".pdf" else "--screenshot"
        command = [browser, "--headless=new", f"--user-data-dir={Path(folder, 'profile')}", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars",
                   "--virtual-time-budget=9000", *options, f"{kind}={fresh}", address]
        try:
            subprocess.run(command, check=True, timeout=90, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except (subprocess.SubprocessError, OSError) as e:
            raise ExportError(f"The browser could not make {out.name}: {e}") from None
        if not fresh.exists() or fresh.stat().st_size < 2000:
            raise ExportError(f"The browser did not make {out.name}.")
        out.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(fresh, out)
    return out


def export(base, pdf, pictures, folder):
    """`base` is the address of the running preview, `pictures` the names of the sharing pictures, `folder` where they go."""
    browser = find_browser()
    jobs = [(f"{base}/paper/cv.html", pdf, "--no-pdf-header-footer")]
    jobs += [(f"{base}/paper/{name}.html", folder / f"{name}.png", "--window-size=1200,630") for name in pictures]
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        for out in pool.map(lambda job: draw(browser, *job), jobs):
            print(f"  made {out.name} ({out.stat().st_size // 1024} KB)")
