// examples.js — built-in starter layouts. Each builder returns a full scene
// object. Track is laid deterministically by mating connectors, so the geometry
// is always valid.

import { libraryData } from "./library.js";
import { alignTransform } from "./snap.js";
import {
  newScene, makeTrack, makeFlex, makeTable, makeTablePoly, makeArea, makeStructure, makeRoad, makeText,
  worldConnectors,
} from "./model.js";

function partId(sysId, sub) {
  const sys = libraryData().systems.find((s) => s.id === sysId);
  if (!sys) return null;
  const p = sys.parts.find((x) => x.name.includes(sub));
  return p ? p.id : null;
}

function connOf(piece, idx) { return worldConnectors(piece).find((c) => c.idx === idx); }

// A small layer helper for laying connected track.
function layer(pieces) {
  return {
    first(pid, x, y, rot = 0, mirror = false) { const p = makeTrack(pid, x, y, rot, mirror); pieces.push(p); return p; },
    attach(pid, target, fromIdx = 0, mirror = false) {
      const g = makeTrack(pid, 0, 0, 0, mirror);
      const tr = alignTransform(g, fromIdx, target);
      if (tr) { g.x = tr.x; g.y = tr.y; g.rot = tr.rot; g.mirror = tr.mirror; }
      pieces.push(g); return g;
    },
  };
}

