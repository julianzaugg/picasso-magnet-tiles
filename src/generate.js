// "Surprise me": random builds that always fit inside the available pieces.
import { check, clashes, components, insertOn, isPanel, key, world } from "./geometry.js";
import { Builder, centre, DOWN, HEADINGS, UP, v3 } from "./lattice.js";
import { runs } from "./physics.js";
import { countParts, shortfall, STYLES } from "./pieces.js";

/** Small seeded generator, so a design can be reproduced from its seed. */
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  next.pick = (a) => a[Math.floor(next() * a.length)];
  next.shuffle = (list) => {
    const b = [...list];
    for (let i = b.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [b[i], b[j]] = [b[j], b[i]];
    }
    return b;
  };
  return next;
}

const SCHEMES = [
  ["red", "orange", "yellow", "pink"],
  ["blue", "sky", "green", "purple"],
  ["pink", "purple", "blue", "sky"],
  ["red", "yellow", "blue", "green"],
  ["orange", "yellow", "green", "sky"],
  ["red", "orange", "yellow", "green", "sky", "blue", "purple"],
];

const fits = (pieces, stock, limit) =>
  countParts(pieces) <= limit && Object.keys(shortfall(pieces, stock)).length === 0;
const sound = (pieces) => {
  const c = check(pieces);
  return !c.floating.length && !c.wobbly.length && !c.bareEnds;
};

// ---------- marble runs ----------

const cellKey = (c) => `${c.x},${c.y},${c.z}`;
const RUN_SIZE = {
  small: { top: [2, 3], moves: [4, 7] },
  medium: { top: [3, 5], moves: [7, 12] },
  large: { top: [4, 7], moves: [10, 20] },
};
// Each generator takes a size, or a most-pieces limit to fill instead when there is no box to empty.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, Math.round(x)));
const runSize = (size, limit) =>
  limit === Infinity ? RUN_SIZE[size] : {
    top: [clamp(limit / 45, 1, 5), clamp(limit / 22, 2, 10)],
    moves: [clamp(limit / 16, 1, 30), clamp(limit / 6, 3, 60)],
  };

