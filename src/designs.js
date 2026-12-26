// Hand-made designs for the ideas gallery.
import { world } from "./geometry.js";
import { Builder, v3 } from "./lattice.js";
import marble from "./marble-designs.js";

const last = (b, n = 1) => world(b.pieces.at(-n));

function cottage() {
  const b = new Builder();
  b.box(["ring", "square", "square", "square"], ["red", "yellow", "red", "yellow"], 0, 0, 0);
  b.pyramid("tri", ["blue", "sky"], 0, 1, 0);
  // Picket fence and a lawn.
  b.floor("square", "green", 0, 0, 1).floor("square", "green", 1, 0, 1).floor(
    "square",
    "green",
    1,
    0,
    0,
  );
  b.spike("tri", "pink", "z", 1, 0, 2).spike("tri", "orange", "x", 2, 0, 1).spike(
    "tri",
    "pink",
    "x",
    2,
    0,
    0,
  );
  return b.pieces;
}

function dollsHouse() {
  const b = new Builder();
  const window = (c, style, axis, x, y, z) =>
    b.wall("frame", "clear", axis, x, y, z).window(c, style);
  // Two storeys, three rooms wide and one deep. The back is left open to play inside.
  window("yellow", 0, "z", 0, 0, 1);
  b.wall("frame", "clear", "z", 1, 0, 1).doors("pink", 0, 1);
  window("orange", 3, "z", 2, 0, 1);
  window("sky", 1, "z", 0, 1, 1);
  b.wall("frame", "clear", "z", 1, 1, 1).doors("purple", 1, 1);
  window("green", 4, "z", 2, 1, 1);
  for (const [x, c] of [[0, "sky"], [1, "yellow"], [2, "sky"], [3, "yellow"]]) {
    b.wall("square", c, "x", x, 0, 0).wall("square", c === "sky" ? "yellow" : "sky", "x", x, 1, 0);
  }
  for (const x of [0, 1, 2]) {
    b.floor("square", "green", x, 0, 0).floor("square", "orange", x, 1, 0)
      .floor("square", "red", x, 2, 0);
  }
  // A path to the door, a balcony over it and a row of gables.
  b.floor("square", "pink", 1, 0, 1).floor("square", "blue", 1, 1, 1);
  b.spike("tri", "red", "z", 0, 2, 1).spike("tri", "orange", "z", 1, 2, 1)
    .spike("tri", "red", "z", 2, 2, 1);
  return b.pieces;
}

function rocket() {
  const b = new Builder();
  const cols = [["red", "red"], ["yellow", "yellow"], ["red", "red"]];
  cols.forEach((c, y) => {
    b.box(y === 1 ? "ring" : "square", c, 0, y, 0);
    if (y === 0) {
      const walls = b.pieces.slice(-4).map(world);
      walls.forEach((w) => b.join("right", "blue", w, 1, 0, 2));
    }
  });
  b.pyramid("tall", ["blue", "sky"], 0, 3, 0);
  return b.pieces;
}

function lighthouse() {
  const b = new Builder();
  b.box("large", ["sky", "blue", "sky", "blue"], 0, 0, 0, 2);
  for (const [x, z] of [[0, 0], [1, 0], [0, 1], [1, 1]]) b.floor("square", "green", x, 2, z);
  ["red", "yellow", "red"].forEach((c, i) => b.box("square", c, 0, 2 + i, 0));
  b.box("ring", "yellow", 0, 5, 0).pyramid("tri", "red", 0, 6, 0);
  return b.pieces;
}

function dog() {
  const b = new Builder();
  for (const [x, z] of [[0, 0], [2, 0], [0, 1], [2, 1]]) {
    b.box("square", ["orange", "yellow"], x, 0, z);
  }
  // Drop the walls that would sit back to back.
  b.pieces = b.pieces.filter((p, i, a) =>
    a.findIndex((q) => world(q).centre.distanceTo(world(p).centre) < 0.01) === i
  );
  for (const [x, z] of [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]]) {
    b.floor("square", "yellow", x, 1, z);
  }
  for (let x = 0; x < 3; x++) {
    b.wall("square", "orange", "z", x, 1, 0).wall("square", "orange", "z", x, 1, 2);
  }
  b.wall("square", "orange", "x", 0, 1, 0).wall("square", "orange", "x", 0, 1, 1);
  b.wall("square", "orange", "x", 3, 1, 0).wall("square", "orange", "x", 3, 1, 1);
  // Head with ring eyes, ears, and a tail.
  b.wall("ring", "sky", "x", 3, 2, 0).wall("ring", "sky", "x", 3, 2, 1);
  b.wall("square", "yellow", "z", 2, 2, 0).wall("square", "yellow", "z", 2, 2, 2);
  b.wall("square", "yellow", "x", 2, 2, 0).wall("square", "yellow", "x", 2, 2, 1);
  b.floor("square", "orange", 2, 3, 0).floor("square", "orange", 2, 3, 1);
  b.spike("tri", "red", "z", 2, 3, 0).spike("tri", "red", "z", 2, 3, 2);
  b.spike("tall", "red", "x", 0, 2, 0);
  return b.pieces;
}