export const EXAMPLES = [
  {
    id: "pine-hollow",
    name: "Pine Hollow & Western",
    scale: "HO",
    desc: "HO scenic oval with yard, pond, forest and town — a full showpiece.",
    build() {
      const s = newScene(); s.units = "in"; s.scaleId = "HO"; s.meta.title = "Pine Hollow & Western";
      const P = s.pieces;
      P.push(makeTable(-1700, -1050, 3400, 2100)); P[0].name = "8 x 4 ft";
      P.push(makeArea([{ x: -1690, y: -1040 }, { x: 1690, y: -1040 }, { x: 1690, y: 1040 }, { x: -1690, y: 1040 }], "grass"));
      P.push(makeArea([{ x: 250, y: 520 }, { x: 900, y: 470 }, { x: 1200, y: 720 }, { x: 850, y: 980 }, { x: 300, y: 900 }], "water"));
      P.push(makeArea([{ x: -1680, y: 400 }, { x: -1000, y: 430 }, { x: -980, y: 1030 }, { x: -1680, y: 1030 }], "forest"));
      P.push(makeArea([{ x: -1500, y: -820 }, { x: -100, y: -820 }, { x: -100, y: -560 }, { x: -1500, y: -560 }], "ballastyard"));
      P.push(makeRoad([{ x: -120, y: -1040 }, { x: -40, y: -200 }, { x: 60, y: 400 }, { x: 40, y: 1030 }], 90));

      const curve = partId("kato-ho-unitrack", "Curve R550");
      const str = partId("kato-ho-unitrack", "Straight 246");
      const L = layer(P);
      let prev = L.first(str, -1050, 600);
      let open = connOf(prev, 1);
      const ext = (pid) => { prev = L.attach(pid, open); open = connOf(prev, 1); };
      for (let i = 0; i < 7; i++) ext(str);
      for (let i = 0; i < 4; i++) ext(curve);
      for (let i = 0; i < 7; i++) ext(str);
      for (let i = 0; i < 4; i++) ext(curve);

      P.push(makeStructure(-1380, -770, 560, 210, 0)); Object.assign(P[P.length - 1], { color: "#8a5a3c", name: "Freight House" });
      P.push(makeStructure(-720, -770, 280, 210, 0)); Object.assign(P[P.length - 1], { color: "#6d7580", name: "Depot" });
      P.push(makeStructure(600, -900, 340, 300, 8)); Object.assign(P[P.length - 1], { color: "#9c3b34", name: "Mill" });
      P.push(makeText(-1520, -910, "Pine Hollow Yard", 150));
      P.push(makeText(520, 760, "Bass Pond", 120)); P[P.length - 1].color = "#274b63";
      P.push(makeText(-1620, 340, "Cedar Woods", 120)); P[P.length - 1].color = "#1e3a1e";
      return s;
    },
  },

  {
    id: "n-spur",
    name: "N-scale Branch & Spur",
    scale: "N",
    desc: "Compact N-scale oval with a turnout spur to a lineside industry.",
    build() {
      const s = newScene(); s.units = "mm"; s.scaleId = "N"; s.meta.title = "N-scale Branch & Spur";
      const P = s.pieces;
      P.push(makeTable(-620, -420, 1240, 840)); P[0].name = "1220 x 810 mm";
      P.push(makeArea([{ x: -610, y: -410 }, { x: 610, y: -410 }, { x: 610, y: 410 }, { x: -610, y: 410 }], "grass"));
      P.push(makeArea([{ x: 250, y: 250 }, { x: 560, y: 250 }, { x: 560, y: 400 }, { x: 250, y: 400 }], "water"));
      P.push(makeArea([{ x: -600, y: 150 }, { x: -350, y: 150 }, { x: -350, y: 400 }, { x: -600, y: 400 }], "forest"));

      const curve = partId("kato-n-unitrack", "Curve R282");
      const str = partId("kato-n-unitrack", "Straight 248");
      const str124 = partId("kato-n-unitrack", "Straight 124");
      const turnout = partId("kato-n-unitrack", "Turnout #6 Left");
      const L = layer(P);
      let prev = L.first(str, -430, 250);
      let open = connOf(prev, 1);
      const ext = (pid) => { prev = L.attach(pid, open); open = connOf(prev, 1); };
      ext(str);
      // insert a turnout on the bottom straight; spur branches off connector 2
      const t = L.attach(turnout, open); open = connOf(t, 1);
      let sp = L.attach(str124, connOf(t, 2)); let spOpen = connOf(sp, 1);
      sp = L.attach(str124, spOpen); spOpen = connOf(sp, 1);
      P.push(makeStructure(spOpen.x - 60, spOpen.y - 120, 240, 120, 0)); Object.assign(P[P.length - 1], { color: "#7a6f42", name: "Feed Mill" });
      // finish the oval
      for (let i = 0; i < 4; i++) ext(curve);
      for (let i = 0; i < 3; i++) ext(str);
      for (let i = 0; i < 4; i++) ext(curve);

      P.push(makeText(-560, -330, "Junction", 90));
      return s;
    },
  },

  {
    id: "ho-industrial",
    name: "Rivertown Industrial Lead",
    scale: "HO",
    desc: "HO switching layout: a main lead with three facing spurs to industries.",
    build() {
      const s = newScene(); s.units = "in"; s.scaleId = "HO"; s.meta.title = "Rivertown Industrial Lead";
      const P = s.pieces;
      P.push(makeTable(-1600, -600, 3200, 1200)); P[0].name = "Switching shelf";
      P.push(makeArea([{ x: -1590, y: -590 }, { x: 1590, y: -590 }, { x: 1590, y: 590 }, { x: -1590, y: 590 }], "concrete"));
      P.push(makeRoad([{ x: -1590, y: 360 }, { x: 1590, y: 300 }], 100));

      const str = partId("atlas-ho-code83", "Straight 9");
      const str6 = partId("atlas-ho-code83", "Straight 6");
      const str3 = partId("atlas-ho-code83", "Straight 3");
      const tL = partId("atlas-ho-code83", "#6 Left");
      const L = layer(P);
      let prev = L.first(str, -1400, 0);
      let open = connOf(prev, 1);
      const colors = ["#9c3b34", "#4a6b8a", "#6d7f4a"];
      const names = ["Ace Lumber", "Gulf Oil", "Farmers Co-op"];
      for (let i = 0; i < 3; i++) {
        const t = L.attach(tL, open); open = connOf(t, 1);
        let sp = L.attach(str6, connOf(t, 2)); let spOpen = connOf(sp, 1);
        sp = L.attach(str3, spOpen); spOpen = connOf(sp, 1);
        P.push(makeStructure(spOpen.x - 120, spOpen.y - 320, 420, 240, 0));
        Object.assign(P[P.length - 1], { color: colors[i], name: names[i] });
        prev = L.attach(str, open); open = connOf(prev, 1); // main spacer
      }
      P.push(makeText(-1520, 470, "Rivertown", 120));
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
      const L = [
        { x: -1500, y: -700 }, { x: 1500, y: -700 }, { x: 1500, y: -100 },
        { x: -300, y: -100 }, { x: -300, y: 1100 }, { x: -1500, y: 1100 },
      ];
      const t = makeTablePoly(L); t.name = "L benchwork";
      s.pieces.push(t);
      // grass inset a touch inside the bench edge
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
