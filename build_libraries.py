#!/usr/bin/env python3
"""Compile the human-editable track libraries in ``libraries/*.toml`` into a
single ``app/data/libraries.json`` bundle consumed by the web app.

Why a build step?  TOML is pleasant to edit and review in pull requests, but a
browser can't parse a folder of TOML files quickly.  This script validates every
part, assigns stable ids, and emits one small JSON file the app loads instantly.

Usage:
    python3 build_libraries.py            # build
    python3 build_libraries.py --check    # validate only, non-zero exit on error
"""
from __future__ import annotations

import argparse
import json
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LIB_DIR = ROOT / "libraries"
OUT = ROOT / "app" / "data" / "libraries.json"

VALID_TYPES = {"straight", "curve", "turnout", "wye", "crossing", "doublecrossover", "flex"}

# Fields required per part type.  Presence + numeric-ness are validated.
REQUIRED = {
    "straight": ["length_mm"],
    "flex": ["length_mm"],
    "curve": ["radius_mm", "angle_deg"],
    "turnout": ["length_mm", "radius_mm", "angle_deg", "hand"],
    "wye": ["radius_mm", "angle_deg"],
    "crossing": ["length_mm", "cross_angle_deg"],
    "doublecrossover": ["length_mm", "spacing_mm"],
}


class BuildError(Exception):
    pass


def _num(value, where):
    if not isinstance(value, (int, float)):
        raise BuildError(f"{where}: expected a number, got {value!r}")
    return float(value)


def load_scales() -> list[dict]:
    path = LIB_DIR / "_scales.toml"
    if not path.exists():
        raise BuildError("libraries/_scales.toml is missing")
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    scales = data.get("scales", [])
    if not scales:
        raise BuildError("_scales.toml defines no [[scales]]")
    for s in scales:
        for key in ("id", "name", "ratio", "gauge_mm"):
            if key not in s:
                raise BuildError(f"scale {s!r} missing '{key}'")
        _num(s["ratio"], f"scale {s['id']}.ratio")
        _num(s["gauge_mm"], f"scale {s['id']}.gauge_mm")
    return scales


def load_modules(known_scales) -> list[dict]:
    path = LIB_DIR / "_modules.toml"
    if not path.exists():
        return []
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    modules = data.get("modules", [])
    out = []
    for m in modules:
        for key in ("id", "name", "width_mm", "depth_mm", "endpoints", "tracks"):
            if key not in m:
                raise BuildError(f"module {m.get('id', '?')} missing '{key}'")
        if m.get("scale") and m["scale"] not in known_scales:
            raise BuildError(f"module {m['id']}: unknown scale {m['scale']!r}")
        for e in m["endpoints"]:
            for key in ("x", "y", "a"):
                _num(e[key], f"module {m['id']} endpoint.{key}")
        n = len(m["endpoints"])
        for t in m["tracks"]:
            if not (0 <= t["a"] < n and 0 <= t["b"] < n):
                raise BuildError(f"module {m['id']}: track index out of range")
        out.append(m)
    return out


def validate_part(part: dict, sys_id: str, index: int) -> dict:
    where = f"{sys_id} part #{index} ({part.get('sku', '?')})"
    ptype = part.get("type")
    if ptype not in VALID_TYPES:
        raise BuildError(f"{where}: invalid type {ptype!r} (allowed: {sorted(VALID_TYPES)})")
    if "sku" not in part or not str(part["sku"]).strip():
        raise BuildError(f"{where}: missing 'sku'")
    if "name" not in part or not str(part["name"]).strip():
        raise BuildError(f"{where}: missing 'name'")
    for field in REQUIRED[ptype]:
        if field not in part:
            raise BuildError(f"{where}: {ptype} requires '{field}'")
    for field in ("length_mm", "radius_mm", "angle_deg", "cross_angle_deg", "gauge_mm", "spacing_mm"):
        if field in part:
            _num(part[field], f"{where}.{field}")
    if ptype == "turnout" and part.get("hand") not in ("left", "right"):
        raise BuildError(f"{where}: turnout 'hand' must be 'left' or 'right'")
    return part


def build() -> dict:
    scales = load_scales()
    known_scales = {s["id"] for s in scales}
    systems = []
    seen_ids: set[str] = set()
    total_parts = 0

    for path in sorted(LIB_DIR.glob("*.toml")):
        if path.name.startswith("_"):
            continue
        data = tomllib.loads(path.read_text(encoding="utf-8"))
        meta = data.get("system")
        if not meta:
            raise BuildError(f"{path.name}: missing [system] table")
        sys_id = meta.get("id")
        if not sys_id:
            raise BuildError(f"{path.name}: [system] missing 'id'")
        if sys_id in seen_ids:
            raise BuildError(f"duplicate system id '{sys_id}' in {path.name}")
        seen_ids.add(sys_id)

        default_scale = meta.get("scale", "HO")
        default_gauge = float(meta.get("gauge_mm", 16.5))
        default_code = meta.get("code")

        parts = []
        for i, raw in enumerate(data.get("parts", [])):
            p = validate_part(dict(raw), sys_id, i)
            scale = p.get("scale", default_scale)
            if scale not in known_scales:
                raise BuildError(
                    f"{sys_id} part {p['sku']}: unknown scale {scale!r} "
                    f"(add it to _scales.toml)"
                )
            part = {
                "id": f"{sys_id}:{p['sku']}",
                "sku": str(p["sku"]),
                "name": p["name"],
                "type": p["type"],
                "scale": scale,
                "gauge_mm": float(p.get("gauge_mm", default_gauge)),
                "code": p.get("code", default_code),
            }
            for field in ("length_mm", "radius_mm", "angle_deg", "cross_angle_deg", "spacing_mm", "hand"):
                if field in p:
                    part[field] = p[field]
            if "tags" in p:
                part["tags"] = list(p["tags"])
            parts.append(part)

        total_parts += len(parts)
        systems.append(
            {
                "id": sys_id,
                "brand": meta.get("brand", "Unknown"),
                "system": meta.get("system", ""),
                "scale": default_scale,
                "gauge_mm": default_gauge,
                "code": default_code,
                "roadbed": bool(meta.get("roadbed", False)),
                "ballast": meta.get("ballast", "#6b665c"),
                "rail": meta.get("rail", "#43423d"),
                "tie": meta.get("tie", "#544f47"),
                "url": meta.get("url", ""),
                "parts": parts,
            }
        )

    modules = load_modules(known_scales)
    bundle = {
        "version": 1,
        "generator": "build_libraries.py",
        "scales": scales,
        "systems": systems,
        "modules": modules,
        "counts": {"systems": len(systems), "parts": total_parts, "modules": len(modules)},
    }
    return bundle


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="validate only; do not write")
    args = ap.parse_args()
    try:
        bundle = build()
    except BuildError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    c = bundle["counts"]
    print(f"Validated {c['systems']} systems, {c['parts']} parts.")
    if args.check:
        return 0

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(bundle, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
