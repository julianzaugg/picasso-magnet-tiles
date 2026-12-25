// Piece catalogue and box contents. One unit is one small tile edge (3 inches).

export const TALL = 5.5 / 3; // height of the tall triangle
const EQ = Math.sqrt(3) / 2;

export const COLOURS = {
  red: "#e5262b",
  orange: "#ff7a1a",
  yellow: "#ffcc00",
  green: "#12a150",
  sky: "#22aee6",
  blue: "#2143c7",
  purple: "#7a35b8",
  pink: "#f0559f",
};
export const COLOUR_NAMES = Object.keys(COLOURS);
export const colourName = (c) => (c === "sky" ? "light blue" : c);

const square = (h) => [[-h, -h], [h, -h], [h, h], [-h, h]];

// Panels lie in their local XY plane, counter-clockwise, normal +Z.
// Tubes carry two ports: a position and the direction pointing out of the tube.
export const PIECES = {
  square: { name: "Small square", kind: "panel", poly: square(0.5), area: 1 },
  large: { name: "Large square", kind: "panel", poly: square(1), area: 4 },
  tri: {
    name: "Small triangle",
    kind: "panel",
    poly: [[-0.5, 0], [0.5, 0], [0, EQ]],
    area: EQ / 2,
  },
  right: { name: "Right triangle", kind: "panel", poly: [[0, 0], [1, 0], [0, 1]], area: 0.5 },
  tall: {
    name: "Tall triangle",
    kind: "panel",
    poly: [[-0.5, 0], [0.5, 0], [0, TALL]],
    area: TALL / 2,
  },
  ring: { name: "Ring tile", kind: "panel", poly: square(0.5), area: 0.7, hole: 0.24 },
  long: {
    name: "Long half pipe",
    kind: "tube",
    ports: [{ p: [-1, 0, 0], d: [-1, 0, 0] }, { p: [1, 0, 0], d: [1, 0, 0] }],
    mass: 1,
  },
  short: {
    name: "Short half pipe",
    kind: "tube",
    ports: [{ p: [-0.5, 0, 0], d: [-1, 0, 0] }, { p: [0.5, 0, 0], d: [1, 0, 0] }],
    mass: 0.5,
  },
  elbow: {
    name: "Bend half",
    kind: "tube",
    ports: [{ p: [0, 0.5, 0], d: [0, 1, 0] }, { p: [0.5, 0, 0], d: [1, 0, 0] }],
    mass: 0.5,
  },
  uturn: {
    name: "U-turn half",
    kind: "tube",
    ports: [{ p: [0, -0.5, 0], d: [-1, 0, 0] }, { p: [0, 0.5, 0], d: [-1, 0, 0] }],
    mass: 0.8,
  },
  slope: {
    name: "Slope",
    kind: "tube",
    ports: [{ p: [-1, 0.5, 0], d: [-1, 0, 0] }, { p: [1, -0.5, 0], d: [1, 0, 0] }],
    mass: 1,
  },
  funnel: {
    name: "Funnel",
    kind: "tube",
    ports: [{ p: [1.5, 0.5, 0], d: [1, 0, 0] }, { p: [0, 0, 0], d: [0, -1, 0] }],
    mass: 1.6,
  },
};
export const TYPES = Object.keys(PIECES);

export const BOXES = {
  pt100: {
    name: "Magnetic Tiles, 100 pieces (PT100)",
    contents: { square: 46, large: 8, tri: 20, right: 12, tall: 14 },
  },
  ptg100: {
    name: "Marble Run, 100 pieces (PTG100)",
    contents: {
      ring: 34,
      square: 1,
      tri: 4,
      long: 20,
      short: 8,
      elbow: 16,
      uturn: 6,
      slope: 3,
      funnel: 3,
    },
    marbles: 5,
  },
};

export function boxTotals(enabled = ["pt100", "ptg100"]) {
  const out = Object.fromEntries(TYPES.map((t) => [t, 0]));
  for (const b of enabled) {
    for (const [t, n] of Object.entries(BOXES[b].contents)) out[t] += n;
  }
  return out;
}

/** Straight pipes standing on end, like support columns. */
export function standsUp({ t, q }) {
  return (t === "long" || t === "short") && Math.abs(q[0] * q[1] + q[2] * q[3]) > 0.35;
}

/**
 * How many moulded parts a placed piece takes. Pipes come as halves: columns, bends and U-turns
 * pair two up, held by the ring tiles at their ends, while a pipe lying flat is a single half used as an open gutter.
 */
export function parts(piece) {
  return piece.t === "elbow" || piece.t === "uturn" || standsUp(piece) ? 2 : 1;
}
export const countParts = (pieces) => pieces.reduce((n, p) => n + parts(p), 0);

export function countPieces(pieces) {
  const out = Object.fromEntries(TYPES.map((t) => [t, 0]));
  for (const p of pieces) out[p.t] += parts(p);
  return out;
}

/** Piece types that need more than is available: {type: shortfall}. */
export function shortfall(pieces, stock) {
  const used = countPieces(pieces);
  const out = {};
  for (const t of TYPES) if (used[t] > (stock[t] ?? 0)) out[t] = used[t] - (stock[t] ?? 0);
  return out;
}
