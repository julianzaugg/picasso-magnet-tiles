// Flat piece pictures, shared by the page (SVG) and the PDF. Drawn in a 54 by 44 box.
import { PIECES } from "./pieces.js";

const disc = (x, y, r) =>
  `M${x - r} ${y}A${r} ${r} 0 1 1 ${x + r} ${y}A${r} ${r} 0 1 1 ${x - r} ${y}Z`;
const TUBES = {
  long: "M5 22L49 22",
  short: "M16 22L38 22",
  elbow: "M18 36L18 30A16 16 0 0 1 34 14L40 14",
  uturn: "M16 11L27 11A11 11 0 0 1 27 33L16 33",
  slope: "M5 12C28 12 26 32 49 32",
};

/** Layers to paint in order: {d, fill?, stroke?, width?}. A fill is "tint", "solid" or "paper". */
export function iconLayers(t) {
  const { kind, poly, hole } = PIECES[t];
  if (kind === "panel") {
    const s = t === "large" ? 17 : t === "tall" ? 19 : 26;
    const mid = (k) =>
      (Math.min(...poly.map((p) => p[k])) + Math.max(...poly.map((p) => p[k]))) / 2;
    const at = ([x, y]) =>
      `${(27 + (x - mid(0)) * s).toFixed(2)} ${(22 - (y - mid(1)) * s).toFixed(2)}`;
    const out = [{ d: `M${poly.map(at).join("L")}Z`, fill: "tint", stroke: true, width: 4 }];
    if (hole) out.push({ d: disc(27, 22, 7.5), fill: "paper", stroke: true, width: 2.5 });
    return out;
  }
  if (t === "funnel") {
    return [
      { d: disc(21, 21, 15), fill: "tint", stroke: true, width: 3 },
      { d: disc(21, 21, 4), fill: "paper" },
      { d: "M22 34L50 34", stroke: true, width: 8 },
    ];
  }
  return [{ d: TUBES[t], stroke: true, width: 12 }];
}

export function icon(t, colour = "#7d86b5") {
  const fills = { tint: `${colour}73`, paper: "var(--bg)" };
  const paths = iconLayers(t).map((l) =>
    `<path d="${l.d}" fill="${fills[l.fill] ?? "none"}" stroke="${
      l.stroke ? colour : "none"
    }" stroke-width="${l.width ?? 0}" stroke-linejoin="round"/>`
  );
  return `<svg viewBox="0 0 54 44" aria-hidden="true">${paths.join("")}</svg>`;
}