function walk(R, stock, size, limit) {
  const spec = runSize(size, limit);
  const top = R.int(...spec.top);
  const maxMoves = R.int(...spec.moves);
  const left = { ...stock };
  const cols = R.pick(SCHEMES);
  let ci = 0;
  const col = () => cols[ci++ % cols.length];
  const b = new Builder();
  const cells = new Set();
  const columns = new Set(); // "x,z" shafts used by supports
  const rings = new Set();
  const free = (c) => c.y >= 0 && !cells.has(cellKey(c)) && !columns.has(`${c.x},${c.z}`);
  const claim = (list) => list.forEach((c) => cells.add(cellKey(c)));
  const at = (c, d, n = 1) => c.clone().addScaledVector(d, n);
  const down = (c, n = 1) => v3(c.x, c.y - n, c.z);
  const ring = (cell, d) => {
    const id = key(centre(cell).addScaledVector(d, 0.5));
    if (rings.has(id)) return true;
    if (left.ring < 1) return false;
    left.ring--;
    rings.add(id);
    b.ringFace(col(), cell, d);
    return true;
  };
  const support = (c) => {
    for (let y = c.y - 1; y >= 0; y--) if (cells.has(`${c.x},${y},${c.z}`)) return false;
    const longs = Math.floor(c.y / 2);
    const shorts = c.y % 2;
    const under = key(v3(c.x + 0.5, c.y, c.z + 0.5));
    const need = 1 + longs + shorts - (rings.has(under) ? 1 : 0);
    // Each column section is two halves held between ring tiles.
    if (left.long < 2 * longs || left.short < 2 * shorts || left.ring < need) return false;
    left.long -= 2 * longs;
    left.short -= 2 * shorts;
    left.ring -= need;
    const n = b.pieces.length;
    b.column([col(), col(), col()], c.x, c.y, c.z);
    if (rings.has(under)) {
      const i = b.pieces.findIndex((p, j) =>
        j >= n && p.t === "ring" && key(world(p).centre) === under
      );
      if (i >= 0) b.pieces.splice(i, 1);
    }
    rings.add(under);
    if (c.y > 0) columns.add(`${c.x},${c.z}`);
    return true;
  };

  // The marble drops into a bend at the top of the first tower.
  let d = R.pick(HEADINGS);
  let cell = v3(0, top, 0);
  if (left.elbow < 2) return null;
  left.elbow -= 2;
  claim([cell]);
  b.elbow(col(), cell, UP, d);
  if (!ring(cell, d) || !support(cell)) return null;
  ring(cell, UP);
  cell = at(cell, d);
  let unsupported = 0;
  const kinds = [];

  for (let m = 0; m < maxMoves; m++) {
    const side = R() < 0.5 ? v3(-d.z, 0, d.x) : v3(d.z, 0, -d.x);
    const weights = [
      ["slope", 5],
      ["funnel", 5],
      ["zig", 3],
      ["bend", 3],
      ["drop", 3],
      ["uflat", 2.5],
      ["short", 1],
      ["long", 1],
    ];
    const order = weights.map(([k, w]) => [k, Math.pow(R(), 1 / w)]).sort((x, y) => y[1] - x[1])
      .map((x) => x[0]);
    if (kinds.length && ["short", "long"].includes(kinds.at(-1))) {
      order.push(...order.splice(order.indexOf(kinds.at(-1)), 1));
    }
    let moved = false;
    for (const k of order) {
      const lower = down(cell);
      let need;
      let used;
      let nextCell;
      let nextD = d;
      let place;
      let stand = null; // cell that can carry a support column
      if (k === "slope") {
        used = [cell, at(cell, d), lower, at(lower, d)];
        nextCell = at(lower, d, 2);
        need = { slope: 1 };
        place = () => b.slope(col(), cell, d);
      } else if (k === "funnel") {
        const hub = at(cell, d);
        const s2 = v3(-d.z, 0, d.x);
        const around = [
          hub,
          at(hub, d),
          at(hub, s2),
          at(hub, s2, -1),
          at(at(hub, d), s2),
          at(at(hub, d), s2, -1),
          at(cell, s2),
          at(cell, s2, -1),
          cell,
        ];
        const under = down(hub);
        nextD = R.pick([d, side]);
        used = [...around, under];
        nextCell = at(under, nextD);
        need = { funnel: 1, elbow: 2 };
        stand = under;
        place = () => {
          b.funnel(col(), cell, d);
          return ring(under, UP) && b.elbow(col(), under, UP, nextD);
        };
      } else if (k === "zig") {
        used = [cell, lower];
        nextD = d.clone().negate();
        nextCell = at(lower, nextD);
        need = { uturn: 2 };
        place = () => b.uturn(col(), cell, d, DOWN);
      } else if (k === "uflat") {
        const beside = at(cell, side);
        used = [cell, beside];
        nextD = d.clone().negate();
        nextCell = at(beside, nextD);
        need = { uturn: 2 };
        place = () => b.uturn(col(), cell, d, side);
      } else if (k === "bend") {
        used = [cell];
        nextD = side;
        nextCell = at(cell, side);
        need = { elbow: 2 };
        stand = cell;
        place = () => b.elbow(col(), cell, d.clone().negate(), side);
      } else if (k === "drop") {
        used = [cell, lower];
        nextD = R.pick([d, side]);
        nextCell = at(lower, nextD);
        need = { elbow: 4 };
        stand = lower;
        place = () => {
          b.elbow(col(), cell, d.clone().negate(), DOWN);
          return ring(lower, UP) && b.elbow(col(), lower, UP, nextD);
        };
      } else {
        const n = k === "long" ? 2 : 1;
        used = n === 2 ? [cell, at(cell, d)] : [cell];
        nextCell = at(cell, d, n);
        need = { [k]: 1 };
        stand = cell;
        place = () => b[k](col(), cell, d);
      }
      // Tubes below tile height need nothing under them; long sections are not cradled by a column.
      if (k === "long") stand = null;
      if (!used.every(free)) continue;
      if (Object.entries(need).some(([t, n]) => left[t] < n)) continue;
      if (left.ring < 3) continue;
      const mustStand = unsupported >= 1;
      const onFloor = Math.min(...used.map((c) => c.y)) === 0;
      if (mustStand && !stand && !onFloor) continue;
      // Leave room to carry on.
      if (nextCell.y > 0 && !free(nextCell)) continue;
      for (const [t, n] of Object.entries(need)) left[t] -= n;
      if (!place()) return null;
      claim(used);
      if (!ring(nextCell, nextD.clone().negate())) return null;
      if (stand && (stand.y > 0 || k !== "short")) {
        if (support(stand)) unsupported = 0;
        else if (mustStand && stand.y > 0) return null;
        else unsupported++;
      } else if (onFloor) unsupported = 0;
      else unsupported++;
      kinds.push(k);
      cell = nextCell;
      d = nextD;
      moved = true;
      break;
    }
    if (!moved) break;
    if (cell.y === 0 && R() < 0.35) break;
  }
  if (cell.y > 0) return null;

  // Flags on ring tiles that have nothing above them.
  let flags = Math.min(left.tri, R.int(1, 4));
  for (const p of R.shuffle(b.pieces.filter((q) => q.t === "ring"))) {
    if (!flags) break;
    const w = world(p);
    if (Math.abs(w.normal.y) > 0.5) continue;
    const e = w.edges.find((x) => x.out.y > 0.9);
    const trial = new Builder().join("tri", col(), w, w.edges.indexOf(e)).pieces[0];
    if (clashes(trial, b.pieces)) continue;
    b.pieces.push(trial);
    flags--;
  }
  // With the tile box available, dress some support columns as brick towers.
  for (const id of R.shuffle([...columns]).slice(0, 3)) {
    const [x, z] = id.split(",").map(Number);
    const h = Math.min(
      R.int(1, 3),
      Math.max(
        ...b.pieces.filter((p) => p.t !== "ring" || Math.abs(world(p).normal.y) > 0.5)
          .filter((p) =>
            Math.abs(world(p).centre.x - x - 0.5) + Math.abs(world(p).centre.z - z - 0.5) < 0.01
          )
          .map((p) => Math.floor(world(p).centre.y)),
      ),
    );
    for (let y = 0; y < h && left.square >= 4; y++) {
      const walls = new Builder().box("square", [col(), col()], x, y, z).pieces;
      if (walls.some((p) => clashes(p, b.pieces))) break;
      left.square -= 4;
      b.pieces.push(...walls);
    }
  }
  const variety = new Set(kinds).size;
  return {
    pieces: b.pieces,
    // With a limit to fill, bigger is better.
    score: (limit === Infinity ? kinds.length : (countParts(b.pieces) / limit) * 40) + variety * 2 +
      (kinds.includes("funnel") ? 3 : 0) + R() * 3,
  };
}

