#!/usr/bin/env python3
"""Render a tidy demo layout for the README screenshot (docs/screenshot.png)."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

URL = "http://localhost:8123/index.html"
OUT = sys.argv[1] if len(sys.argv) > 1 else "docs/screenshot.png"
Path(OUT).parent.mkdir(parents=True, exist_ok=True)

BUILD = r"""
() => {
  const app = window.app;
  app.loadExample('pine-hollow');
  app.setTool('select'); app.fitView();
  return {pieces:app.scene.pieces.length, free:app.freeConns.length};
}
"""

with sync_playwright() as pw:
    b = pw.chromium.launch(); page = b.new_page(viewport={"width":1600, "height":940}, device_scale_factor=2)
    page.on("dialog", lambda d: d.accept())
    page.goto(URL, wait_until="networkidle"); page.wait_for_timeout(400)
    print("build:", page.evaluate(BUILD)); page.wait_for_timeout(500)
    page.screenshot(path=OUT)
    print("saved", OUT); b.close()
