// examples.js — built-in starter layouts, styled after published track plans
// (industries with spurs, rivers & bridges, roads & crossings, scenery, labels).
// Track is laid by mating connectors so the geometry is always valid.

import { libraryData } from "./library.js";
import { alignTransform } from "./snap.js";
import {
  newScene, makeTrack, makeTable, makeTablePoly, makeArea, makeStructure, makeRoad,
  makeText, makeElevation, worldConnectors,
} from "./model.js";

function partId(sysId, sub) {
  const sys = libraryData().systems.find((s) => s.id === sysId);
  if (!sys) return null;
  const p = sys.parts.find((x) => x.name.includes(sub));
  return p ? p.id : null;
}
function connOf(piece, idx) { return worldConnectors(piece).find((c) => c.idx === idx); }

// A track-laying helper bound to a pieces array.
function layer(pieces) {
  const L = {
    first(pid, x, y, rot = 0, mirror = false) { const p = makeTrack(pid, x, y, rot, mirror); pieces.push(p); return p; },
    attach(pid, target, fromIdx = 0, mirror = false) {
      const g = makeTrack(pid, 0, 0, 0, mirror);
      const tr = alignTransform(g, fromIdx, target);
      if (tr) { g.x = tr.x; g.y = tr.y; g.rot = tr.rot; g.mirror = tr.mirror; }
      pieces.push(g); return g;
    },
    // Attach a chain of parts, each mating conn0->prev conn1; returns last piece.
    chain(target, ids) { let open = target, last = null; for (const id of ids) { last = L.attach(id, open); open = connOf(last, 1); } return last; },
  };
  return L;
}
function bld(pieces, x, y, w, h, color, name, rot = 0) { const b = makeStructure(x, y, w, h, rot); Object.assign(b, { color, name }); pieces.push(b); return b; }
function label(pieces, x, y, text, size = 120, color = "#20242b") { const t = makeText(x, y, text, size); t.color = color; pieces.push(t); return t; }

// ---------------------------------------------------------------------------

