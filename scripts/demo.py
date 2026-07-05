#!/usr/bin/env python3
"""Build a demo layout via the app's scripting API and screenshot it."""
import sys
from playwright.sync_api import sync_playwright

URL = "http://localhost:8123/index.html"
OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/mrr_demo.png"

BUILD = r"""
() => {
  const app = window.app;
  const lib = window.__lib;
  const find = (sysId, skuPart) => {
    const sys = lib.systems.find(s => s.id === sysId);
    return sys.parts.find(p => p.name.includes(skuPart) || p.sku === skuPart);
  };
  app.scene.units = 'in';
  app.scene.meta.title = 'Demo Oval';
  // A baseboard
  app.scene.pieces.push({ id:'tab1', kind:'table', x:-1500, y:-900, w:3000, h:1800, rot:0, name:'4x8 layout' });

  const curve = find('atlas-ho-code100', 'Curve 18').id;   // 30 deg
  const str = find('atlas-ho-code100', 'Straight 9').id;
  const str6 = find('atlas-ho-code100', 'Straight 6').id;

  // Lay an oval: straight run, 180 (6x30), straight run, 180.
  app.selectPart(str);
  app.placeMove({x:-600, y:-400}); app.placeDown({x:-600,y:-400});
  for (let i=0;i<2;i++) app.appendChain(str);
  for (let i=0;i<6;i++) app.appendChain(curve);
  for (let i=0;i<3;i++) app.appendChain(str);
  for (let i=0;i<6;i++) app.appendChain(curve);
  // a turnout + siding
  const tL = find('atlas-ho-code100', 'Custom-Line #6 Left').id;

  app.setTool('select');
  app.fitView();
  // report free-connector count (should be small if oval closes)
  return { pieces: app.scene.pieces.length, free: app.freeConns.length };
}
"""

with sync_playwright() as pw:
    b = pw.chromium.launch()
    page = b.new_page(viewport={"width": 1600, "height": 950})
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.goto(URL, wait_until="networkidle")
    page.wait_for_timeout(400)
    res = page.evaluate(BUILD)
    print("build result:", res)
    page.wait_for_timeout(400)
    page.screenshot(path=OUT)
    print("screenshot:", OUT)
    if errs:
        print("ERRORS:", errs); b.close(); sys.exit(1)
    b.close()