function grandCastle() {
  const b = new Builder();
  const roof = {
    "0,0": ["tall", "blue", "purple"],
    "3,0": ["tall", "purple", "blue"],
    "0,3": ["tri", "red", "orange"],
    "3,3": ["tri", "orange", "red"],
  };
  for (const [k, [t, c1, c2]] of Object.entries(roof)) {
    const [x, z] = k.split(",").map(Number);
    const h = z === 0 ? 3 : 2;
    for (let y = 0; y < h; y++) {
      const win = y === h - 1;
      b.box(
        win ? ["ring", "square"] : "square",
        [["red", "orange"], ["yellow", "green"], ["sky", "blue"]][y],
        x,
        y,
        z,
      );
    }
    b.pyramid(t, [c1, c2], x, h, z);
  }
  b.wall("large", "green", "z", 1, 0, 0).wall("large", "purple", "x", 0, 0, 1).wall(
    "large",
    "purple",
    "x",
    4,
    0,
    1,
  );
  b.floor("large", "sky", 1, 0, 1);
  for (const s of [1, 2]) {
    b.spike("tri", "yellow", "z", s, 2, 0).spike("tri", "pink", "x", 0, 2, s).spike(
      "tri",
      "pink",
      "x",
      4,
      2,
      s,
    );
  }
  // Path to the front gate.
  b.floor("square", "orange", 1, 0, 3).floor("square", "yellow", 2, 0, 3);
  return b.pieces;
}

function sailboat() {
  const b = new Builder();
  for (let i = 0; i < 3; i++) b.floor("square", ["red", "orange", "red"][i], i, 0, 0);
  const [l, , r] = b.pieces.map(world);
  b.join("right", "orange", l, 3, 0, 0, false).join("right", "orange", r, 1, 0, 2, false);
  const mid = world(b.pieces[1]);
  b.join("square", "yellow", mid, 2);
  const mast = last(b);
  b.join("tall", "sky", mast, 2).join("tri", "blue", mast, 1).join("tri", "blue", mast, 3);
  return b.pieces;
}

function sunflower() {
  const b = new Builder();
  const h = Math.sqrt(3) / 2;
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    const out = v3(Math.sin(a), 0, Math.cos(a));
    b.flatTri(
      "tri",
      k % 2 ? "yellow" : "orange",
      out.clone().multiplyScalar(h),
      out.clone().negate(),
    );
  }
  const core = b.pieces.map(world);
  core.forEach((w, k) => b.join("square", k % 2 ? "red" : "pink", w, 0));
  const petals = b.pieces.slice(6).map(world);
  petals.forEach((w, k) => b.join("tall", k % 2 ? "purple" : "blue", w, 2));
  petals.forEach((w) => b.join("tri", "green", w, 1));
  return b.pieces;
}

function pinwheel() {
  const b = new Builder();
  b.floor("large", "yellow", -1, 0, -1);
  const core = last(b);
  ["red", "blue", "green", "purple"].forEach((c, e) => {
    b.join("square", c, core, e, 0, 0, false, 0);
    const sq = last(b);
    b.join("right", "orange", sq, 1, 0, 0).join("tall", "sky", sq, 2);
  });
  return b.pieces;
}

export const DESIGNS = [
  ...marble.map((m) => ({ ...m, theme: "Marble runs", make: () => m.pieces })),
  {
    id: "cottage",
    name: "Cosy cottage",
    theme: "Buildings",
    level: "Easy",
    note: "A first house: four walls, a pointy roof and a picket fence.",
    make: cottage,
  },
  {
    id: "dolls-house",
    name: "Doll's house",
    theme: "Buildings",
    level: "Medium",
    note: "Four windows, doors that open and a balcony. Uses the windows and doors box.",
    make: dollsHouse,
  },
  {
    id: "rocket",
    name: "Moon rocket",
    theme: "Things",
    level: "Easy",
    note: "Three storeys, four fins. The fins go on before the second storey.",
    make: rocket,
  },
  {
    id: "sailboat",
    name: "Sailboat",
    theme: "Flat",
    level: "Easy",
    note: "Build it flat on the floor, or on the fridge.",
    make: sailboat,
  },
  {
    id: "pinwheel",
    name: "Pinwheel",
    theme: "Flat",
    level: "Easy",
    note: "One big square and four spinning arms.",
    make: pinwheel,
  },
  {
    id: "sunflower",
    name: "Sunflower",
    theme: "Flat",
    level: "Medium",
    note: "Six small triangles make the hexagon in the middle.",
    make: sunflower,
  },
  {
    id: "lighthouse",
    name: "Lighthouse",
    theme: "Buildings",
    level: "Medium",
    note: "Put a torch inside the top room and turn the lights off.",
    make: lighthouse,
  },
  {
    id: "dog",
    name: "Big square dog",
    theme: "Things",
    level: "Medium",
    note: "Four sturdy legs, two ring eyes and one waggy tail.",
    make: dog,
  },
  {
    id: "castle",
    name: "Grand castle",
    theme: "Buildings",
    level: "Challenge",
    note: "Four towers and a courtyard, with ring tiles for windows.",
    make: grandCastle,
  },
];
