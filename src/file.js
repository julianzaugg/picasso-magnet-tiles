// Design files: readable JSON, checked value by value when opened.
import { COLOURS, PIECES } from "./pieces.js";

const FORMAT = "magnet-tiles";

export function encodeDesign(name, pieces) {
  const rows = pieces.map((p) => `    ${JSON.stringify(p)}`).join(",\n");
  return `{\n  "format": "${FORMAT}",\n  "version": 1,\n  "name": ${
    JSON.stringify(name)
  },\n  "pieces": [\n${rows}\n  ]\n}\n`;
}

const numbers = (a, n) =>
  Array.isArray(a) && a.length === n && a.every((x) => Number.isFinite(x) && Math.abs(x) < 1000);

export function decodeDesign(text) {
  const o = JSON.parse(text);
  if (o.format !== FORMAT || o.version !== 1 || !Array.isArray(o.pieces)) {
    throw new Error("not a design file");
  }
  if (!o.pieces.length || o.pieces.length > 2000) throw new Error("unexpected number of pieces");
  const pieces = o.pieces.map(({ t, c, p, q }) => {
    const ok = Object.hasOwn(PIECES, t) && Object.hasOwn(COLOURS, c) && numbers(p, 3) &&
      numbers(q, 4) &&
      Math.abs(Math.hypot(...q) - 1) < 0.01;
    if (!ok) throw new Error("unreadable piece");
    return { t, c, p, q };
  });
  return { name: String(o.name || "My build").slice(0, 40), pieces };
}