export const EXAMPLES = [
  {
    id: "pine-hollow",
    name: "Pine Hollow & Western",
    scale: "HO",
    desc: "HO branch line: oval with industry spurs, a river & truss bridge, road crossing and town.",
    build() {
      const s = newScene(); s.units = "in"; s.scaleId = "HO"; s.meta.title = "Pine Hollow & Western";
      const P = s.pieces;
      P.push(makeTable(-1700, -1050, 3400, 2100)); P[0].name = "8 x 4 ft";
      P.push(makeArea([{ x: -1690, y: -1040 }, { x: 1690, y: -1040 }, { x: 1690, y: 1040 }, { x: -1690, y: 1040 }], "grass"));
      // river down the right side with a lake, crossed by the loop -> auto bridge
      P.push(Object.assign(makeArea([{ x: 980, y: -1040 }, { x: 1250, y: -1040 }, { x: 1300, y: 300 }, { x: 1660, y: 520 }, { x: 1660, y: 1040 }, { x: 900, y: 1040 }, { x: 1020, y: 300 }], "water"), { depth: 0.7 }));
      P.push(Object.assign(makeArea([{ x: -1680, y: 300 }, { x: -900, y: 330 }, { x: -880, y: 1030 }, { x: -1680, y: 1030 }], "forest"), { treeDensity: 0.9 }));
      P.push(makeArea([{ x: -1500, y: -820 }, { x: -120, y: -820 }, { x: -120, y: -560 }, { x: -1500, y: -560 }], "ballastyard"));
      P.push(makeRoad([{ x: -520, y: -1040 }, { x: -470, y: -120 }, { x: -430, y: 1030 }], 100, "paved"));

      const curve = partId("kato-ho-unitrack", "Curve R550");
      const str = partId("kato-ho-unitrack", "Straight 246");
      const str124 = partId("kato-ho-unitrack", "Straight 123");
      const tL = partId("kato-ho-unitrack", "Turnout #6 Left");
      const tR = partId("kato-ho-unitrack", "Turnout #6 Right");
      const L = layer(P);
      let prev = L.first(str, -1050, 640);
      let open = connOf(prev, 1);
      const ext = (id) => { prev = L.attach(id, open); open = connOf(prev, 1); };
      for (let i = 0; i < 3; i++) ext(str);
      // right-hand yard-lead turnout -> facing spur into a mill
      const tw1 = L.attach(tR, open); open = connOf(tw1, 1);
      const spur1 = L.chain(connOf(tw1, 2), [str124, str124]);
      bld(P, connOf(spur1, 1).x - 40, connOf(spur1, 1).y + 60, 360, 220, "#8a5a3c", "Grain Elevator");
      ext(str); ext(str);
      for (let i = 0; i < 4; i++) ext(curve);   // right end curve (crosses the river -> bridge)
      for (let i = 0; i < 4; i++) ext(str);
      for (let i = 0; i < 4; i++) ext(curve);    // left end curve

      // Yard: a couple of parallel team tracks off a left turnout
      const yl = L.attach(tL, open); open = connOf(yl, 1);
      const team = L.chain(connOf(yl, 2), [str, str124]);
      bld(P, connOf(team, 1).x - 30, connOf(team, 1).y - 240, 520, 180, "#7a7f88", "Team Track / Freight");
      for (let i = 0; i < 2; i++) ext(str);

      // Town buildings + labels
      bld(P, -1360, -770, 300, 190, "#6d7580", "Depot");
      bld(P, -980, -770, 260, 190, "#9c3b34", "Feed Store");
      bld(P, 560, -900, 320, 260, "#b06a34", "Sawmill", 8);
      label(P, -1520, -930, "Pine Hollow", 150);
      label(P, 1140, 720, "Bear River", 120, "#274b63");
      label(P, -1620, 250, "Cedar Woods", 120, "#1e3a1e");
      P.push(Object.assign(makeElevation(-1050, 640, 0), { label: "0\"" }));
      P.push(makeElevation(connOf(spur1, 1).x, connOf(spur1, 1).y, 51));
      return s;
    },
  },

  {
    id: "river-city",
    name: "River City Switching District",
    scale: "HO",
    desc: "HO industrial switching: a main with runaround and many industry spurs, river, roads and interchange.",
    build() {
      const s = newScene(); s.units = "in"; s.scaleId = "HO"; s.meta.title = "River City Switching District";
      const P = s.pieces;
      P.push(makeTable(-1900, -650, 3800, 1300)); P[0].name = "Shelf switcher 12 x 4 ft";
      P.push(makeArea([{ x: -1890, y: -640 }, { x: 1890, y: -640 }, { x: 1890, y: 640 }, { x: -1890, y: 640 }], "concrete"));
      P.push(Object.assign(makeArea([{ x: 1300, y: 200 }, { x: 1890, y: 260 }, { x: 1890, y: 640 }, { x: 1150, y: 640 }], "water"), { depth: 0.65 }));
      P.push(makeRoad([{ x: -1890, y: 470 }, { x: 1890, y: 430 }], 120, "highway"));
      P.push(makeRoad([{ x: -700, y: -640 }, { x: -680, y: 640 }], 90, "street"));

      const str = partId("atlas-ho-code83", "Straight 9");
      const str6 = partId("atlas-ho-code83", "Straight 6");
      const str3 = partId("atlas-ho-code83", "Straight 3");
      const tL = partId("atlas-ho-code83", "#6 Left");
      const tR = partId("atlas-ho-code83", "#6 Right");
      const L = layer(P);
      let prev = L.first(str, -1780, -120);
      let open = connOf(prev, 1);
      const ext = (id) => { prev = L.attach(id, open); open = connOf(prev, 1); };

      const industries = [
        { name: "Freight House", color: "#8a5a3c", hand: tL, up: true },
        { name: "Ice House", color: "#6d7580", hand: tL, up: true },
        { name: "Coke Works", color: "#5a4a44", hand: tR, up: false },
        { name: "Cement Plant", color: "#b3afa4", hand: tL, up: true },
        { name: "Oil Dealer", color: "#4a6b8a", hand: tR, up: false },
        { name: "Team Track", color: "#7a7f88", hand: tL, up: true },
        { name: "Rubber Co.", color: "#7a3b3b", hand: tR, up: false },
      ];
      for (const ind of industries) {
        const t = L.attach(ind.hand, open); open = connOf(t, 1);
        const sp = L.chain(connOf(t, 2), [str6, str3]);
        const e = connOf(sp, 1);
        bld(P, e.x - 90, e.y + (ind.up ? -300 : 60), 380, 210, ind.color, ind.name);
        ext(str);
      }
      // interchange: a couple parallel tracks at the river end
      const ix = L.attach(tR, open); open = connOf(ix, 1);
      const inter = L.chain(connOf(ix, 2), [str, str]);
      bld(P, connOf(inter, 1).x - 40, connOf(inter, 1).y + 60, 300, 160, "#556", "Interchange");
      ext(str);

      label(P, -1820, -520, "River City", 150);
      label(P, 1420, 560, "Grand River", 110, "#274b63");
      label(P, -60, -560, "Main Street", 90, "#444");
      return s;
    },
  },

  {
    id: "n-central",
    name: "N-scale Central Valley",
    scale: "N",
    desc: "N-scale continuous run with town, grain elevator spur, forest, pond and a river bridge.",
    build() {
      const s = newScene(); s.units = "mm"; s.scaleId = "N"; s.meta.title = "Central Valley";
      const P = s.pieces;
      P.push(makeTable(-760, -510, 1520, 1020)); P[0].name = "1500 x 1000 mm";
      P.push(makeArea([{ x: -750, y: -500 }, { x: 750, y: -500 }, { x: 750, y: 500 }, { x: -750, y: 500 }], "grass"));
      P.push(Object.assign(makeArea([{ x: 250, y: -500 }, { x: 430, y: -500 }, { x: 470, y: 500 }, { x: 300, y: 500 }], "water"), { depth: 0.7 }));
      P.push(Object.assign(makeArea([{ x: -740, y: 150 }, { x: -350, y: 180 }, { x: -350, y: 500 }, { x: -740, y: 500 }], "forest"), { treeDensity: 1.0 }));
      P.push(makeRoad([{ x: -740, y: -260 }, { x: 740, y: -240 }], 60, "gravel"));

      const curve = partId("kato-n-unitrack", "Curve R282");
      const str = partId("kato-n-unitrack", "Straight 248");
      const str124 = partId("kato-n-unitrack", "Straight 124");
      const tL = partId("kato-n-unitrack", "Turnout #6 Left");
      const L = layer(P);
      let prev = L.first(str, -560, 330);
      let open = connOf(prev, 1);
      const ext = (id) => { prev = L.attach(id, open); open = connOf(prev, 1); };
      ext(str);
      const t = L.attach(tL, open); open = connOf(t, 1);
      const sp = L.chain(connOf(t, 2), [str124, str124]);
      bld(P, connOf(sp, 1).x - 30, connOf(sp, 1).y - 130, 240, 110, "#7a6f42", "Grain Elevator");
      for (let i = 0; i < 4; i++) ext(curve);
      for (let i = 0; i < 3; i++) ext(str);
      for (let i = 0; i < 4; i++) ext(curve);

      bld(P, -540, -430, 180, 90, "#6d7580", "Depot");
      bld(P, -250, -430, 150, 90, "#9c3b34", "Store");
      label(P, -560, -470, "Central Valley", 90);
      label(P, 330, 360, "Willow Creek", 80, "#274b63");
      return s;
    },
  },

  {
    id: "ttrak-set",
    name: "T-Trak Module Set (N)",
    scale: "N",
    desc: "A row of standard T-Trak modules — a starting point for a modular N-scale layout.",
    build() {
      const s = newScene(); s.units = "mm"; s.scaleId = "N"; s.meta.title = "T-Trak Set";
      const P = s.pieces;
      // three straight modules + a corner-ish double, placed edge to edge
      P.push({ id: "m1", kind: "module", moduleId: "ttrak-single-n", x: -620, y: -100, rot: 0 });
      P.push({ id: "m2", kind: "module", moduleId: "ttrak-single-n", x: -312, y: -100, rot: 0 });
      P.push({ id: "m3", kind: "module", moduleId: "ttrak-double-n", x: -4, y: -100, rot: 0 });
      P.push(makeArea([{ x: -30, y: -55 }, { x: 600, y: -55 }, { x: 600, y: 100 }, { x: -30, y: 100 }], "grass"));
      bld(P, 120, -40, 120, 70, "#9c3b34", "Station");
      label(P, -600, -140, "T-Trak modules · snap edge to edge", 55, "#2d3c58");
      return s;
    },
  },

  {
    id: "empty-4x8",
    name: "Empty 4 x 8 benchwork",
    scale: "HO",
    desc: "A blank HO baseboard with grass — start from scratch.",
    build() {
      const s = newScene(); s.units = "in"; s.scaleId = "HO"; s.meta.title = "New Layout";
      s.pieces.push(makeTable(-1219, -610, 2438, 1219)); s.pieces[0].name = "4 x 8 ft";
      s.pieces.push(makeArea([{ x: -1209, y: -600 }, { x: 1209, y: -600 }, { x: 1209, y: 599 }, { x: -1209, y: 599 }], "grass"));
      return s;
    },
  },

  {
    id: "empty-l",
    name: "L-shaped benchwork",
    scale: "HO",
    desc: "An L-shaped, around-the-corner baseboard with grass — a room-corner start.",
    build() {
      const s = newScene(); s.units = "in"; s.scaleId = "HO"; s.meta.title = "L-shaped layout";
      const Lp = [
        { x: -1500, y: -700 }, { x: 1500, y: -700 }, { x: 1500, y: -100 },
        { x: -300, y: -100 }, { x: -300, y: 1100 }, { x: -1500, y: 1100 },
      ];
      const t = makeTablePoly(Lp); t.name = "L benchwork"; s.pieces.push(t);
      s.pieces.push(makeArea([
        { x: -1490, y: -690 }, { x: 1490, y: -690 }, { x: 1490, y: -110 },
        { x: -310, y: -110 }, { x: -310, y: 1090 }, { x: -1490, y: 1090 },
      ], "grass"));
      return s;
    },
  },
];

export function buildExample(id) {
  const ex = EXAMPLES.find((e) => e.id === id);
  return ex ? ex.build() : null;
}
