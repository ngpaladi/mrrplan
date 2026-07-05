#!/usr/bin/env python3
"""Quick smoke test: load the app, capture console errors, screenshot."""
import sys
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8123/index.html"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/mrr_smoke.png"

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page(viewport={"width": 1600, "height": 950})
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append("PAGEERROR: " + str(e)))
    page.goto(URL, wait_until="networkidle")
    page.wait_for_timeout(600)
    # Basic presence checks
    n_systems = page.eval_on_selector_all(".system", "els => els.length")
    n_parts = page.eval_on_selector_all(".part", "els => els.length")
    print(f"systems rendered: {n_systems}, parts rendered: {n_parts}")
    print(f"lib loaded parts: {page.evaluate('window.__lib ? window.__lib.counts.parts : null')}")
    page.screenshot(path=OUT)
    print("screenshot:", OUT)
    if errors:
        print("CONSOLE ERRORS:")
        for e in errors:
            print("  -", e)
        browser.close()
        sys.exit(1)
    print("OK: no console errors")
    browser.close()
