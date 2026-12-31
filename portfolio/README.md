# Mushtaq Ahmad: portfolio website

A static website. All texts live in the `content` folder, and `build.py` turns them into finished pages in `dist`.
You need Python 3.12 or newer. Nothing has to be installed.

## See it on this computer

```powershell
python build.py --serve
```

Then open http://localhost:4173. After a change, run `python build.py` in a second window and reload the page.

## Change a text

| What | File |
|---|---|
| Home page | `content/home.toml` |
| A project: card, page, demo text and CV lines | `content/projects/<name>.toml` |
| Skills | `content/skills.toml` |
| About page | `content/about.toml` |
| Jobs, education, courses, languages | `content/cv.toml` |
| Contact page and its questions | `content/contact.toml` |
| Photos | `content/photos.toml` |
| Name, email, links, web address, texts for search engines | `content/site.toml` |

If you leave something out or misspell a word, the build stops and tells you which file to fix and how.

## Add a project

1. Copy `content/projects/_new-project.toml` and name the copy after the project, for example `wind-farm-forecast.toml`.
2. Fill it in. Every line is explained in the file.
3. Run `python build.py`.

The card, the page, the footer link, the "next project" link and the CV entry appear by themselves, in the same design.
On the card, `kind` is the small label on the photo, and `short` is the short name of a fact (up to 12 letters).
The rows adjust to any number of projects. For a small card without its own page, add `big = false` and leave out the parts.
To take a project off the site for a while, add `hidden = true`.

## Add a skill, a job, a course or a question

Copy a block such as `[[skill]]`, `[[job]]`, `[[course]]` or `[[question]]` in its file, change the texts and run `python build.py`.
A skill names the projects that prove it, and the links are made for you.

## Add a photo

Put your picture in `src/img/photos/` and add it to `content/photos.toml`:

```toml
[wind]
file = "wind.jpg"
alt = "Three wind turbines on a hill"
```

Then use the name `wind` in a project or on a page. Unsplash photos work with their `id`, as explained in that file.
After adding one, save it in the site, so your pages load nothing from other servers:

```powershell
python build.py --save
```

Only photos that a page uses go online. The others stay in the list for later.
The four small photo cards on the home page are the `[[card]]` parts in `content/home.toml`.

Saved photos and fonts are in `src/img/photos` and `src/fonts`. The build tells you if a photo still loads from Unsplash. Leave `OFL.txt` beside the fonts: their licence asks for it.

## After a change to the CV or a project

```powershell
python build.py --export
```

This makes the CV file and the pictures that show up when somebody shares a link. It needs Google Chrome or Edge.
The build reminds you when these files are out of date.

## Go live

1. In `content/site.toml`, fill in `url` and set `published = true`. Until then, search engines are asked to stay away.
2. Run `python build.py --export`.
3. Upload everything inside `dist` to a host for static websites.
4. Open the site on your phone, share one link with yourself, and hand in `sitemap.xml` in Google Search Console.

**Keep private things out.** Everything in `content` and `src` can be read by anyone once the site is online.
Never write client or plant names, real plant data, server addresses or passwords in these files.

## How it is built

| Folder | What is in it |
|---|---|
| `content` | all texts, one entry per project, skill, job or photo |
| `src/templates` | the pages and their building blocks |
| `src/css`, `src/js` | styles and scripts. `src/js/demos` holds the live demos, `src/js/models` the calculations behind them |
| `src/static` | files that go online as they are: CV, icons, sharing pictures |
| `sitetools` | the checks for `content`, the template language, and the tools for the CV, sharing pictures, photos and fonts |
| `tests` | tests for all of it |

A new demo is one file in `src/js/demos/` that exports a function. It receives the empty box and fills it.

## The look

`src/css/site.css` starts with the few values that everything else uses:

- text sizes `--t0` (the home headline) to `--t4`, and one size between for the titles of projects and skills
- distances in steps of 8 px, with 4 px as the half step
- one distance to the outer sides for everything, `--edge-gap`: 64 px, 32 on a tablet, 16 on a phone. On a large screen the page stays 1400 px wide
- one surface per card: no box around the cards and none inside them. On picture cards the photo is the card, and the text stands on a layer of liquid glass
- six colours per mode, at the top of `src/css/site.css`: two backgrounds, two for text, the accent emerald and silver. All others are mixed from them
- soft lights behind every page and every tray, `--lamp-1` to `--lamp-3`
- one panel of ocean green silk (`src/img/silk.webp`) at the top of every page, with round lower corners (`--panel`): the class `night` gives it the night colours
- the projects are large and small cards in turn; the skills are an open list without boxes
- soft press: a button stands on soft shadows, sinks fast when pressed and springs back slowly. The part "buttons" in `src/css/site.css` says how
- below that one colour scheme per mode: bright by day, dark by night. No section switches in between
- ocean green for links, icons, tiles and charts (`tone = "mint"`). The greys carry a little of it. Red only for heat, an alarm or a loss.
- liquid metal: emerald for the main button, silver for the second, gunmetal for the tabs and the closing card. The bars mirror the silk, and the reflections slide with the mouse or the page. The part "liquid metal" in `src/css/site.css` says how
- two font families, four weights: 400 for text, 500 for labels, 600 for titles, 700 for the headline
- short, calm movement: `--quick`, 0.18 s, for a colour, `--calm`, 0.3 s, for something that moves, 0.5 s for something that appears. Nothing zooms or loops
- a card under the mouse rises 4 px, its shadow opens and a fine line is drawn under its title. Nothing inside it moves
- liquid glass: the menu bar, the bar of facts and the labels on the photos bend what lies behind them at their edges. `PANES` in `src/js/glass.js` says how much. It is light glass by day and dark glass by night. Browsers that can't bend show frosted glass

The portrait is the original photo mirrored and made longer at the bottom, so it can fade out. Its large version is `photos/portrait-A-body-left-hair-right.png`, one folder above this one.

The pages were gone through with the rules of unslop by Damir Sokolovsky (https://github.com/heydamir/unslop, CC BY 4.0).

## Tests

Run the tests with:

```powershell
python -m unittest discover tests
```

```powershell
node --test
```
