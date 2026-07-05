#!/usr/bin/env python3
"""Build a full scenic layout, screenshot it, and export SVG + PNG to verify
magazine-quality output end to end."""
import sys, base64
from playwright.sync_api import sync_playwright

URL = "http://localhost:8123/index.html"
OUTDIR = sys.argv[1] if len(sys.argv) > 1 else "/tmp"

BUILD = r"""
() => {
  const app = window.app, lib = window.__lib;
  const find = (sysId, sub) => { const s = lib.systems.find(x=>x.id===sysId); return s.parts.find(p=>p.name.includes(sub)); };
  app.scene.units='in'; app.scene.meta.title='Pine Hollow & Western';
  const P = app.scene.pieces;
  // Baseboard
  P.push({id:'tab', kind:'table', x:-1700, y:-1050, w:3400, h:2100, rot:0, name:'8x4 ft'});
  // Grass covering the board
  P.push({id:'g1', kind:'area', material:'grass', points:[{x:-1680,y:-1030},{x:1680,y:-1030},{x:1680,y:1030},{x:-1680,y:1030}]});
  // River
  P.push({id:'w1', kind:'area', material:'water', points:[{x:-1680,y:250},{x:-700,y:150},{x:-100,y:420},{x:600,y:300},{x:1680,y:480},{x:1680,y:760},{x:600,y:640},{x:-120,y:720},{x:-760,y:470},{x:-1680,y:560}]});
  // Forest
  P.push({id:'f1', kind:'area', material:'forest', points:[{x:850,y:-1010},{x:1660,y:-1010},{x:1660,y:-260},{x:900,y:-360}]});
  // Road
  P.push({id:'r1', kind:'area', material:'road', points:[{x:-560,y:-1020},{x:-380,y:-1020},{x:-260,y:900},{x:-440,y:900}]});
  // Yard ballast
  P.push({id:'y1', kind:'area', material:'ballastyard', points:[{x:-1500,y:-820},{x:-300,y:-820},{x:-300,y:-560},{x:-1500,y:-560}]});

  // Track: an oval with a passing siding
  const curve = find('kato-ho-unitrack','Curve R550').id;
  const s246 = find('kato-ho-unitrack','Straight 246').id;
  app.selectPart(s246); app.placeMove({x:-900,y:-780}); app.placeDown({x:-900,y:-780});
  for(let i=0;i<4;i++) app.appendChain(s246);
  for(let i=0;i<4;i++) app.appendChain(curve);
  for(let i=0;i<5;i++) app.appendChain(s246);
  for(let i=0;i<4;i++) app.appendChain(curve);

  // Buildings
  P.push({id:'b1', kind:'structure', x:-1350, y:-760, w:520, h:200, rot:0, color:'#8a5a3c', name:'Freight House'});
  P.push({id:'b2', kind:'structure', x:-760, y:-760, w:260, h:200, rot:0, color:'#7a7f88', name:'Depot'});
  P.push({id:'b3', kind:'structure', x:980, y:-820, w:300, h:360, rot:12, color:'#9c3b34', name:'Mill'});

  // Labels
  P.push({id:'t1', kind:'text', x:-1500, y:-920, text:'Pine Hollow Yard', size:150, rot:0, color:'#20242b'});
  P.push({id:'t2', kind:'text', x:200, y:560, text:'Bear Creek', size:130, rot:0, color:'#274b63'});
  P.push({id:'t3', kind:'text', x:1050, y:-620, text:'Sawmill', size:120, rot:0, color:'#20242b'});

  app.setTool('select'); app.fitView();
  return { pieces:P.length, free:app.freeConns.length };
}
"""

with sync_playwright() as pw:
    b = pw.chromium.launch(); page = b.new_page(viewport={"width":1680,"height":980})
    errs=[]; page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
    page.goto(URL, wait_until="networkidle"); page.wait_for_timeout(400)
    print("build:", page.evaluate(BUILD))
    page.wait_for_timeout(500)
    page.screenshot(path=f"{OUTDIR}/mrr_scenic.png")
    # export SVG
    svg = page.evaluate("() => window.mrr.exportSVG(window.app.scene, {includeGrid:false, title:window.app.scene.meta.title})")
    open(f"{OUTDIR}/mrr_scenic.svg","w").write(svg)
    print("svg bytes:", len(svg))
    # export PNG (as data) — get blob size
    png_len = page.evaluate("""async () => { const blob = await window.mrr.exportPNG(window.app.scene,{pxPerMm:3}); return blob.size; }""")
    print("png blob bytes:", png_len)
    if errs: print("ERRORS:", errs); b.close(); sys.exit(1)
    print("OK")
    b.close()
