# Contributing

Thanks for helping grow the Model Railroad Planner! The most valuable
contributions are **more track libraries** — and they only require editing text.

## Adding or fixing track

1. Find (or create) the file for the brand/system/scale under `libraries/`.
   One `[system]` per file; the filename should be descriptive, e.g.
   `peco-n-code55-streamline.toml`. Files beginning with `_` (like
   `_scales.toml`) hold metadata, not track.
2. Add `[[parts]]` blocks. Run `python3 build_libraries.py` — it validates every
   part and rebuilds `app/data/libraries.json`.
3. Reload the app and check your parts snap together correctly.
4. Open a pull request. CI validates the libraries automatically.

### `[system]` fields

| Field | Required | Notes |
| --- | --- | --- |
| `id` | ✅ | globally unique slug |
| `brand`, `system` | ✅ | shown in the palette |
| `scale` | ✅ | must exist in `_scales.toml` (Z, N, TT, HO, OO, S, O, G) |
| `gauge_mm` | ✅ | track gauge in mm (drives rail spacing) |
| `code` | – | rail height in thousandths of an inch (40, 55, 83, 100…) |
| `roadbed` | – | `true` for integrated-roadbed track (Kato/Bachmann EZ) |
| `ballast`, `rail`, `tie` | – | hex colours for rendering |
| `url` | – | manufacturer link |

### `[[parts]]` fields by `type`

All parts need `sku`, `name` and `type`. A part may override `scale`,
`gauge_mm` or `code` (e.g. a multi-code flex file).

| `type` | Required geometry fields |
| --- | --- |
| `straight` | `length_mm` |
| `flex` | `length_mm` (stock length; drawn freeform) |
| `curve` | `radius_mm`, `angle_deg` |
| `turnout` | `hand` (`left`/`right`), `length_mm` (straight route), `radius_mm` + `angle_deg` (diverging route) |
| `wye` | `radius_mm`, `angle_deg` (both legs diverge symmetrically) |
| `crossing` | `length_mm`, `cross_angle_deg` (also used for slips) |
| `doublecrossover` | `length_mm`, `spacing_mm` (centre-to-centre track spacing) |

**Geometry conventions**

- All lengths in **millimetres**, all angles in **degrees**.
- A `straight`/`curve` starts at one connector at the origin travelling +x.
- Turnout geometry approximates the diverging route as a single curve of the
  given `radius_mm`/`angle_deg`; use the manufacturer's substitution radius and
  frog angle for a close visual/functional match.
- Curves are symmetric — the app mirrors them, so no `hand` is needed.

### Accuracy

Use the manufacturer's published nominal dimensions where possible. If you're
estimating (e.g. a turnout's effective radius), that's fine — note it in the PR.
The goal is layouts that connect correctly and print accurately.

## Code contributions

The app is dependency-free vanilla ES modules in `app/js/`. Keep it that way —
no build step should be required to run the site. Please run the tests before
opening a PR:

```bash
python tests/test_build.py
python tests/e2e.py
```
