// Design files: readable JSON, checked value by value when opened.
import { COLOURS, comesInHalves, PIECES, STYLES } from "./pieces.js";

const FORMAT = "magnet-tiles";

export function encodeDesign(name, pieces) {
  const rows = pieces.map((p) => `    ${JSON.stringify(p)}`).join(",\n");
  return `{\n  "format": "${FORMAT}",\n  "version": 1,\n  "name": ${
    JSON.stringify(name)
  },\n  "pieces": [\n${rows}\n  ]\n}\n`;
}

const numbers = (a, n) =>
  Array.isArray(a) && a.length === n && a.every((x) => Number.isFinite(x) && Math.abs(x) < 1000);

/** Extra details some kinds of piece carry: {name: test}. */
function details(t) {
  const flag = (x) => typeof x === "boolean";
  const upTo = (n) => (x) => Number.isInteger(x) && x >= 0 && x < n;
  if (comesInHalves(t)) return { full: flag };
  if (t === "window") return { style: upTo(STYLES) };
  if (t === "door") return { style: upTo(STYLES), open: upTo(3), right: flag };
  return {};
}

export function decodeDesign(text) {
  const o = JSON.parse(text);
  if (o.format !== FORMAT || o.version !== 1 || !Array.isArray(o.pieces)) {
    throw new Error("not a design file");
  }
  if (!o.pieces.length || o.pieces.length > 2000) throw new Error("unexpected number of pieces");
  const pieces = o.pieces.map((row) => {
    const { t, c, p, q } = row;
    const ok = Object.hasOwn(PIECES, t) && Object.hasOwn(COLOURS, c) && numbers(p, 3) &&
      numbers(q, 4) &&
      Math.abs(Math.hypot(...q) - 1) < 0.01;
    if (!ok) throw new Error("unreadable piece");
    const piece = { t, c, p, q };
    for (const [k, fine] of Object.entries(details(t))) {
      if (row[k] === undefined) continue;
      if (!fine(row[k])) throw new Error("unreadable piece");
      piece[k] = row[k];
    }
    return piece;
  });
  return { name: String(o.name || "My build").slice(0, 40), pieces };
}