export function marbleRun(seed, stock, size = "medium", limit = Infinity) {
  const R = rng(seed);
  const found = [];
  for (let i = 0; i < 1500 && found.length < 12; i++) {
    const r = walk(R, stock, size, limit);
    if (!r || !fits(r.pieces, stock, limit)) continue;
    if (found.length && r.score <= found.at(-1).score) continue;
    if (anyClash(r.pieces) || !sound(r.pieces)) continue;
    found.push(r);
  }
  // Best first, and only if a marble really gets to the bottom.
  return found.reverse().find((r) => runs(r.pieces))?.pieces ?? null;
}

function anyClash(pieces) {
  return pieces.some((p, i) => clashes(p, pieces.slice(0, i)));
}

// ---------- castles ----------

/** The fullest of several tries, for builds with a piece limit; otherwise the first that works. */
function pickFullest(tries, limit, attempt) {
  let best = null;
  let most = 0;
  for (let i = 0; i < tries; i++) {
    const pieces = attempt(most);
    if (!pieces) continue;
    if (limit === Infinity) return pieces;
    best = pieces;
    most = countParts(pieces);
    if (most > limit * 0.9) break;
  }
  return best;
}
const holds = (pieces, stock, limit, most) =>
  countParts(pieces) > most && fits(pieces, stock, limit) && !anyClash(pieces) && sound(pieces);

