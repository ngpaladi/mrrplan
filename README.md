# 🚂 Model Railroad Planner

A free, fast, **browser-based track planner** for model railroaders — in the
spirit of [AnyRail](https://www.anyrail.com/) and
[XTrkCad](https://sourceforge.net/projects/xtrkcad-fork/), but 100 % static and
deployable to **GitHub Pages** with no server and no build tool required to run.

Design a layout with real sectional and flex track from **Kato, Atlas, Peco,
Walthers and Micro Engineering** across every popular scale (Z · N · TT · HO ·
OO · S · O · G) and rail code (40 · 55 · 70 · 80 · 83 · 100 · 148 · 250), draw
your benchwork and room, add scenery and buildings, and export a
**print-quality SVG or PNG**.

![screenshot](docs/screenshot.png)

---

## ✨ Features

- **Real track libraries** — ~190 parts: Kato Unitrack, Atlas Snap-Track /
  Custom-Line (code 55/80/83/100), Peco Streamline, Walthers/Shinohara, Micro
  Engineering flex, plus generic flex for every scale. Straights, curves,
  turnouts, **wye turnouts, double crossovers**, crossings, slips and flex.
  Defined in easy-to-edit [`libraries/*.toml`](libraries/) so more can be added
  in a pull request.
- **Drawn to scale** — ballast, ties and rail spacing are computed from real
  prototype dimensions ÷ the model scale ratio, so N track is correctly narrower
  than HO, and exports print true to scale.
- **Snapping** — track ends snap together automatically (position **and** angle),
  so laid track is always geometrically connected. Ends glow green when they mate.
- **Flex track** — draw smooth, freeform track with live length read-out; its
  ends snap to open sectional-track ends.
- **Grid snapping in any unit** — millimetres, centimetres, metres, inches,
  feet-and-inches, or **prototype "scale" feet / metres** for the selected scale.
  The grid shows **minor and major lines** (e.g. 1-inch minor, 1-foot major) and
  snapping lands on either. A **live segment length** appears at the cursor while
  you draw benchwork, rooms, scenery or roads.
- **Benchwork & rooms** — draw rectangular baseboards, or **click corners for
  arbitrary-polygon benchwork** (L-shape, U-shape, around-the-walls), plus a room
  outline to plan your space.
- **Scenery** — grass, **water with depth shading and sandy beaches**, dense
  **forests**, benchwork/plywood, sand, concrete, dirt or yard ballast, with
  **gradual, blended edges** (adjustable per shape); **roads in five styles**
  (paved, highway, city, gravel, dirt) with proper lane markings; and building
  footprints — for artful, magazine-style plans.
- **Bridges & grade crossings** — wherever track crosses water a bridge is drawn
  automatically across the whole crossing (**truss or girder**); wherever a road
  crosses track, a paved **level crossing** is drawn with the rails running
  through it.
- **Elevation, tunnels & terrain** — give track a **height**, drop **labelled
  elevation markers** at track points to plan grades, mark track as a **tunnel**
  (hidden dashed track with stone portals), and add **contour lines** to scenery.
- **Modules** — place standard **T-Trak, NTRAK and Free-mo** modules; their
  mainline ends snap to each other and to plain track.
- **Tunable scenery** — per-shape **tree density** for forests and **depth** for
  water, plus per-shape edge blend.
- **Easy layer selection** — click again at the same spot (or **Alt-click**) to
  cycle down through overlapping pieces and grab what's underneath.
- **Close gaps** — bridge nearby open track ends with an exact flex piece in one
  click, to close a loop or passing siding.
- **Built-in examples** — load a ready-made scenic oval, N-scale branch, or HO
  switching layout from the **Examples** menu and start from there.
- **Text labels**, a **measuring tool**, unlimited **undo/redo**, and
  **autosave** to your browser.
- **Save / open** projects as a portable `.mrrplan.json` file.
- **Export** to crisp **vector SVG** (true-to-scale, dimensions in mm) or
  **high-resolution PNG** (up to 6 px/mm for printing).
- **Zero dependencies at runtime** — vanilla ES-module JavaScript + Canvas.
  No npm, no framework, works offline.

---

## 🚀 Use it

Open the deployed site (GitHub Pages) — or run it locally:

```bash
# 1. Build the track-library bundle from the TOML sources (needs Python 3.11+)
python3 build_libraries.py

# 2. Serve the app folder (any static server works)
python3 -m http.server 8000 --directory app
# then open http://localhost:8000
```

That's it — no Node, no bundler.

### Keyboard & mouse

| Action | How |
| --- | --- |
| Select / move | **V**, then click or drag |
| Lay track | **B**, pick a part, click on the canvas |
| Flex track | **F**, click points, double-click to finish |
| Baseboard / room / scenery / road / building | **T** / **R** / **S** / **O** / **G**, then drag or click |
| Text label | **X** |
| Measure | **D**, click two points |
| Rotate held/selected track | **R** or **[** / **]** (Shift reverses) |
| Mirror | **M** |
| Pan | drag with middle mouse, or hold **Space** and drag |
| Zoom | scroll wheel, or the on-screen ± buttons |
| Fit to view | **0** |
| Undo / redo | **Ctrl-Z** / **Ctrl-Y** |
| Duplicate / select-all / save | **Ctrl-D** / **Ctrl-A** / **Ctrl-S** |
| Delete | **Del** |

---

## 🛤️ Adding track to the library (contributions welcome!)

Each brand/system/scale lives in one TOML file under
[`libraries/`](libraries/). Adding parts is just editing text — see
[CONTRIBUTING.md](CONTRIBUTING.md) for the full schema. In short:

```toml
[system]
id = "my-brand-n-code55"
brand = "My Brand"
system = "Fine Track"
scale = "N"          # must exist in libraries/_scales.toml
gauge_mm = 9.0
code = 55
roadbed = false

[[parts]]
sku = "MB-100"
name = "Straight 100mm"
type = "straight"        # straight | curve | turnout | crossing | flex
length_mm = 100.0

[[parts]]
sku = "MB-220"
name = "Curve R300-30"
type = "curve"
radius_mm = 300.0
angle_deg = 30.0

[[parts]]
sku = "MB-6L"
name = "Turnout #6 Left"
type = "turnout"
hand = "left"            # left | right
length_mm = 168.0        # straight-route length
radius_mm = 1067.0       # diverging-route radius
angle_deg = 9.5          # diverging-route angle
```

Then run `python3 build_libraries.py` and reload. CI validates every part on
each pull request.

---

## 🏗️ How it works

```
libraries/*.toml  ──build_libraries.py──▶  app/data/libraries.json
                                                    │
                        app/js/*.js (ES modules) ───┘  loads at runtime
```

- **Coordinates are real millimetres** of the model. A part definition is turned
  into local geometry (connectors + line/arc segments) in `library.js`; instances
  are placed with a position + rotation and rendered on a Canvas in `render.js`.
- **Snapping** (`snap.js`) aligns a free connector of the moving piece to the
  nearest free connector in the scene, matching both position and heading.
- **Export** (`export.js`) re-emits the scene as vector SVG, or re-renders it
  through the same Canvas pipeline at high DPI for PNG — so exports match what
  you see.

| File | Role |
| --- | --- |
| `app/js/geometry.js` | vectors, angles, transforms, arc/spline sampling |
| `app/js/library.js` | load libraries, compute part geometry |
| `app/js/model.js` | scene graph, world geometry, connections, scenery |
| `app/js/snap.js` | grid + connector snapping |
| `app/js/render.js` | Canvas renderer (ballast, ties, rails, scenery) |
| `app/js/export.js` | SVG + PNG export |
| `app/js/examples.js` | built-in starter layouts |
| `app/js/main.js` | tools, events, undo/redo, controller |
| `app/js/ui.js` | library palette + context inspector |

---

## ✅ Tests

Usability tests drive the real UI in headless Chromium (Playwright):

```bash
pip install -r requirements-dev.txt
python -m playwright install chromium
python tests/e2e.py       # 15 end-to-end usability checks
python tests/test_build.py # library compiler + bundle validation
```

GitHub Actions runs both on every push/PR and deploys to Pages on `main`
(see [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)).

### Enabling GitHub Pages

In your repository: **Settings → Pages → Build and deployment → Source:
GitHub Actions**. Push to `main` and the workflow builds the library bundle,
runs the tests, and publishes `app/` to Pages.

---

## 📄 License

MIT — see [LICENSE](LICENSE). Manufacturer names and part numbers are used for
identification only and belong to their respective owners; always verify
dimensions before buying.
