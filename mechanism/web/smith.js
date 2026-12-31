// Works out how bent and torn metal looks, off the main thread and a little ahead of the moment it is shown.
import { Machine } from './machine.js';
const side = [null, null];
onmessage = ({ data: d }) => {
  if (d.model) {
    d.model.byId = Object.fromEntries(d.model.parts.map((p) => [p.id, p]));
    side[d.side] = { id: d.id, m: new Machine(d.model, '#888888', null, d.side + 1, null, d.detail) };
    return;
  }
  const s = side[d.side];
  if (!s || s.id !== d.id) return;
  let g = null;
  try {
    g = s.m.build(s.m.model.parts[d.base], d.st);
  } catch (e) {
    console.warn(e);
  }
  const bufs = [];
  for (const x of [g?.main, g?.fast]) if (x) for (const k of ['position', 'normal', 'rest', 'wear', 'mat', 'index']) bufs.push(x[k].buffer);
  postMessage({ side: d.side, id: d.id, i: d.i, k: d.k, g }, bufs);
};
