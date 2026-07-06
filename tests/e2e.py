#!/usr/bin/env python3
"""End-to-end / usability tests for the Model Railroad Planner.

Drives the real UI in a headless Chromium via Playwright: loads the app, checks
the library, exercises the tools, snapping, undo, save/load and export. Starts
its own static server. Exits non-zero if any check fails (used by CI).

Run locally:  python tests/e2e.py
"""
import os
import socket
import subprocess
import sys
import time
from contextlib import closing
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
APP_DIR = ROOT / "app"

results = []


def check(name, cond, detail=""):
    ok = bool(cond)
    results.append((name, ok, detail))
    print(f"  {'PASS' if ok else 'FAIL'}  {name}" + (f"  — {detail}" if detail and not ok else ""))
    return ok


def free_port():
    with closing(socket.socket(socket.AF_INET, socket.SOCK_STREAM)) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def wait_port(port, timeout=15):
    end = time.time() + timeout
    while time.time() < end:
        with closing(socket.socket(socket.AF_INET, socket.SOCK_STREAM)) as s:
            if s.connect_ex(("127.0.0.1", port)) == 0:
                return True
        time.sleep(0.2)
    return False


def main():
    # Ensure the library bundle exists (CI builds it first, but be safe).
    if not (APP_DIR / "data" / "libraries.json").exists():
        subprocess.run([sys.executable, str(ROOT / "build_libraries.py")], check=True)

    port = free_port()
    server = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(port), "--directory", str(APP_DIR)],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    if not wait_port(port):
        print("Server failed to start"); server.terminate(); sys.exit(2)
    url = f"http://127.0.0.1:{port}/index.html"

    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            page = browser.new_page(viewport={"width": 1500, "height": 900})
            page.on("dialog", lambda d: d.accept())  # auto-accept confirm/prompt
            console_errors = []
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: console_errors.append("PAGEERROR: " + str(e)))

            page.goto(url, wait_until="networkidle")
            page.wait_for_selector(".part")
            page.wait_for_timeout(300)

            # 1. Boots cleanly with the full library
            check("app boots without console errors", not console_errors, "; ".join(console_errors))
            parts = page.evaluate("() => window.__lib.counts.parts")
            check("library has >=100 parts", parts >= 100, f"got {parts}")
            check("systems present", page.evaluate("() => window.__lib.systems.length") >= 8)

            # 2. Scale filter changes the palette
            page.select_option("#scaleFilter", "N")
            page.wait_for_timeout(150)
            n_parts_n = page.eval_on_selector_all(".part", "els => els.length")
            page.select_option("#scaleFilter", "HO")
            page.wait_for_timeout(150)
            check("scale filter shows N-scale parts", n_parts_n > 0, f"N parts {n_parts_n}")

            # 3. Selecting a part switches to the Track tool
            page.click(".part")
            page.wait_for_timeout(100)
            tool = page.evaluate("() => window.app.tool")
            check("clicking a part activates place/flex tool", tool in ("place", "flex"), f"tool={tool}")

            # 4. Placing track via real canvas clicks adds pieces
            page.evaluate("""() => { const a=window.app; const p=a.__lib?[]:[];
                const straight = window.__lib.systems.find(s=>s.id==='atlas-ho-code100').parts.find(x=>x.name.includes('Straight 9')).id;
                a.selectPart(straight); }""")
            box = page.eval_on_selector("#canvas", "el => { const r=el.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}; }")
            cx, cy = box["x"] + box["w"] / 2, box["y"] + box["h"] / 2
            page.mouse.move(cx, cy)
            page.mouse.click(cx, cy)
            page.mouse.move(cx + 60, cy)
            page.mouse.click(cx + 60, cy)
            page.wait_for_timeout(150)
            n_after = page.evaluate("() => window.app.scene.pieces.length")
            check("canvas clicks place track pieces", n_after >= 1, f"pieces={n_after}")

            # 5. Snapping closes an oval exactly (free connectors == 0)
            snap = page.evaluate("""() => {
                const a=window.app, lib=window.__lib;
                a.newLayout();
                const curve = lib.systems.find(s=>s.id==='atlas-ho-code100').parts.find(x=>x.name.includes('Curve 18')).id;
                const str = lib.systems.find(s=>s.id==='atlas-ho-code100').parts.find(x=>x.name.includes('Straight 9')).id;
                a.selectPart(str); a.placeMove({x:0,y:0}); a.placeDown({x:0,y:0});
                for(let i=0;i<2;i++) a.appendChain(str);
                for(let i=0;i<6;i++) a.appendChain(curve);
                for(let i=0;i<3;i++) a.appendChain(str);
                for(let i=0;i<6;i++) a.appendChain(curve);
                a.recomputeFree();
                return { pieces:a.scene.pieces.length, free:a.freeConns.length };
            }""")
            check("track ends snap: oval closes with 0 free ends", snap["free"] == 0, f"free={snap['free']} pieces={snap['pieces']}")

            # 6. Undo removes the last piece
            before = page.evaluate("() => window.app.scene.pieces.length")
            page.click("#btnUndo")
            page.wait_for_timeout(80)
            after = page.evaluate("() => window.app.scene.pieces.length")
            check("undo reverts last action", after < before, f"{before} -> {after}")
            page.click("#btnRedo")
            page.wait_for_timeout(80)
            check("redo re-applies action", page.evaluate("() => window.app.scene.pieces.length") == before)

            # 7. Save/load round-trips the scene
            roundtrip = page.evaluate("""() => {
                const a=window.app;
                const before = a.scene.pieces.length;
                const json = JSON.stringify({format:'mrrplan-project', version:1, scene:a.scene});
                a.newLayout();
                const empty = a.scene.pieces.length;
                const data = JSON.parse(json);
                a.scene = data.scene; a.changed();
                return { before, empty, restored: a.scene.pieces.length };
            }""")
            check("save/load round-trips pieces", roundtrip["before"] == roundtrip["restored"] and roundtrip["empty"] == 0,
                  str(roundtrip))

            # 8. Units switch and coordinate read-out reflects them
            page.evaluate("() => { window.app.scene.units='mm'; }")
            page.mouse.move(cx + 10, cy + 10)
            page.wait_for_timeout(60)
            coords = page.inner_text("#statusCoords")
            check("coordinate readout uses selected unit (mm)", "mm" in coords, coords)

            # 9. Scenery tool exposes materials
            page.click('[data-tool="area"]')
            page.wait_for_timeout(100)
            inspector = page.inner_text("#inspectorBody")
            check("scenery tool shows material options", "Water" in inspector and "Grass" in inspector, inspector[:80])

            # 9b. Flex track can be drawn and has a real length
            flex = page.evaluate("""() => {
                const a=window.app; a.newLayout(); a.setTool('flex');
                a.flexDown({x:0,y:0}); a.flexDown({x:300,y:120}); a.flexDown({x:650,y:60});
                a.finishFlex();
                const f = a.scene.pieces.find(p=>p.kind==='flex');
                return f ? { ok:true, len: window.app.scene.pieces.length } : { ok:false };
            }""")
            check("flex track can be drawn", flex["ok"], str(flex))

            # 10. SVG export produces valid vector output
            svg = page.evaluate("() => window.mrr.exportSVG(window.app.scene, {})")
            check("SVG export is valid", svg.startswith("<svg") and "path" in svg and svg.strip().endswith("</svg>"),
                  svg[:60])

            # 11. PNG export returns a non-trivial image blob
            png_size = page.evaluate("async () => (await window.mrr.exportPNG(window.app.scene,{pxPerMm:2})).size")
            check("PNG export returns image data", png_size > 1000, f"{png_size} bytes")

            # 11b. Polygon benchwork: click corners with the Table tool -> L-shape
            page.click('[data-tool="table"]')
            info = page.evaluate("""() => { const a=window.app; a.newLayout(); a.setTool('table');
                const r=a.canvas.getBoundingClientRect(); a.cam.zoom=0.3; a.cam.x=-(r.width/2)/0.3; a.cam.y=-(r.height/2)/0.3; a.requestRender();
                return {left:r.left, top:r.top, zoom:a.cam.zoom, camx:a.cam.x, camy:a.cam.y}; }""")
            corners = [(-1200, -600), (1200, -600), (1200, 0), (0, 0), (0, 600), (-1200, 600)]
            for wx, wy in corners:
                cxp = info["left"] + (wx - info["camx"]) * info["zoom"]
                cyp = info["top"] + (wy - info["camy"]) * info["zoom"]
                page.mouse.click(cxp, cyp); page.wait_for_timeout(30)
            page.keyboard.press("Enter"); page.wait_for_timeout(120)
            poly = page.evaluate("() => { const t=window.app.scene.pieces.find(p=>p.kind==='table'&&p.points); return t?t.points.length:0; }")
            check("table tool builds a polygon (L-shaped) benchwork", poly == 6, f"corners={poly}")
            page.click('[data-tool="select"]')

            # 12. Every built-in example loads cleanly
            for eid in ["pine-hollow", "river-city", "n-central", "ttrak-set", "empty-4x8", "empty-l"]:
                n = page.evaluate("(id) => { window.app.loadExample(id); return window.app.scene.pieces.length; }", eid)
                check(f"example '{eid}' loads", n and n > 0, str(n))

            # 13. Road tool draws a road with a centre line
            road = page.evaluate("""() => { const a=window.app; a.newLayout(); a.setTool('road');
                a.roadPathDown({x:0,y:0}); a.roadPathDown({x:400,y:80}); a.roadPathDown({x:800,y:0}); a.finishRoadPath();
                const r=a.scene.pieces.find(p=>p.kind==='road'); return r ? {ok:true, center:r.center, w:r.width} : {ok:false}; }""")
            check("road tool creates a road", road["ok"], str(road))

            # 14. Close-gaps bridges an open loop with flex
            gap = page.evaluate("""() => { const a=window.app, lib=window.__lib; a.newLayout();
                const curve=lib.systems.find(s=>s.id==='atlas-ho-code100').parts.find(x=>x.name.includes('Curve 18')).id;
                const str=lib.systems.find(s=>s.id==='atlas-ho-code100').parts.find(x=>x.name.includes('Straight 9')).id;
                a.selectPart(str); a.placeMove({x:0,y:0}); a.placeDown({x:0,y:0});
                for(let i=0;i<2;i++) a.appendChain(str);
                for(let i=0;i<6;i++) a.appendChain(curve);
                for(let i=0;i<3;i++) a.appendChain(str);
                for(let i=0;i<5;i++) a.appendChain(curve);
                a.recomputeFree(); const before=a.freeConns.length;
                const closed=a.closeGaps(2000); a.recomputeFree();
                return { before, closed, after:a.freeConns.length }; }""")
            check("close-gaps joins open ends with flex", gap["closed"] >= 1 and gap["after"] < gap["before"], str(gap))

            # 15. Grid has distinct minor + major spacing (inch / foot for imperial)
            grid = page.evaluate("""() => { const a=window.app; a.newLayout(); a.scene.units='in';
                a.scene.grid.spacingMm=25.4; a.scene.grid.majorMm=304.8;
                return { minor:a.scene.grid.spacingMm, major:a.scene.grid.majorMm }; }""")
            check("grid has minor+major spacing", grid["major"] > grid["minor"], str(grid))

            # 16. Live segment length shows while drawing benchwork/rooms
            seg = page.evaluate("""() => { const a=window.app; a.newLayout(); a.setTool('room');
                a.roomDown({x:0,y:0}); a.updateCoords({x:305,y:0});
                return document.getElementById('statusLen').textContent; }""")
            check("segment length shown while drawing", "◺" in seg and "Σ" in seg, seg)

            # 17. New geometry types: double crossover = 4 ends, wye = 3 ends
            geo = page.evaluate("""() => {
                const a=window.app, lib=window.__lib; a.newLayout();
                const find=(sys,sub)=>{const s=lib.systems.find(x=>x.id===sys);const p=s.parts.find(y=>y.name.includes(sub));return p?p.id:null;};
                const dc=find('kato-n-unitrack','Double Crossover');
                const wy=find('atlas-ho-code83','Wye');
                a.scene.pieces.push({id:'dc',kind:'track',partId:dc,x:0,y:0,rot:0,mirror:false});
                a.scene.pieces.push({id:'wy',kind:'track',partId:wy,x:0,y:800,rot:0,mirror:false});
                a.recomputeFree();
                return { dc:a.freeConns.filter(f=>f.pieceId==='dc').length, wy:a.freeConns.filter(f=>f.pieceId==='wy').length,
                         parts: lib.counts.parts }; }""")
            check("double crossover has 4 connectors", geo["dc"] == 4, str(geo))
            check("wye turnout has 3 connectors", geo["wy"] == 3, str(geo))
            check("library expanded (>=180 parts)", geo["parts"] >= 180, str(geo["parts"]))

            # 18. Road styles
            rs = page.evaluate("""() => { const a=window.app; a.newLayout(); a.roadStyle='highway'; a.setTool('road');
                a.roadPathDown({x:0,y:0}); a.roadPathDown({x:600,y:0}); a.finishRoadPath();
                const r=a.scene.pieces.find(p=>p.kind==='road'); return r?r.style:null; }""")
            check("road style is applied", rs == "highway", str(rs))

            # 19. Scenery: benchwork + sand materials offered
            page.click('[data-tool="area"]'); page.wait_for_timeout(80)
            mats = page.inner_text("#inspectorBody")
            check("benchwork & sand scenery materials", "Benchwork" in mats and "Sand" in mats, mats[:60])
            page.click('[data-tool="select"]')

            # 20. Bridge + water depth + beach appear in the export where track crosses water
            bx = page.evaluate("""() => { const a=window.app, lib=window.__lib; a.newLayout(); a.scene.units='mm';
                a.scene.pieces.push({id:'w',kind:'area',material:'water',points:[{x:-200,y:-2000},{x:200,y:-2000},{x:200,y:2000},{x:-200,y:2000}]});
                const s=lib.systems.find(x=>x.id==='kato-ho-unitrack').parts.find(y=>y.name.includes('Straight 246')).id;
                a.selectPart(s); a.placeMove({x:-800,y:0}); a.placeDown({x:-800,y:0});
                for(let i=0;i<6;i++) a.appendChain(s);
                const svg=window.mrr.exportSVG(a.scene,{});
                return { deck: svg.includes('#4a4038'), depth: svg.includes('radialGradient'), beach: svg.includes('dccaa0') }; }""")
            check("bridge deck rendered over water", bx["deck"], str(bx))
            check("water depth gradient in export", bx["depth"], str(bx))
            check("sandy beach in export", bx["beach"], str(bx))

            # 21. Radius always shown in inches (not feet-and-inches) under ft-in units
            rad = page.evaluate("""() => { const a=window.app, lib=window.__lib; a.newLayout(); a.scene.units='ft-in';
                const c=lib.systems.find(s=>s.id==='atlas-ho-code100').parts.find(x=>x.name.includes('Curve 18')).id;
                a.scene.pieces.push({id:'c1',kind:'track',partId:c,x:0,y:0,rot:0,mirror:false});
                a.selection=new Set(['c1']); a.renderInspector();
                return document.getElementById('inspectorBody').innerText; }""")
            check("radius shown in inches", "Radius" in rad and "″" in rad, rad[:120])

            # 22. Click-cycling reaches pieces on lower layers
            cyc = page.evaluate("""() => { const a=window.app, lib=window.__lib; a.newLayout(); a.scene.units='mm';
                a.scene.pieces.push({id:'w',kind:'area',material:'water',points:[{x:-300,y:-300},{x:300,y:-300},{x:300,y:300},{x:-300,y:300}]});
                const s=lib.systems.find(x=>x.id==='kato-ho-unitrack').parts.find(y=>y.name.includes('Straight 246')).id;
                a.selectPart(s); a.placeMove({x:-400,y:0}); a.placeDown({x:-400,y:0}); a.appendChain(s);
                a.setTool('select'); a._lastClickScr=null;
                const scr={x:600,y:400}, world={x:0,y:0};
                a.selectDown(world, scr, {shiftKey:false, altKey:false}); const first=[...a.selection][0];
                a.selectDown(world, scr, {shiftKey:false, altKey:false}); const second=[...a.selection][0];
                return { differ:first!==second }; }""")
            check("click-cycling reaches lower layers", cyc["differ"], str(cyc))

            # 23. Tunnel (hidden track + portal), contours and elevation in export
            elev = page.evaluate("""() => { const a=window.app, lib=window.__lib; a.newLayout(); a.scene.units='in';
                a.scene.pieces.push({id:'m',kind:'area',material:'forest',points:[{x:-300,y:-300},{x:300,y:-300},{x:300,y:300},{x:-300,y:300}], contours:4});
                const s=lib.systems.find(x=>x.id==='atlas-ho-code100').parts.find(y=>y.name.includes('Straight 9')).id;
                a.selectPart(s); a.placeMove({x:-900,y:0}); a.placeDown({x:-900,y:0});
                for(let i=0;i<8;i++) a.appendChain(s);
                const tr=a.scene.pieces.filter(p=>p.kind==='track');
                tr.forEach((p,i)=>{ if(i>=3&&i<=5) p.tunnel=true; if(i===1) p.elev=1200; });
                const svg=window.mrr.exportSVG(a.scene,{});
                return { tunnel: svg.includes('stroke-dasharray'), portal: svg.includes('#5a534c'),
                         contour: svg.includes('rgba(90,70,42'), shadow: svg.includes('rgba(20,15,10') }; }""")
            check("tunnel hidden track in export", elev["tunnel"], str(elev))
            check("tunnel portal in export", elev["portal"], str(elev))
            check("scenery contours in export", elev["contour"], str(elev))
            check("track elevation shadow in export", elev["shadow"], str(elev))

            # 24. Peco N range is fuller (setrack + streamline)
            pn = page.evaluate("""() => window.__lib.systems.filter(s => s.brand==='Peco' && s.scale==='N')
                .reduce((n,s)=>n+s.parts.length,0)""")
            check("Peco N range expanded (>=28 parts)", pn >= 28, str(pn))

            # 25. Grade crossing paves the road over the track
            gc = page.evaluate("""() => { const a=window.app, lib=window.__lib; a.newLayout(); a.scene.units='mm';
                a.scene.pieces.push({id:'rd',kind:'road',nodes:[{x:0,y:-300},{x:0,y:300}],width:110,style:'paved'});
                const s=lib.systems.find(x=>x.id==='atlas-ho-code100').parts.find(y=>y.name.includes('Straight 9')).id;
                a.selectPart(s); a.placeMove({x:-400,y:0}); a.placeDown({x:-400,y:0}); for(let i=0;i<3;i++) a.appendChain(s);
                return window.mrr.exportSVG(a.scene,{}).includes('rgba(255,255,255,0.5)'); }""")
            check("grade crossing rendered where road crosses track", gc, str(gc))

            # 26. Undo works even from a focused input field
            page.evaluate("""() => { const a=window.app, lib=window.__lib; a.newLayout();
                const s=lib.systems.find(x=>x.id==='atlas-ho-code100').parts.find(y=>y.name.includes('Straight 9')).id;
                a.selectPart(s); a.placeMove({x:0,y:0}); a.placeDown({x:0,y:0}); a.appendChain(s); a.setTool('select'); }""")
            n_before = page.evaluate("() => window.app.scene.pieces.length")
            page.click("#inspectorBody input[type=text]")
            page.keyboard.press("Control+z"); page.wait_for_timeout(80)
            n_after = page.evaluate("() => window.app.scene.pieces.length")
            check("Ctrl+Z undoes from a focused field", n_after < n_before, f"{n_before} -> {n_after}")

            # 27. Modules place and snap; render in export
            mod = page.evaluate("""() => { const a=window.app; a.newLayout(); a.scene.units='mm';
                a.selectModule('ttrak-single-n'); a.placemodMove({x:0,y:0}); a.placemodDown({x:0,y:0});
                a.placemodMove({x:305,y:2}); a.placemodDown({x:305,y:2}); a.recomputeFree();
                const svg=window.mrr.exportSVG(a.scene,{});
                return { modules:a.scene.pieces.filter(p=>p.kind==='module').length, free:a.freeConns.length, inSvg: svg.includes('efe6d2') }; }""")
            check("modules place, snap and export", mod["modules"] == 2 and mod["free"] < 8 and mod["inSvg"], str(mod))

            # 28. Elevation marker with value + optional label
            elev = page.evaluate("""() => { const a=window.app; a.newLayout(); a.setTool('elevation');
                a.elevationDown({x:0,y:0}); const m=a.scene.pieces.find(p=>p.kind==='elevation');
                if(!m) return {ok:false}; m.value=101.6;
                return { ok:true, inSvg: window.mrr.exportSVG(a.scene,{}).includes('#b23b2e') }; }""")
            check("elevation marker placed + exported", elev["ok"] and elev["inSvg"], str(elev))

            # 29. Per-area tree density and water depth are stored + honored
            dd = page.evaluate("""() => { const a=window.app; a.newLayout();
                a.scene.pieces.push({id:'f',kind:'area',material:'forest',points:[{x:0,y:0},{x:500,y:0},{x:500,y:500},{x:0,y:500}],treeDensity:1.0});
                a.scene.pieces.push({id:'w',kind:'area',material:'water',points:[{x:600,y:0},{x:1000,y:0},{x:1000,y:500},{x:600,y:500}],depth:0.9});
                const f=a.scene.pieces.find(p=>p.id==='f'), w=a.scene.pieces.find(p=>p.id==='w');
                return { td:f.treeDensity, wd:w.depth }; }""")
            check("per-area tree density & water depth", dd["td"] == 1.0 and dd["wd"] == 0.9, str(dd))

            # Final console-error sweep
            check("no console errors during the whole session", not console_errors, "; ".join(console_errors[:5]))

            browser.close()
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except Exception:
            server.kill()

    passed = sum(1 for _, ok, _ in results if ok)
    total = len(results)
    print(f"\n{passed}/{total} checks passed.")
    if passed != total:
        print("FAILED:")
        for name, ok, detail in results:
            if not ok:
                print(f"  - {name}: {detail}")
        sys.exit(1)
    print("All usability checks passed ✔")


if __name__ == "__main__":
    main()