/** Swap some walls for clear tiles with doors at the bottom and windows higher up. */
function glaze(R, pieces, stock, cols) {
  const left = { ...stock };
  if (!(left.frame > 0)) return pieces;
  const extra = [];
  const seen = { door: 0, window: 0 };
  const most = R.int(4, 10); // enough to notice, few enough to keep it colourful
  const swapped = R.shuffle(pieces.map((_, i) => i)).filter((i) => {
    const p = pieces[i];
    if (p.t !== "square" && p.t !== "ring") return false;
    const w = world(p);
    if (Math.abs(w.normal.y) > 0.5 || left.frame < 1 || seen.door + seen.window >= most) {
      return false;
    }
    const low = w.minY < 0.02;
    if (low ? left.door < 2 || seen.door >= 3 : left.window < 1) return false;
    const frame = { ...p, t: "frame", c: "clear" };
    const c = R.pick(cols);
    const style = R.int(0, STYLES - 1);
    // Doors swing outwards, away from the middle of the tower they belong to.
    const inserts = low
      ? [false, true].map((right) => insertOn(frame, { t: "door", c, style, open: 1, right }))
      : [insertOn(frame, { t: "window", c, style })];
    const rest = pieces.filter((q) => q !== p);
    if (inserts.some((q) => clashes(q, rest) || clashes(q, extra))) return false;
    left.frame--;
    left[low ? "door" : "window"] -= inserts.length;
    seen[low ? "door" : "window"]++;
    extra.push(...inserts);
    return true;
  });
  const swap = new Set(swapped);
  return [
    ...pieces.map((p, i) => (swap.has(i) ? { ...p, t: "frame", c: "clear" } : p)),
    ...extra,
  ];
}

export function castle(seed, stock, size = "medium", limit = Infinity) {
  const R = rng(seed);
  return pickFullest(limit === Infinity ? 300 : 120, limit, (most) => {
    const left = { ...stock };
    const cols = R.shuffle(R.pick(SCHEMES));
    const b = new Builder();
    const c = (j) => cols[j % cols.length];
    const S = (
      j = 0,
    ) => (j % 3 === 1 && left.ring > 0
      ? (left.ring--, "ring")
      : left.square > 0
      ? (left.square--, "square")
      : (left.ring--, "ring"));
    const free = limit < Infinity;
    const span = free ? R.int(1, clamp(limit / 30, 1, 9)) : { small: 1, medium: 2, large: 2 }[size];
    const hMax = free
      ? R.int(1, clamp(limit / 22, 1, 16))
      : { small: 2, medium: 2, large: 4 }[size];
    const w = span + 2;
    const corners = [[0, 0], [w - 1, 0], [0, w - 1], [w - 1, w - 1]];
    const n = (free ? limit < 60 : size === "small") ? 2 : 4;
    const front = R.int(1, hMax);
    const back = R.int(front, hMax);
    const roofs = R.shuffle(["tall", "tri", "tall", "tri"]);
    corners.slice(0, n).forEach(([x, z], j) => {
      const h = z === 0 ? back : front;
      for (let y = 0; y < h; y++) {
        const win = y === h - 1 ? 1 : 0;
        b.box([S(win), S(0), S(win), S(0)], [c(y), c(y + 1)], x, y, z);
      }
      const roof = roofs[z === 0 ? 0 : 1];
      left[roof] -= 4;
      b.pyramid(roof, [c(j), c(j + 1)], x, h, z);
    });
    // Curtain walls between the towers, with crenels.
    const wall = (axis, x, z, j) => {
      b.wall(S(j), c(j), axis, x, 0, z);
      if (left.tri > 0 && R() < 0.8) {
        left.tri--;
        b.spike("tri", c(j + 2), axis, x, 1, z);
      }
    };
    for (let s = 1; s <= span; s++) {
      wall("z", s, 0, s);
      if (n === 4) {
        wall("x", 0, s, s);
        wall("x", w, s, s + 1);
        if (span !== 2) wall("z", s, w, s);
      }
    }
    if (n === 4 && span >= 2) {
      // The front stays open; a keep of large squares fills the courtyard.
      if (left.large >= 5) {
        left.large -= 5;
        const x = 1 + Math.floor((span - 2) / 2);
        b.box("large", [c(1), c(2), c(3), c(0)], x, 0, x, 2).floor("large", c(2), x, 2, x);
        if ((free || size === "large") && left.tall >= 4) {
          b.box([S(1), S(0), S(1), S(0)], [c(0), c(3)], x, 2, x);
          left.tall -= 4;
          b.pyramid("tall", [c(1), c(2)], x, 3, x);
        }
      }
    }
    if (Object.values(left).some((v) => v < 0)) return null;
    const pieces = glaze(R, b.pieces, stock, cols);
    return holds(pieces, stock, limit, most) ? pieces : null;
  });
}

