// camera.js — pan/zoom mapping between world (mm) and screen (px).
// screen = (world - offset) * zoom   ;   world = screen / zoom + offset

export function makeCamera() {
  return { x: -100, y: -100, zoom: 0.35 }; // x,y = world coord at screen (0,0)
}

export function toScreen(cam, p) {
  return { x: (p.x - cam.x) * cam.zoom, y: (p.y - cam.y) * cam.zoom };
}

export function toWorld(cam, p) {
  return { x: p.x / cam.zoom + cam.x, y: p.y / cam.zoom + cam.y };
}

// Zoom keeping the world point under `pivot` (screen px) fixed.
export function zoomAt(cam, pivot, factor, min = 0.02, max = 8) {
  const before = toWorld(cam, pivot);
  cam.zoom = Math.max(min, Math.min(max, cam.zoom * factor));
  const after = toWorld(cam, pivot);
  cam.x += before.x - after.x;
  cam.y += before.y - after.y;
}

export function panBy(cam, dxPx, dyPx) {
  cam.x -= dxPx / cam.zoom;
  cam.y -= dyPx / cam.zoom;
}

// Fit a world bbox into the viewport with padding.
export function fitBox(cam, box, wPx, hPx, pad = 0.12) {
  const bw = Math.max(1, box.maxx - box.minx);
  const bh = Math.max(1, box.maxy - box.miny);
  const zx = (wPx * (1 - pad)) / bw;
  const zy = (hPx * (1 - pad)) / bh;
  cam.zoom = Math.max(0.02, Math.min(8, Math.min(zx, zy)));
  const cx = (box.minx + box.maxx) / 2;
  const cy = (box.miny + box.maxy) / 2;
  cam.x = cx - wPx / 2 / cam.zoom;
  cam.y = cy - hPx / 2 / cam.zoom;
}
