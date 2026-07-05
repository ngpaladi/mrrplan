// io.js — project save/load (JSON), localStorage autosave, file download.

const AUTOSAVE_KEY = "mrrplan.autosave.v1";
const FORMAT = "mrrplan-project";
const FORMAT_VERSION = 1;

export function serialize(scene) {
  return JSON.stringify({ format: FORMAT, version: FORMAT_VERSION, scene }, null, 1);
}

export function deserialize(text) {
  const data = JSON.parse(text);
  if (data.format !== FORMAT) throw new Error("Not a Model Railroad Planner project file.");
  return data.scene;
}

export function downloadProject(scene, filename) {
  const name = (filename || scene.meta.title || "layout").replace(/[^\w.-]+/g, "_");
  downloadBlob(new Blob([serialize(scene)], { type: "application/json" }), `${name}.mrrplan.json`);
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 100);
}

export function downloadText(text, filename, mime = "text/plain") {
  downloadBlob(new Blob([text], { type: mime }), filename);
}

export function autosave(scene) {
  try { localStorage.setItem(AUTOSAVE_KEY, serialize(scene)); } catch (e) { /* quota */ }
}

export function loadAutosave() {
  try {
    const t = localStorage.getItem(AUTOSAVE_KEY);
    return t ? deserialize(t) : null;
  } catch (e) { return null; }
}

export function pickFile(accept = ".json,.mrrplan.json,application/json") {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file"; input.accept = accept;
    input.onchange = () => {
      const file = input.files[0];
      if (!file) return resolve(null);
      const reader = new FileReader();
      reader.onload = () => resolve({ name: file.name, text: reader.result });
      reader.readAsText(file);
    };
    input.click();
  });
}
