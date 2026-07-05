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
  const app = window.app, lib = window.__lib;
  const find = (id, sub) => { const s=lib.systems.find(x=>x.id===id); return s.parts.find(p=>p.name.includes(sub)); };
  app.scene.units='in'; app.scene.meta.title='Pine Hollow & Western';
  const P = app.scene.pieces;
  P.push({id:'tab',kind:'table',x:-1700,y:-1050,w:3400,h:2100,rot:0,name:'8 x 4 ft'});
  P.push({id:'g',kind:'area',material:'grass',points:[{x:-1690,y:-1040},{x:1690,y:-1040},{x:1690,y:1040},{x:-1690,y:1040}]});
  P.push({id:'pond',kind:'area',material:'water',points:[{x:250,y:520},{x:900,y:470},{x:1200,y:720},{x:850,y:980},{x:300,y:900}]});
  P.push({id:'for',kind:'area',material:'forest',points:[{x:-1680,y:400},{x:-1000,y:430},{x:-980,y:1030},{x:-1680,y:1030}]});
  P.push({id:'road',kind:'area',material:'road',points:[{x:-200,y:-1040},{x:-40,y:-1040},{x:120,y:1030},{x:-40,y:1030}]});
  P.push({id:'yard',kind:'area',material:'ballastyard',points:[{x:-1500,y:-820},{x:-100,y:-820},{x:-100,y:-560},{x:-1500,y:-560}]});

  const curve = find('kato-ho-unitrack','Curve R550').id;
  const s246 = find('kato-ho-unitrack','Straight 246').id;
  app.selectPart(s246); app.placeMove({x:-1050,y:600}); app.placeDown({x:-1050,y:600});
  for(let i=0;i<7;i++) app.appendChain(s246);
  for(let i=0;i<4;i++) app.appendChain(curve);
  for(let i=0;i<7;i++) app.appendChain(s246);
  for(let i=0;i<4;i++) app.appendChain(curve);

  P.push({id:'b1',kind:'structure',x:-1380,y:-770,w:560,h:210,rot:0,color:'#8a5a3c',name:'Freight House'});
  P.push({id:'b2',kind:'structure',x:-720,y:-770,w:280,h:210,rot:0,color:'#6d7580',name:'Depot'});
  P.push({id:'b3',kind:'structure',x:600,y:-900,w:340,h:300,rot:8,color:'#9c3b34',name:'Mill'});
  P.push({id:'t1',kind:'text',x:-1520,y:-910,text:'Pine Hollow Yard',size:150,color:'#20242b'});
  P.push({id:'t2',kind:'text',x:520,y:760,text:'Bass Pond',size:120,color:'#274b63'});
  P.push({id:'t3',kind:'text',x:-1620,y:340,text:'Cedar Woods',size:120,color:'#1e3a1e'});

  app.setTool('select'); app.fitView();
  return {pieces:P.length, free:app.freeConns.length};
}
"""

with sync_playwright() as pw:
    b = pw.chromium.launch(); page = b.new_page(viewport={"width":1600, "height":940}, device_scale_factor=2)
    page.goto(URL, wait_until="networkidle"); page.wait_for_timeout(400)
    print("build:", page.evaluate(BUILD)); page.wait_for_timeout(500)
    page.screenshot(path=OUT)
    print("saved", OUT); b.close()
