// Piece catalogue and box contents. One unit is one small tile edge (3 inches).

export const TALL = 5.5 / 3; // height of the tall triangle
const EQ = Math.sqrt(3) / 2;
export const OPENING = 0.41; // half the width of the opening in a clear frame tile
export const LEAF = OPENING - 0.005; // width of one door
export const STYLES = 6; // different patterns of window, and of door

export const COLOURS = {
  red: "#e5262b",
  orange: "#ff7a1a",
  yellow: "#ffcc00",
  green: "#12a150",
  sky: "#22aee6",
  blue: "#2143c7",
  purple: "#7a35b8",
  pink: "#f0559f",
  clear: "#dfe9f2", // window frame tiles only
};
export const COLOUR_NAMES = Object.keys(COLOURS).filter((c) => c !== "clear");
export const colourName = (c) => (c === "sky" ? "light blue" : c);

const square = (h) => [[-h, -h], [h, -h], [h, h], [-h, h]];

// Panels lie in their local XY plane, counter-clockwise, normal +Z.
// Inserts clip into the opening of a clear tile: a window fills it, a door is one hinged leaf.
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
  frame: {
    name: "Clear frame tile",
    kind: "panel",
    poly: square(0.5),
    area: 0.5,
    opening: OPENING,
    colour: "clear",
  },
  window: { name: "Window", kind: "insert", poly: square(OPENING), area: 0.3 },
  door: {
    name: "Door",
    kind: "insert",
    poly: [[0, -OPENING], [LEAF, -OPENING], [LEAF, OPENING], [0, OPENING]],
    area: 0.15,
  },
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
    name: "Slope half",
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
  pt30: {
    name: "Windows and Doors, 30 pieces (PT30)",
    contents: { frame: 12, window: 6, door: 12 },
  },
};

export function boxTotals(enabled = Object.keys(BOXES)) {
  const out = Object.fromEntries(TYPES.map((t) => [t, 0]));
  for (const b of enabled) {
    for (const [t, n] of Object.entries(BOXES[b].contents)) out[t] += n;
  }
  return out;
}

/** A stock that never runs out. */
export const ENDLESS = Object.fromEntries(TYPES.map((t) => [t, Infinity]));

/** Straight pipes standing on end, like support columns. */
export function standsUp({ t, q }) {
  return (t === "long" || t === "short") && Math.abs(q[0] * q[1] + q[2] * q[3]) > 0.35;
}

/** Pipes moulded as halves, which can be used singly as an open gutter or paired into a tube. */
export const HALVES = ["long", "short", "elbow", "uturn", "slope"];
export const comesInHalves = (t) => HALVES.includes(t);

/**
 * Is this pipe two halves making a closed tube? Pieces say so with `full`. Without it (ready-made
 * designs and older files), slopes and pipes lying flat are single halves and everything else is a pair.
 */
export function isFull(piece) {
  if (!comesInHalves(piece.t)) return false;
  return piece.full ?? (piece.t === "elbow" || piece.t === "uturn" || standsUp(piece));
}

/** How many moulded parts a placed piece takes out of the box. */
export const parts = (piece) => (isFull(piece) ? 2 : 1);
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