// ---------- towers ----------

export function city(seed, stock, size = "medium", limit = Infinity) {
  const R = rng(seed);
  const spec = limit < Infinity
    ? [clamp(limit / 24, 1, 24), clamp(limit / 30, 1, 7)]
    : { small: [2, 2], medium: [3, 3], large: [5, 3] }[size];
  const across = Math.max(3, Math.ceil(Math.sqrt(spec[0] + 1)));
  return pickFullest(limit === Infinity ? 400 : 120, limit, (most) => {
    const left = { ...stock };
    const b = new Builder();
    const cols = R.pick(SCHEMES);
    const c = (j) => cols[j % cols.length];
    const spots = R.shuffle(Array.from({ length: across ** 2 }, (_, k) => k)).slice(
      0,
      spec[0] + R.int(0, 1),
    );
    spots.forEach((s, j) => {
      const big = j === 0 && left.large >= 4;
      const x = (s % across) * 3;
      const z = Math.floor(s / across) * 3;
      let y = 0;
      if (big) {
        const storeys = left.large >= 8 && size === "large" ? 2 : 1;
        for (let k = 0; k < storeys; k++) {
          b.box("large", [c(k), c(k + 1), c(k + 2), c(k + 3)], x, 2 * k, z, 2);
        }
        left.large -= 4 * storeys;
        y = 2 * storeys;
        if (left.square >= 4) {
          b.floor("square", c(1), x, y, z).floor("square", c(2), x + 1, y, z).floor(
            "square",
            c(3),
            x,
            y,
            z + 1,
          ).floor("square", c(0), x + 1, y, z + 1);
          left.square -= 4;
        }
      }
      const h = R.int(1, big ? 2 : spec[1] + (size === "large" ? 1 : 0));
      const stripe = R() < 0.5;
      for (let k = 0; k < h; k++) {
        const kind = left.ring >= 4 && (k % 2 || left.square < 4) ? "ring" : "square";
        left[kind] -= 4;
        b.box(kind, stripe ? c(j + k) : [c(j), c(j + 1)], x, y + k, z);
      }
      const roof = R.pick(["tri", "tall", "flat"]);
      if (roof === "flat" || left[roof] < 4) {
        left.square--;
        b.floor("square", c(j + 2), x, y + h, z);
      } else {
        left[roof] -= 4;
        b.pyramid(roof, [c(j + 1), c(j + 2)], x, y + h, z);
      }
    });
    if (Object.values(left).some((v) => v < 0)) return null;
    const pieces = glaze(R, b.pieces, stock, cols);
    return holds(pieces, stock, limit, most) ? pieces : null;
  });
}

// ---------- flat mosaics ----------

