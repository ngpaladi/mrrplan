// main.js — application controller: state, tools, events, rendering loop.

import * as G from "./geometry.js";
import * as Cam from "./camera.js";
import { loadLibraries, getPart, scaleRatio, getModule } from "./library.js";
import {
  newScene, makeTrack, makeFlex, makeTable, makeTablePoly, makeRoom, makeText, makeArea, makeStructure, makeRoad, makeElevation, makeModule,
  worldConnectors, freeConnectors, flexCenterline, findPiece, pieceLength, uid, MATERIALS, ROAD_STYLES, moduleLocalConns, moduleFootprint,
} from "./model.js";
import { render } from "./render.js";
import { hitTest, hitTestAll, hitBox, hitPiece } from "./hittest.js";
import { gridSnapPoint, snapTrackPiece, snapPointToConnector, alignTransform, snapByLocalConns } from "./snap.js";
import { formatLength } from "./units.js";
import { buildLibrary, renderInspector } from "./ui.js";
import * as IO from "./io.js";
import { exportPNG, exportSVG } from "./export.js";
import { EXAMPLES, buildExample } from "./examples.js";

const TOOL_NAMES = {
  select: "Select", place: "Track", flex: "Flex", table: "Table",
  room: "Room", area: "Scenery", road: "Road", structure: "Building", text: "Text", elevation: "Elevation", measure: "Measure", placemod: "Module",
};

class App {
  constructor() {
    this.canvas = document.getElementById("canvas");
    this.ctx = this.canvas.getContext("2d");
    this.dpr = Math.max(1, window.devicePixelRatio || 1);
    this.cam = Cam.makeCamera();
    this.scene = IO.loadAutosave() || newScene();
    this.tool = "select";
    this.selectedPartId = null;
    this.placeRot = 0;
    this.placeMirror = false;
    this.selection = new Set();
    this.undoStack = [];
    this.redoStack = [];
    this.freeConns = [];
    this._collapsed = new Set();
    this._renderQueued = false;
    this._space = false;

    // transient gesture state
    this.ghost = null;
    this.moduleGhost = null;
    this.selectedModuleId = null;
    this.snapTarget = null;
    this.drag = null;         // { mode, pre, moved, ... }
    this.flexNodes = [];      // committed flex nodes (world)
    this.roomPoints = [];
    this.areaPoints = [];
    this.tablePoints = [];
    this.roadNodes = [];
    this.areaMaterial = "grass";
    this.roadStyle = "paved";
    this.rubber = null;
    this.measure = null;
    this.cursorWorld = { x: 0, y: 0 };

    this.renderInspector = () => renderInspector(this);
    this.wire();
    buildLibrary(this);
    this.setTool("select");
    this.resize();
    this.fitView();
    this.recomputeFree();
    this.renderInspector();
    this.requestRender();
  }

