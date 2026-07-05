#!/usr/bin/env python3
"""Lightweight validation of the library compiler and its output.
Runnable directly (``python tests/test_build.py``) or via pytest.
"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def test_libraries_validate():
    r = subprocess.run([sys.executable, str(ROOT / "build_libraries.py"), "--check"],
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stderr


def test_bundle_shape():
    subprocess.run([sys.executable, str(ROOT / "build_libraries.py")], check=True)
    data = json.loads((ROOT / "app" / "data" / "libraries.json").read_text())
    assert data["counts"]["parts"] >= 100
    assert len(data["systems"]) >= 8
    assert {s["id"] for s in data["scales"]} >= {"N", "HO", "O"}
    # every part carries the fields the geometry engine needs
    for sys_ in data["systems"]:
        for p in sys_["parts"]:
            assert p["type"] in {"straight", "curve", "turnout", "wye", "crossing", "doublecrossover", "flex"}
            assert p["gauge_mm"] > 0
            if p["type"] in ("curve", "turnout", "wye"):
                assert p["radius_mm"] > 0 and p["angle_deg"] > 0
            if p["type"] == "doublecrossover":
                assert p["length_mm"] > 0 and p["spacing_mm"] > 0


if __name__ == "__main__":
    test_libraries_validate()
    test_bundle_shape()
    print("build tests passed ✔")