const rotY = (p, turns, order) => {
  // Rotate a piece about the vertical axis through the origin.
  const a = (turns / order) * 2 * Math.PI;
  const [x, y, z] = p.p;
  const [qx, qy, qz, qw] = p.q;
  const s = Math.sin(a / 2);
  const w = Math.cos(a / 2);
  const r = (n) => Math.round(n * 1e5) / 1e5 + 0;
  return {
    ...p,
    p: [r(x * Math.cos(a) + z * Math.sin(a)), y, r(-x * Math.sin(a) + z * Math.cos(a))],
    q: [w * qx + s * qz, w * qy + s * qw, w * qz - s * qx, w * qw - s * qy].map(r),
  };
};

export function mosaic(seed, stock, size = "medium", limit = Infinity) {
  const R = rng(seed);
  const target = limit < Infinity ? limit : { small: 14, medium: 32, large: 64 }[size];
  let best = null;
  for (let tries = 0; tries < 6; tries++) {
    const left = { ...stock };
    const cols = R.shuffle(R.pick(SCHEMES));
    const b = new Builder();
    const six = left.tri >= 12 && R() < 0.45;
    const order = six ? 6 : 4;
    if (six) {
      const seedTri =
        new Builder().flatTri("tri", cols[0], v3(0, 0, Math.sqrt(3) / 2), v3(0, 0, -1)).pieces[0];
      for (let k = 0; k < 6; k++) b.pieces.push({ ...rotY(seedTri, k, 6), c: cols[k % 2] });
      left.tri -= 6;
    } else {
      const t = left.large > 0 && R() < 0.5 ? "large" : left.square > 0 ? "square" : "ring";
      if (left[t] < 1) return null;
      b.floor(t, cols[0], t === "large" ? -1 : -0.5, 0, t === "large" ? -1 : -0.5);
      left[t]--;
    }
    let ring = 1;
    for (let guard = 0; guard < Math.max(60, target * 2) && b.pieces.length < target; guard++) {
      const hosts = b.pieces.filter((p) => isPanel(p.t));
      const host = R.pick(hosts.slice(-order * 3));
      const w = world(host);
      const t = R.pick(["square", "square", "tri", "tall", "right", "large", "ring"]);
      if ((left[t] ?? 0) < order || b.pieces.length + order > limit) continue;
      const ei = t === "right" ? R.pick([0, 1, 2]) : 0;
      const first = new Builder().join(
        t,
        cols[ring % cols.length],
        w,
        R.int(0, w.edges.length - 1),
        0,
        ei,
        false,
        R.int(0, 1),
      ).pieces[0];
      const set = Array.from({ length: order }, (_, k) => rotY(first, k, order));
      if (set.some((p, k) => clashes(p, b.pieces) || clashes(p, set.slice(0, k)))) continue;
      b.pieces.push(...set);
      left[t] -= order;
      ring++;
    }
    if (!fits(b.pieces, stock, limit) || components(b.pieces).length !== 1) continue;
    if (!best || b.pieces.length > best.length) best = b.pieces;
  }
  return best;
}

export const THEMES = {
  marble: { name: "Marble run", make: marbleRun },
  castle: { name: "Castle", make: castle },
  city: { name: "City", make: city },
  mosaic: { name: "Flat pattern", make: mosaic },
};

const FIRST = [
  "Rainbow",
  "Thunder",
  "Secret",
  "Giggling",
  "Midnight",
  "Bouncy",
  "Crystal",
  "Sleepy",
  "Turbo",
  "Wobbly",
  "Golden",
  "Jellybean",
];
const LAST = {
  marble: ["Rapids", "Rollercoaster", "Plunge", "Express", "Helter-Skelter", "Waterfall"],
  castle: ["Castle", "Fortress", "Palace", "Stronghold", "Citadel"],
  city: ["Towers", "City", "Skyline", "Village"],
  mosaic: ["Star", "Pinwheel", "Snowflake", "Kaleidoscope", "Flower"],
};
export function nameFor(theme, seed) {
  const R = rng(seed ^ 0x5bd1);
  return `${R.pick(FIRST)} ${R.pick(LAST[theme])}`;
}