  // ---- wiring --------------------------------------------------------------
  wire() {
    document.querySelectorAll(".tool").forEach((b) =>
      b.addEventListener("click", () => this.setTool(b.dataset.tool)));

    document.getElementById("btnUndo").onclick = () => this.undo();
    document.getElementById("btnRedo").onclick = () => this.redo();
    document.getElementById("btnNew").onclick = () => this.newLayout();
    document.getElementById("btnOpen").onclick = () => this.openProject();

    const exBtn = document.getElementById("btnExamples");
    const exMenu = document.getElementById("examplesMenu");
    exMenu.innerHTML = EXAMPLES.map((e) =>
      `<button data-ex="${e.id}"><b>${e.name}</b> <span style="color:var(--ink-dim)">· ${e.scale}</span>` +
      `<br><span style="font-size:11px;color:var(--ink-dim)">${e.desc}</span></button>`).join("");
    exBtn.onclick = (e) => {
      e.stopPropagation();
      const r = exBtn.getBoundingClientRect();
      exMenu.style.left = `${r.left}px`; exMenu.style.top = "50px"; exMenu.style.right = "auto";
      exMenu.classList.toggle("hidden");
      document.getElementById("exportMenu").classList.add("hidden");
    };
    exMenu.querySelectorAll("button").forEach((b) =>
      b.addEventListener("click", () => { exMenu.classList.add("hidden"); this.loadExample(b.dataset.ex); }));
    document.body.addEventListener("click", () => exMenu.classList.add("hidden"));
    document.getElementById("btnSave").onclick = () => IO.downloadProject(this.scene);

    const exportBtn = document.getElementById("btnExport");
    const exportMenu = document.getElementById("exportMenu");
    exportBtn.onclick = (e) => { e.stopPropagation(); exportMenu.classList.toggle("hidden"); };
    document.body.addEventListener("click", () => exportMenu.classList.add("hidden"));
    exportMenu.querySelectorAll("button").forEach((b) =>
      b.addEventListener("click", () => { exportMenu.classList.add("hidden"); this.doExport(b.dataset.export); }));

    document.getElementById("btnZoomIn").onclick = () => this.zoomStep(1.25);
    document.getElementById("btnZoomOut").onclick = () => this.zoomStep(0.8);
    document.getElementById("btnZoomFit").onclick = () => this.fitView();

    const c = this.canvas;
    c.addEventListener("pointerdown", (e) => this.onDown(e));
    c.addEventListener("pointermove", (e) => this.onMove(e));
    window.addEventListener("pointerup", (e) => this.onUp(e));
    c.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    c.addEventListener("dblclick", (e) => this.onDblClick(e));
    c.addEventListener("contextmenu", (e) => e.preventDefault());

    window.addEventListener("keydown", (e) => this.onKey(e));
    window.addEventListener("keyup", (e) => { if (e.code === "Space") this._space = false; });
    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width; this.h = r.height;
    this.dpr = Math.max(1, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
    this.requestRender();
  }

  // ---- rendering -----------------------------------------------------------
  requestRender() {
    if (this._renderQueued) return;
    this._renderQueued = true;
    requestAnimationFrame(() => { this._renderQueued = false; this.draw(); });
  }

  draw() {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const ui = {
      selection: this.selection,
      showFree: this.tool === "place" || this.tool === "flex" || this.tool === "road" || this.tool === "select",
      freeConns: this.freeConns,
      ghost: this.tool === "place" ? this.ghost : null,
      moduleGhost: this.tool === "placemod" ? this.moduleGhost : null,
      snapTarget: this.snapTarget,
      flexPreview: this.tool === "flex" && this.flexNodes.length ? {
        nodes: this.flexNodes,
        centerline: flexCenterline({ nodes: [...this.flexNodes, this.cursorWorld] }),
        gauge: this.currentFlexGauge(),
      } : null,
      rubber: this.rubber
        || (this.roomPoints.length ? { kind: "poly", points: [...this.roomPoints, this.cursorWorld] } : null)
        || (this.areaPoints.length ? { kind: "poly", points: [...this.areaPoints, this.cursorWorld] } : null)
        || (this.tablePoints.length ? { kind: "poly", points: [...this.tablePoints, this.cursorWorld] } : null)
        || (this.roadNodes.length ? { kind: "poly", points: [...this.roadNodes, this.cursorWorld] } : null),
      measure: this.measure,
      segLabel: this.segLabel(),
    };
    render(ctx, { cam: this.cam, scene: this.scene, w: this.w, h: this.h, ui });
  }

  // The polyline currently being drawn (for the live segment read-out), if any.
  activeDrawPoly() {
    if (this.roomPoints.length) return this.roomPoints;
    if (this.areaPoints.length) return this.areaPoints;
    if (this.tablePoints.length) return this.tablePoints;
    if (this.roadNodes.length) return this.roadNodes;
    if (this.flexNodes.length) return this.flexNodes;
    return null;
  }
  segLabel() {
    const poly = this.activeDrawPoly();
    if (!poly || !poly.length) return null;
    const last = poly[poly.length - 1];
    const ratio = scaleRatio(this.scene.scaleId);
    return { at: this.cursorWorld, text: formatLength(G.dist(last, this.cursorWorld), this.scene.units, ratio) };
  }

  // ---- tools ---------------------------------------------------------------
  setTool(name) {
    this.tool = name;
    this.flexNodes = []; this.roomPoints = []; this.areaPoints = []; this.tablePoints = []; this.roadNodes = []; this.rubber = null;
    if (name !== "measure") this.measure = null;
    this.snapTarget = null;
    if (name === "place") {
      if (this.selectedPartId) this.makeGhost();
    } else {
      this.ghost = null;
    }
    if (name === "placemod") { if (this.selectedModuleId) this.makeModuleGhost(); }
    else { this.moduleGhost = null; }
    if (name !== "select") this.selection.clear();
    document.querySelectorAll(".tool").forEach((b) => b.classList.toggle("active", b.dataset.tool === name));
    document.getElementById("statusTool").textContent = TOOL_NAMES[name] || name;
    this.setHint(this.defaultHint());
    this.recomputeFree();
    this.renderInspector();
    this.requestRender();
  }

  defaultHint() {
    switch (this.tool) {
      case "select": return "Click to select · click again / Alt-click for lower layers · drag to move · Del to delete";
      case "place": return this.selectedPartId ? "Click to lay track · R rotate · M mirror · Esc to stop" : "Pick a part from the library ▸";
      case "flex": return "Click to add points · double-click to finish · Esc to cancel";
      case "table": return "Drag a rectangle · or click corners for any shape (double-click to finish)";
      case "room": return "Click corners · double-click to close";
      case "area": return `Scenery: ${(MATERIALS[this.areaMaterial] || {}).name || "Grass"} · click corners · double-click to fill`;
      case "road": return `Road (${(ROAD_STYLES[this.roadStyle] || {}).name || "Paved"}) · click to route · double-click to finish`;
      case "structure": return "Drag to place a building";
      case "text": return "Click to place a label";
      case "elevation": return "Click to drop an elevation marker (snaps to track ends)";
      case "placemod": return "Click to place the module · R to rotate · snaps to open track ends";
      case "measure": return "Click two points to measure";
      default: return "";
    }
  }
  setHint(t) { document.getElementById("statusHint").textContent = t; }

  selectPart(id) {
    const part = getPart(id);
    if (!part) return;
    this.selectedPartId = id;
    if (part.type === "flex") { this.setTool("flex"); }
    else { this.setTool("place"); this.makeGhost(); }
    if (this._redrawLibrary) this._redrawLibrary();
    this.setHint(this.defaultHint());
    this.requestRender();
  }

  currentFlexGauge() {
    const p = this.selectedPartId ? getPart(this.selectedPartId) : null;
    return p ? p.gauge_mm : 16.5;
  }

  makeGhost() {
    if (!this.selectedPartId) { this.ghost = null; return; }
    this.ghost = makeTrack(this.selectedPartId, this.cursorWorld.x, this.cursorWorld.y, this.placeRot, this.placeMirror);
  }

  // ---- modules -------------------------------------------------------------
  selectModule(id) {
    if (!getModule(id)) return;
    this.selectedModuleId = id;
    this.placeRot = 0;
    this.setTool("placemod");
    this.makeModuleGhost();
    if (this._redrawLibrary) this._redrawLibrary();
    this.requestRender();
  }
  makeModuleGhost() {
    if (!this.selectedModuleId) { this.moduleGhost = null; return; }
    this.moduleGhost = makeModule(this.selectedModuleId, this.cursorWorld.x, this.cursorWorld.y, this.placeRot);
  }
  placemodMove(world) {
    if (!this.moduleGhost) return;
    this.moduleGhost.rot = this.placeRot;
    const g = gridSnapPoint(world, this.scene.grid);
    this.moduleGhost.x = g.x; this.moduleGhost.y = g.y;
    this.snapTarget = null;
    if (this.scene.connectorSnap) {
      const snap = snapByLocalConns(moduleLocalConns(this.moduleGhost), this.moduleGhost, this.freeConns, this.tolWorld(18));
      if (snap) { this.moduleGhost.x = snap.transform.x; this.moduleGhost.y = snap.transform.y; this.moduleGhost.rot = snap.transform.rot; this.snapTarget = snap.to; }
    }
    this.requestRender();
  }
  placemodDown(world) {
    if (!this.moduleGhost) return;
    this.placemodMove(world);
    const placed = { ...this.moduleGhost, id: uid("mod") };
    this.mutate(() => this.scene.pieces.push(placed));
    this.makeModuleGhost();
    this.requestRender();
  }

  // ---- history -------------------------------------------------------------
  clone() { return JSON.parse(JSON.stringify(this.scene)); }
  mutate(fn) { const pre = this.clone(); fn(); this.undoStack.push(pre); this.redoStack = []; this.changed(); }
  changed() {
    this.recomputeFree();
    IO.autosave(this.scene);
    this.renderInspector();
    this.updateUndoButtons();
    this.requestRender();
  }
  updateUndoButtons() {
    document.getElementById("btnUndo").disabled = !this.undoStack.length;
    document.getElementById("btnRedo").disabled = !this.redoStack.length;
  }
  undo() { if (!this.undoStack.length) return; this.redoStack.push(this.clone()); this.scene = this.undoStack.pop(); this.selection.clear(); this.changed(); }
  redo() { if (!this.redoStack.length) return; this.undoStack.push(this.clone()); this.scene = this.redoStack.pop(); this.selection.clear(); this.changed(); }

  recomputeFree(excludeId = null) { this.freeConns = freeConnectors(this.scene.pieces, excludeId); }

  // ---- pointer -------------------------------------------------------------
  eventScreen(e) { const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  eventWorld(e) { return Cam.toWorld(this.cam, this.eventScreen(e)); }
  tolWorld(px = 8) { return px / this.cam.zoom; }

  onDown(e) {
    this.canvas.setPointerCapture(e.pointerId);
    const scr = this.eventScreen(e);
    const world = Cam.toWorld(this.cam, scr);
    this.cursorWorld = world;
    // Pan: middle button or space-drag
    if (e.button === 1 || this._space) { this.drag = { mode: "pan", last: scr }; return; }
    if (e.button !== 0) return;

    switch (this.tool) {
      case "select": return this.selectDown(world, scr, e);
      case "place": return this.placeDown(world);
      case "flex": return this.flexDown(world);
      case "table": return this.tableDown(world);
      case "room": return this.roomDown(world);
      case "area": return this.areaDown(world);
      case "road": return this.roadPathDown(world);
      case "structure": return this.structureDown(world);
      case "text": return this.textDown(world);
      case "elevation": return this.elevationDown(world);
      case "placemod": return this.placemodDown(world);
      case "measure": return this.measureDown(world);
    }
  }

  onMove(e) {
    const scr = this.eventScreen(e);
    const world = Cam.toWorld(this.cam, scr);
    this.cursorWorld = world;
    this.updateCoords(world);

    if (this.drag && this.drag.mode === "pan") {
      Cam.panBy(this.cam, scr.x - this.drag.last.x, scr.y - this.drag.last.y);
      this.drag.last = scr; this.requestRender(); return;
    }
    switch (this.tool) {
      case "select": this.selectMove(world); break;
      case "place": this.placeMove(world); break;
      case "placemod": this.placemodMove(world); break;
      case "flex": this.requestRender(); break;
      case "structure": if (this.rubber) { this.rubber.b = gridSnapPoint(world, this.scene.grid); this.requestRender(); } break;
      case "table":
        if (this.drag && this.drag.mode === "table") {
          const g = gridSnapPoint(world, this.scene.grid);
          this.rubber.b = g;
          if (G.dist(this.drag.start, g) > this.tolWorld(6)) this.drag.moved = true;
        }
        this.requestRender();
        break;
      case "room": case "area": case "road": this.requestRender(); break;
      case "measure": if (this.measure && !this.measure.done) { this.measure.b = world; this.measure.label = this.lenLabel(this.measure.a, this.measure.b); this.requestRender(); } break;
    }
  }

  onUp(e) {
    if (this.drag && this.drag.mode === "pan") { this.drag = null; return; }
    if (this.tool === "select") this.selectUp();
    if (this.tool === "table") this.tableUp();
    if (this.tool === "structure") this.structureUp();
    this.drag = null;
  }

  onDblClick(e) {
    if (this.tool === "flex") this.finishFlex();
    if (this.tool === "room") this.finishRoom();
    if (this.tool === "area") this.finishArea();
    if (this.tool === "road") this.finishRoadPath();
    if (this.tool === "table") this.finishTablePolygon();
  }

  // ---- select tool ---------------------------------------------------------
  // Pick from the stack of overlapping pieces. Clicking the same spot again (or
  // Alt-clicking) steps down to the next layer, so you can reach things buried
  // under scenery or track.
  pickCandidate(cands, scr, e) {
    if (!cands.length) { this._lastClickScr = scr; return null; }
    const near = this._lastClickScr && Math.hypot(scr.x - this._lastClickScr.x, scr.y - this._lastClickScr.y) < 6;
    this._lastClickScr = scr;
    if (!e.shiftKey && (near || e.altKey) && this.selection.size === 1) {
      const idx = cands.findIndex((p) => p.id === [...this.selection][0]);
      if (idx >= 0) return cands[(idx + 1) % cands.length];
    }
    return cands[0];
  }

  selectDown(world, scr, e) {
    const cands = hitTestAll(this.scene, world, this.tolWorld(7));
    const hit = this.pickCandidate(cands, scr, e);
    this.setHint(cands.length > 1
      ? `${cands.length} items here · click again or Alt-click to reach lower layers`
      : this.defaultHint());
    if (hit) {
      // vertex editing for flex track, roads and polygon benchwork
      if (hit.kind === "flex" || hit.kind === "road" || (hit.kind === "table" && hit.points)) {
        const ni = this.flexNodeAt(hit, world);
        if (ni >= 0) {
          if (!this.selection.has(hit.id)) { this.selection = new Set([hit.id]); }
          const arr = hit.nodes ? "nodes" : "points";
          this.drag = { mode: "node", piece: hit, index: ni, arr, pre: this.clone(), moved: false };
          this.recomputeFree(hit.id);
          this.renderInspector(); this.requestRender(); return;
        }
      }
      if (e.shiftKey) {
        if (this.selection.has(hit.id)) this.selection.delete(hit.id); else this.selection.add(hit.id);
      } else if (!this.selection.has(hit.id)) {
        this.selection = new Set([hit.id]);
      }
      const origins = new Map();
      for (const id of this.selection) { const p = findPiece(this.scene, id); if (p) origins.set(id, snapshotPos(p)); }
      this.drag = { mode: "move", start: world, origins, pre: this.clone(), moved: false };
      this.recomputeFree(this.selection.size === 1 ? [...this.selection][0] : null);
      this.renderInspector(); this.requestRender();
    } else {
      if (!e.shiftKey) this.selection.clear();
      this.drag = { mode: "marquee", start: world };
      this.rubber = { kind: "rect", a: world, b: world };
      this.renderInspector(); this.requestRender();
    }
  }

  selectMove(world) {
    if (!this.drag) return;
    if (this.drag.mode === "marquee") {
      this.rubber.b = world; this.requestRender(); return;
    }
    if (this.drag.mode === "node") {
      this.drag.moved = true;
      let np = gridSnapPoint(world, this.scene.grid);
      if (this.drag.piece.kind === "flex") {
        const snap = snapPointToConnector(world, this.freeConns, this.tolWorld(12));
        if (snap) np = { x: snap.x, y: snap.y };
      }
      this.drag.piece[this.drag.arr][this.drag.index] = np;
      this.requestRender(); return;
    }
    if (this.drag.mode === "move") {
      let delta = G.sub(world, this.drag.start);
      this.drag.moved = true;
      this.snapTarget = null;
      // Grid-snap the move of a single polygon/area shape (benchwork, scenery,
      // rooms, roads) so it stays aligned to the grid.
      if (this.selection.size === 1 && this.scene.grid.snap) {
        const only = findPiece(this.scene, [...this.selection][0]);
        if (only && (only.points || only.nodes) && only.kind !== "flex") {
          const g = this.scene.grid.spacingMm;
          delta = { x: Math.round(delta.x / g) * g, y: Math.round(delta.y / g) * g };
        }
      }
      // Move all selected by delta first.
      for (const [id, pos] of this.drag.origins) {
        const p = findPiece(this.scene, id);
        if (!p) continue;
        applyPos(p, pos, delta);
      }
      // Single track piece → try connector snap, else grid snap.
      if (this.selection.size === 1) {
        const p = findPiece(this.scene, [...this.selection][0]);
        if (p && p.kind === "track" && this.scene.connectorSnap) {
          const snap = snapTrackPiece(p, this.freeConns, this.tolWorld(14));
          if (snap) {
            p.x = snap.transform.x; p.y = snap.transform.y; p.rot = snap.transform.rot;
            this.snapTarget = snap.to;
          } else {
            const g = gridSnapPoint({ x: p.x, y: p.y }, this.scene.grid);
            p.x = g.x; p.y = g.y;
          }
        } else if (p && p.kind === "module" && this.scene.connectorSnap) {
          const snap = snapByLocalConns(moduleLocalConns(p), p, this.freeConns, this.tolWorld(16));
          if (snap) { p.x = snap.transform.x; p.y = snap.transform.y; p.rot = snap.transform.rot; this.snapTarget = snap.to; }
          else { const g = gridSnapPoint({ x: p.x, y: p.y }, this.scene.grid); p.x = g.x; p.y = g.y; }
        } else if (p && (p.kind === "table" || p.kind === "text" || p.kind === "elevation") && p.x != null) {
          const g = gridSnapPoint({ x: p.x, y: p.y }, this.scene.grid);
          p.x = g.x; p.y = g.y;
        }
      }
      this.requestRender();
    }
  }

  selectUp() {
    if (!this.drag) return;
    if (this.drag.mode === "marquee") {
      const box = normBox(this.drag.start, this.rubber.b);
      const ids = hitBox(this.scene, box);
      this.selection = new Set(ids);
      this.rubber = null; this.renderInspector(); this.requestRender();
    } else if (this.drag.moved && this.drag.pre) {
      this.undoStack.push(this.drag.pre); this.redoStack = []; this.snapTarget = null; this.changed();
    } else {
      this.snapTarget = null; this.requestRender();
    }
  }

  flexNodeAt(piece, world) {
    const tol = this.tolWorld(9);
    const verts = piece.nodes || piece.points || [];
    for (let i = 0; i < verts.length; i++) {
      if (G.dist(verts[i], world) <= tol) return i;
    }
    return -1;
  }

  // ---- place tool ----------------------------------------------------------
  placeDown(world) {
    if (!this.ghost) return;
    this.placeMove(world); // ensure pose is current
    const placed = { ...this.ghost, id: uid("t") };
    this.mutate(() => this.scene.pieces.push(placed));
    // keep laying; next ghost continues from same part
    this.makeGhost();
    this.requestRender();
  }

  placeMove(world) {
    if (!this.ghost) return;
    this.ghost.rot = this.placeRot;
    this.ghost.mirror = this.placeMirror;
    this.ghost.x = world.x; this.ghost.y = world.y;
    this.snapTarget = null;
    if (this.scene.connectorSnap) {
      const snap = snapTrackPiece(this.ghost, this.freeConns, this.tolWorld(16));
      if (snap) {
        this.ghost.x = snap.transform.x; this.ghost.y = snap.transform.y; this.ghost.rot = snap.transform.rot;
        this.snapTarget = snap.to;
      } else {
        const g = gridSnapPoint(world, this.scene.grid);
        this.ghost.x = g.x; this.ghost.y = g.y;
      }
    } else {
      const g = gridSnapPoint(world, this.scene.grid);
      this.ghost.x = g.x; this.ghost.y = g.y;
    }
    this.requestRender();
  }

  // ---- flex tool -----------------------------------------------------------
  flexDown(world) {
    let p = gridSnapPoint(world, this.scene.grid);
    const snap = snapPointToConnector(world, this.freeConns, this.tolWorld(14));
    if (snap) p = { x: snap.x, y: snap.y };
    this.flexNodes.push(p);
    this.setHint(`Flex: ${this.flexNodes.length} point(s) · double-click to finish`);
    this.requestRender();
  }

  finishFlex() {
    if (this.flexNodes.length >= 2) {
      const partId = this.selectedPartId && getPart(this.selectedPartId)?.type === "flex" ? this.selectedPartId : this.firstFlexPart();
      const nodes = [...this.flexNodes];
      this.mutate(() => this.scene.pieces.push(makeFlex(partId, nodes)));
    }
    this.flexNodes = [];
    this.setHint(this.defaultHint());
    this.requestRender();
  }

  firstFlexPart() {
    for (const sys of (window.__lib?.systems || [])) for (const p of sys.parts) if (p.type === "flex") return p.id;
    return this.selectedPartId;
  }

  // ---- table tool ----------------------------------------------------------
  // Drag = rectangle. A plain click starts an arbitrary polygon (add corners,
  // double-click / Enter to finish).
  tableDown(world) {
    const p = gridSnapPoint(world, this.scene.grid);
    if (this.tablePoints.length) {
      this.tablePoints.push(p);
      this.setHint(`Benchwork: ${this.tablePoints.length} corner(s) · double-click to finish`);
      this.requestRender();
      return;
    }
    this.rubber = { kind: "rect", a: p, b: p };
    this.drag = { mode: "table", start: p, moved: false };
  }
  tableUp() {
    if (!this.drag || this.drag.mode !== "table") return;
    const moved = this.drag.moved, start = this.drag.start;
    this.drag = null;
    if (moved) {
      const box = normBox(this.rubber.a, this.rubber.b);
      const w = box.maxx - box.minx, h = box.maxy - box.miny;
      this.rubber = null;
      if (w > 5 && h > 5) this.mutate(() => this.scene.pieces.push(makeTable(box.minx, box.miny, w, h)));
    } else {
      // no drag → begin an arbitrary-polygon benchwork with this first corner
      this.rubber = null;
      this.tablePoints = [start];
      this.setHint("Benchwork: 1 corner · click to add corners, double-click to finish");
    }
    this.requestRender();
  }
  finishTablePolygon() {
    if (this.tablePoints.length >= 3) { const pts = [...this.tablePoints]; this.mutate(() => this.scene.pieces.push(makeTablePoly(pts))); }
    this.tablePoints = []; this.setHint(this.defaultHint()); this.requestRender();
  }

  // ---- room tool -----------------------------------------------------------
  roomDown(world) { this.roomPoints.push(gridSnapPoint(world, this.scene.grid)); this.setHint(`Room: ${this.roomPoints.length} corner(s) · double-click to close`); this.requestRender(); }
  finishRoom() {
    if (this.roomPoints.length >= 3) { const pts = [...this.roomPoints]; this.mutate(() => this.scene.pieces.push(makeRoom(pts))); }
    this.roomPoints = []; this.setHint(this.defaultHint()); this.requestRender();
  }

  // ---- scenery area tool ---------------------------------------------------
  areaDown(world) { this.areaPoints.push(gridSnapPoint(world, this.scene.grid)); this.setHint(`Scenery: ${this.areaPoints.length} corner(s) · double-click to fill`); this.requestRender(); }
  finishArea() {
    if (this.areaPoints.length >= 3) { const pts = [...this.areaPoints]; const mat = this.areaMaterial; this.mutate(() => this.scene.pieces.push(makeArea(pts, mat))); }
    this.areaPoints = []; this.setHint(this.defaultHint()); this.requestRender();
  }
  setAreaMaterial(m) { this.areaMaterial = m; this.setHint(this.defaultHint()); this.renderInspector(); }
  setRoadStyle(s) { this.roadStyle = s; this.renderInspector(); }

  // ---- road tool -----------------------------------------------------------
  roadPathDown(world) { this.roadNodes.push(gridSnapPoint(world, this.scene.grid)); this.setHint(`Road: ${this.roadNodes.length} point(s) · double-click to finish`); this.requestRender(); }
  finishRoadPath() {
    if (this.roadNodes.length >= 2) {
      const nodes = [...this.roadNodes];
      const width = Math.max(30, 7300 / scaleRatio(this.scene.scaleId));
      const road = makeRoad(nodes, width, this.roadStyle);
      this.mutate(() => this.scene.pieces.push(road));
    }
    this.roadNodes = []; this.setHint(this.defaultHint()); this.requestRender();
  }

  // ---- building tool -------------------------------------------------------
  structureDown(world) { const p = gridSnapPoint(world, this.scene.grid); this.rubber = { kind: "rect", a: p, b: p }; this.drag = { mode: "structure" }; }
  structureUp() {
    if (!this.rubber) return;
    const box = normBox(this.rubber.a, this.rubber.b);
    const w = box.maxx - box.minx, h = box.maxy - box.miny;
    this.rubber = null;
    if (w > 3 && h > 3) { const b = makeStructure(box.minx, box.miny, w, h); this.mutate(() => this.scene.pieces.push(b)); this.selection = new Set([b.id]); this.setTool("select"); }
    this.requestRender();
  }

  // ---- text tool -----------------------------------------------------------
  textDown(world) {
    const text = window.prompt("Label text:", "New label");
    if (text == null || text === "") return;
    const g = gridSnapPoint(world, this.scene.grid);
    const t = makeText(g.x, g.y, text, 300);
    this.mutate(() => this.scene.pieces.push(t));
    this.selection = new Set([t.id]);
    this.setTool("select");
  }

  // ---- elevation markers ---------------------------------------------------
  nearestConnector(world, tol) {
    let best = null;
    for (const p of this.scene.pieces) {
      if (p.kind !== "track" && p.kind !== "flex") continue;
      for (const c of worldConnectors(p)) {
        const d = Math.hypot(c.x - world.x, c.y - world.y);
        if (d <= tol && (!best || d < best.d)) best = { d, c };
      }
    }
    return best ? best.c : null;
  }
  elevationDown(world) {
    let p = gridSnapPoint(world, this.scene.grid);
    const c = this.nearestConnector(world, this.tolWorld(14));
    if (c) p = { x: c.x, y: c.y };
    const m = makeElevation(p.x, p.y, 0);
    this.mutate(() => this.scene.pieces.push(m));
    this.selection = new Set([m.id]); this.setTool("select");
  }

  // ---- measure tool --------------------------------------------------------
  measureDown(world) {
    if (!this.measure || this.measure.done) { this.measure = { a: world, b: world, done: false, label: "0" }; }
    else { this.measure.b = world; this.measure.done = true; this.measure.label = this.lenLabel(this.measure.a, this.measure.b); }
    this.requestRender();
  }
  lenLabel(a, b) { return formatLength(G.dist(a, b), this.scene.units, scaleRatio(this.scene.scaleId)); }

  // Append a track piece, auto-snapped to the last open track end. Returns the
  // new piece. Used for quick chaining and by the automated tests.
  appendChain(partId, mirror = false) {
    const ghost = makeTrack(partId, 0, 0, 0, mirror);
    this.recomputeFree();
    let target = null;
    const lastTrack = [...this.scene.pieces].reverse().find((p) => p.kind === "track");
    if (lastTrack) {
      const free = worldConnectors(lastTrack).filter((c) =>
        this.freeConns.some((f) => f.pieceId === lastTrack.id && f.idx === c.idx));
      target = free[free.length - 1] || null;
    }
    if (target) {
      const tr = alignTransform(ghost, 0, target);
      if (tr) { ghost.x = tr.x; ghost.y = tr.y; ghost.rot = tr.rot; ghost.mirror = tr.mirror; }
    }
    const piece = { ...ghost };
    this.mutate(() => this.scene.pieces.push(piece));
    return piece;
  }

  // Bridge nearby, facing free track ends with an exact flex piece. Great for
  // closing a loop or a passing siding. Returns the number of gaps closed.
  closeGaps(maxGapMm = 1200) {
    this.recomputeFree();
    const conns = this.freeConns.slice();
    const used = new Set();
    const joins = [];
    for (let i = 0; i < conns.length; i++) {
      if (used.has(i)) continue;
      const a = conns[i];
      let best = null;
      for (let j = i + 1; j < conns.length; j++) {
        if (used.has(j)) continue;
        const b = conns[j];
        if (a.pieceId === b.pieceId) continue;
        const D = Math.hypot(b.x - a.x, b.y - a.y);
        if (D > maxGapMm || D < 0.5) continue;
        const va = G.dir(a.a), vb = G.dir(b.a);        // outward directions
        const toB = { x: (b.x - a.x) / D, y: (b.y - a.y) / D };
        // ends must face each other: A points toward B, B points toward A
        if (G.dot(va, toB) < 0.15) continue;
        if (G.dot(vb, { x: -toB.x, y: -toB.y }) < 0.15) continue;
        if (!best || D < best.D) best = { j, b, D, va, vb };
      }
      if (best) {
        used.add(i); used.add(best.j);
        joins.push({ a, b: best.b, va: best.va, vb: best.vb, D: best.D });
      }
    }
    if (!joins.length) return 0;
    const flexId = this.firstFlexPart();
    this.mutate(() => {
      for (const jn of joins) {
        const d = Math.max(jn.D / 3, 8);
        const nodes = [
          { x: jn.a.x, y: jn.a.y },
          { x: jn.a.x + jn.va.x * d, y: jn.a.y + jn.va.y * d },
          { x: jn.b.x + jn.vb.x * d, y: jn.b.y + jn.vb.y * d },
          { x: jn.b.x, y: jn.b.y },
        ];
        const flex = makeFlex(flexId, nodes);
        const srcPart = getPart(findPiece(this.scene, jn.a.pieceId)?.partId);
        if (srcPart) flex.gauge_mm = srcPart.gauge_mm;
        this.scene.pieces.push(flex);
      }
    });
    return joins.length;
  }

  // ---- misc actions --------------------------------------------------------
  deleteSelection() {
    if (!this.selection.size) return;
    const ids = new Set(this.selection);
    this.mutate(() => { this.scene.pieces = this.scene.pieces.filter((p) => !ids.has(p.id)); });
    this.selection.clear(); this.renderInspector();
  }

  duplicatePiece(p) {
    const copy = JSON.parse(JSON.stringify(p));
    copy.id = uid("c");
    const off = this.scene.grid.spacingMm || 25;
    if (copy.x != null) { copy.x += off; copy.y += off; }
    if (copy.nodes) copy.nodes = copy.nodes.map((n) => ({ x: n.x + off, y: n.y + off }));
    if (copy.points) copy.points = copy.points.map((n) => ({ x: n.x + off, y: n.y + off }));
    this.mutate(() => this.scene.pieces.push(copy));
    this.selection = new Set([copy.id]); this.renderInspector();
  }

  selectAll() { this.selection = new Set(this.scene.pieces.map((p) => p.id)); this.setTool("select"); this.renderInspector(); this.requestRender(); }

  newLayout() {
    if (this.scene.pieces.length && !window.confirm("Start a new layout? Unsaved work in this tab will be lost.")) return;
    this.undoStack.push(this.clone()); this.redoStack = [];
    this.scene = newScene(); this.selection.clear();
    this.changed(); this.fitView(); if (this._redrawLibrary) this._redrawLibrary();
  }

  loadExample(id) {
    const scene = buildExample(id);
    if (!scene) return;
    if (this.scene.pieces.length && !window.confirm("Load this example? Unsaved work in this tab will be lost.")) return;
    this.undoStack.push(this.clone()); this.redoStack = [];
    this.scene = scene; this.selection.clear();
    this.changed(); this.fitView();
    if (this._redrawLibrary) this._redrawLibrary();
  }

  async openProject() {
    const file = await IO.pickFile();
    if (!file) return;
    try {
      const scene = IO.deserialize(file.text);
      this.undoStack.push(this.clone()); this.redoStack = [];
      this.scene = scene; this.selection.clear();
      this.changed(); this.fitView(); if (this._redrawLibrary) this._redrawLibrary();
    } catch (err) { window.alert("Could not open file: " + err.message); }
  }

  async doExport(kind) {
    try {
      if (kind === "svg" || kind === "svggrid") {
        const svg = exportSVG(this.scene, { includeGrid: kind === "svggrid", title: this.scene.meta.title });
        IO.downloadText(svg, safeName(this.scene) + ".svg", "image/svg+xml");
      } else {
        const px = kind === "png2x" ? 6 : 3;
        const blob = await exportPNG(this.scene, { pxPerMm: px });
        IO.downloadBlob(blob, safeName(this.scene) + ".png");
      }
    } catch (err) { window.alert("Export failed: " + err.message); }
  }

  // ---- camera --------------------------------------------------------------
  onWheel(e) {
    e.preventDefault();
    const scr = this.eventScreen(e);
    const factor = e.deltaY < 0 ? 1.12 : 0.893;
    Cam.zoomAt(this.cam, scr, factor);
    this.requestRender();
  }
  zoomStep(f) { Cam.zoomAt(this.cam, { x: this.w / 2, y: this.h / 2 }, f); this.requestRender(); }

  fitView() {
    const box = this.contentBox();
    Cam.fitBox(this.cam, box, this.w || 800, this.h || 600, 0.14);
    this.requestRender();
  }
  contentBox() {
    let b = { minx: Infinity, miny: Infinity, maxx: -Infinity, maxy: -Infinity };
    const grow = (x, y) => { b.minx = Math.min(b.minx, x); b.miny = Math.min(b.miny, y); b.maxx = Math.max(b.maxx, x); b.maxy = Math.max(b.maxy, y); };
    for (const p of this.scene.pieces) {
      if (p.kind === "track") for (const c of worldConnectors(p)) grow(c.x, c.y);
      else if (p.kind === "flex") for (const n of p.nodes) grow(n.x, n.y);
      else if (p.kind === "table" && p.points) for (const n of p.points) grow(n.x, n.y);
      else if (p.kind === "table" || p.kind === "structure") { grow(p.x, p.y); grow(p.x + p.w, p.y + p.h); }
      else if (p.kind === "room" || p.kind === "area") for (const n of p.points) grow(n.x, n.y);
      else if (p.kind === "road") for (const n of p.nodes) grow(n.x, n.y);
      else if (p.kind === "module") for (const c of moduleFootprint(p)) grow(c.x, c.y);
      else if (p.kind === "text" || p.kind === "elevation") grow(p.x, p.y);
    }
    if (!isFinite(b.minx)) b = { minx: -300, miny: -200, maxx: 1200, maxy: 800 };
    return b;
  }

  updateCoords(world) {
    const ratio = scaleRatio(this.scene.scaleId);
    document.getElementById("statusCoords").textContent =
      `${formatLength(world.x, this.scene.units, ratio)}, ${formatLength(world.y, this.scene.units, ratio)}`;
    const poly = this.activeDrawPoly();
    if (poly && poly.length) {
      const last = poly[poly.length - 1];
      const seg = G.dist(last, world);
      const total = G.polylineLength([...poly, world]);
      document.getElementById("statusLen").textContent =
        `◺ ${formatLength(seg, this.scene.units, ratio)}  ·  Σ ${formatLength(total, this.scene.units, ratio)}`;
      return;
    }
    if (this.selection.size === 1) {
      const p = findPiece(this.scene, [...this.selection][0]);
      if (p && (p.kind === "track" || p.kind === "flex"))
        document.getElementById("statusLen").textContent = "▬ " + formatLength(pieceLength(p), this.scene.units, ratio);
      else document.getElementById("statusLen").textContent = "";
    } else if (this.measure && this.measure.label) {
      document.getElementById("statusLen").textContent = "↔ " + this.measure.label;
    } else document.getElementById("statusLen").textContent = "";
  }

  // ---- keyboard ------------------------------------------------------------
  onKey(e) {
    const k = e.key.toLowerCase();
    const inField = e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
    // Escape and undo/redo always work — even while a field is focused (blur it
    // first so the change you're undoing is the layout, not the text box).
    if (k === "escape") { if (inField) e.target.blur(); this.onEscape(); return; }
    if ((e.ctrlKey || e.metaKey) && (k === "z" || k === "y")) {
      if (inField) e.target.blur();
      e.preventDefault();
      if (k === "y" || (k === "z" && e.shiftKey)) this.redo(); else this.undo();
      return;
    }
    if (inField) return;
    if (e.code === "Space") { this._space = true; return; }
    if ((e.ctrlKey || e.metaKey)) {
      if (k === "a") { e.preventDefault(); this.selectAll(); return; }
      if (k === "s") { e.preventDefault(); IO.downloadProject(this.scene); return; }
      if (k === "d") { e.preventDefault(); const p = this.selection.size === 1 ? findPiece(this.scene, [...this.selection][0]) : null; if (p) this.duplicatePiece(p); return; }
      return;
    }
    switch (k) {
      case "v": this.setTool("select"); break;
      case "b": this.setTool("place"); break;
      case "f": this.setTool("flex"); break;
      case "t": this.setTool("table"); break;
      case "r": if (this.tool === "place" || this.tool === "placemod" || this.tool === "select") this.rotateContext(e.shiftKey ? -15 : 15); else this.setTool("room"); break;
      case "s": this.setTool("area"); break;
      case "o": this.setTool("road"); break;
      case "g": this.setTool("structure"); break;
      case "x": this.setTool("text"); break;
      case "h": this.setTool("elevation"); break;
      case "d": this.setTool("measure"); break;
      case "m": this.mirrorContext(); break;
      case "[": this.rotateContext(-15); break;
      case "]": this.rotateContext(15); break;
      case "0": this.fitView(); break;
      case "delete": case "backspace": e.preventDefault(); this.deleteSelection(); break;
      case "enter": if (this.tool === "flex") this.finishFlex(); else if (this.tool === "room") this.finishRoom(); else if (this.tool === "area") this.finishArea(); else if (this.tool === "road") this.finishRoadPath(); else if (this.tool === "table") this.finishTablePolygon(); break;
      case "escape": this.onEscape(); break;
    }
  }

  rotateContext(step) {
    if (this.tool === "placemod") { this.placeRot = (this.placeRot + step) % 360; this.placemodMove(this.cursorWorld); }
    else if (this.tool === "place") { this.placeRot = (this.placeRot + step) % 360; this.placeMove(this.cursorWorld); }
    else if (this.selection.size) {
      this.mutate(() => { for (const id of this.selection) { const p = findPiece(this.scene, id); if (p && p.rot != null) p.rot = (p.rot + step) % 360; } });
    }
  }
  mirrorContext() {
    if (this.tool === "place") { this.placeMirror = !this.placeMirror; this.placeMove(this.cursorWorld); }
    else if (this.selection.size) {
      this.mutate(() => { for (const id of this.selection) { const p = findPiece(this.scene, id); if (p && p.kind === "track") p.mirror = !p.mirror; } });
    }
  }
  onEscape() {
    // Cancel an in-progress drag/move, restoring the pre-drag state.
    if (this.drag) {
      if (this.drag.pre) { this.scene = this.drag.pre; }
      this.drag = null; this.rubber = null; this.snapTarget = null;
      this.changed(); return;
    }
    if (this.tool === "flex" && this.flexNodes.length) { this.flexNodes = []; this.requestRender(); return; }
    if (this.tool === "room" && this.roomPoints.length) { this.roomPoints = []; this.requestRender(); return; }
    if (this.tool === "area" && this.areaPoints.length) { this.areaPoints = []; this.requestRender(); return; }
    if (this.tool === "table" && this.tablePoints.length) { this.tablePoints = []; this.requestRender(); return; }
    if (this.tool === "road" && this.roadNodes.length) { this.roadNodes = []; this.requestRender(); return; }
    if (this.measure) { this.measure = null; this.requestRender(); return; }
    if (this.selection.size) { this.selection.clear(); this.renderInspector(); this.requestRender(); return; }
    this.setTool("select");
  }
}

// ---- helpers ---------------------------------------------------------------
function snapshotPos(p) {
  return { x: p.x, y: p.y, rot: p.rot, nodes: p.nodes ? p.nodes.map((n) => ({ ...n })) : null, points: p.points ? p.points.map((n) => ({ ...n })) : null };
}
function applyPos(p, orig, delta) {
  if (orig.nodes) { p.nodes = orig.nodes.map((n) => ({ x: n.x + delta.x, y: n.y + delta.y })); return; }
  if (orig.points) { p.points = orig.points.map((n) => ({ x: n.x + delta.x, y: n.y + delta.y })); return; }
  p.x = orig.x + delta.x; p.y = orig.y + delta.y;
}
function normBox(a, b) { return { minx: Math.min(a.x, b.x), miny: Math.min(a.y, b.y), maxx: Math.max(a.x, b.x), maxy: Math.max(a.y, b.y) }; }
function safeName(scene) { return (scene.meta.title || "layout").replace(/[^\w.-]+/g, "_"); }

// ---- boot ------------------------------------------------------------------
async function boot() {
  const data = await loadLibraries("data/libraries.json");
  window.__lib = data;
  window.app = new App();
  window.mrr = { exportSVG, exportPNG }; // handy for scripting & tests
}
boot().catch((err) => {
  document.body.innerHTML = `<div style="color:#fff;padding:40px;font-family:sans-serif">Failed to start: ${err.message}</div>`;
  console.error(err);
});
