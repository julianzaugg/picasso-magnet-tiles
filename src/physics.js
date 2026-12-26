// Solid marbles: spheres that roll, fall and bump against every part, the mat and each other.
import { Vector3 } from "three";
import { BOWL, chuteLine, isTube, key, openWay, UP, world } from "./geometry.js";
import { PIECES } from "./pieces.js";

export const MARBLE_R = 0.165;
export const MAT_Y = -0.05; // top of the play mat; tiles lying on it are centred on zero
const G = 9.8;
const PIPE_R = 0.26;
const COLLAR_R = 0.37;
const HALF_THICK = 0.0375;
const STEP = 1 / 480;
const BOUNCE = 0.3;
const BUMP = 0.6; // slower knocks than this do not bounce
const SPIN = 2 / 7; // share of gravity that goes into spinning a ball up as it rolls downhill
const ROLL = 0.006; // share of gravity lost to rolling on plastic
const MAT_ROLL = 0.22; // the mat is much softer
const STILL = 0.07;
// Speed lost per second to rattling along: a little in pipes, a lot in the soft curve of a funnel.
const DRAG = 0.03;
const RATTLE = 0.05; // and more the faster it goes
const SLOSH = 8; // how fast swinging from side to side dies away
const FUNNEL_DRAG = 5;
const FUNNEL_PACE = 1.3; // funnels only slow marbles that are faster than this

// Each part answers one question: which points of its plastic are nearest to a marble?
// `touch(point, face, inside)` is called for each of them, in world space. `inside` is true when the
// marble is running in the pipe rather than knocking against the outside of it.

const tmp = new Vector3();
const spot = new Vector3();

/** A flat tile, with a round hole (ring tiles) or a square opening (window frames). */
function panelSolid(piece) {
  const { edges, normal, verts } = world(piece);
  const { hole, opening } = PIECES[piece.t];
  const middle = verts.reduce((s, v) => s.add(v), new Vector3()).divideScalar(verts.length);
  const [ex, ey] = [edges[0].dir, normal.clone().cross(edges[0].dir)];
  return (p, touch) => {
    const h = tmp.copy(p).sub(middle).dot(normal);
    if (Math.abs(h) > MARBLE_R + HALF_THICK) return;
    spot.copy(p).addScaledVector(normal, -h);
    let out = -Infinity;
    let side = null;
    for (const e of edges) {
      const d = tmp.copy(spot).sub(e.a).dot(e.out);
      if (d > out) [out, side] = [d, e];
    }
    if (out > 0) {
      // Beside the tile: the nearest point is somewhere along its outline.
      let best = Infinity;
      const c = new Vector3();
      for (const e of edges) {
        const s = Math.max(0, Math.min(e.len, tmp.copy(spot).sub(e.a).dot(e.dir)));
        tmp.copy(e.a).addScaledVector(e.dir, s);
        const d = tmp.distanceToSquared(spot);
        if (d < best) {
          best = d;
          c.copy(tmp);
        }
      }
      spot.copy(c);
    } else if (hole) {
      // The rim of the hole is level with the pipe wall, so marbles roll through without a bump.
      const r = tmp.copy(spot).sub(middle).length();
      if (r < 1e-6) return;
      if (r < PIPE_R) spot.copy(middle).addScaledVector(tmp, PIPE_R / r);
    } else if (opening) {
      const x = tmp.copy(spot).sub(middle).dot(ex);
      const y = tmp.dot(ey);
      if (Math.max(Math.abs(x), Math.abs(y)) < opening) {
        const push = Math.abs(x) > Math.abs(y) ? [ex, x] : [ey, y];
        spot.addScaledVector(push[0], Math.sign(push[1] || 1) * opening - push[1]);
      }
    }
    spot.addScaledVector(normal, Math.max(-HALF_THICK, Math.min(HALF_THICK, h)));
    // A marble whose centre is inside the plastic has no nearest point: push it out of the face.
    touch(spot, side && spot.distanceToSquared(p) < 1e-10 ? normal : null);
  };
}

/** The wall of a pipe along a line. `open` points out of the missing half, or is null for a tube. */
function pipeSolid(line, open, collars, skip) {
  const n = line.length - 1;
  const dirs = line.slice(1).map((q, i) => q.clone().sub(line[i]));
  const len2 = dirs.map((d) => d.lengthSq());
  const units = dirs.map((d) => d.clone().normalize());
  const q = new Vector3();
  const near = new Vector3();
  const rad = new Vector3();
  const seam = new Vector3();
  return (p, touch) => {
    let best = Infinity;
    let at = 0;
    let s = 0;
    for (let i = 0; i < n; i++) {
      const raw = tmp.copy(p).sub(line[i]).dot(dirs[i]) / len2[i];
      const u = Math.max(0, Math.min(1, raw));
      q.copy(line[i]).addScaledVector(dirs[i], u);
      const d = q.distanceToSquared(p);
      if (d < best) {
        best = d;
        at = i;
        s = raw;
        near.copy(q);
      }
    }
    if (best > (COLLAR_R + MARBLE_R) ** 2) return;
    const t = units[at];
    rad.copy(p).sub(near);
    const past = (at === 0 && s < 0) || (at === n - 1 && s > 1);
    if (past) rad.addScaledVector(t, -rad.dot(t));
    let r = rad.length();
    if (r < 1e-6) return;
    rad.divideScalar(r);
    if (open) {
      const up = rad.dot(open);
      if (up > 0) {
        // Over the open side: the nearest plastic is one of the two long edges.
        seam.copy(t).cross(open).normalize();
        if (seam.dot(rad) < 0) seam.negate();
        r *= seam.dot(rad);
        rad.copy(seam);
      }
    }
    spot.copy(near).addScaledVector(rad, PIPE_R);
    if (!skip?.(spot)) touch(spot, null, !past && Math.sqrt(best) < PIPE_R, t);
    if (collars && past && r > PIPE_R) {
      spot.copy(near).addScaledVector(rad, Math.min(r, COLLAR_R));
      touch(spot);
    }
  };
}

/** The funnel: a round bowl with a hole, joined by an open chute. */
function funnelSolid(piece) {
  const pos = new Vector3().fromArray(piece.p);
  const { ports } = world(piece);
  const x = ports[0].d;
  const z = x.clone().cross(UP);
  const place = (v) =>
    pos.clone().addScaledVector(x, v.x).addScaledVector(UP, v.y).addScaledVector(z, v.z);
  const local = chuteLine(24);
  const line = local.map(place);
  const inBowl = (c) => {
    const [r, y] = [Math.hypot(c.x - pos.x, c.z - pos.z), c.y - pos.y];
    const i = BOWL.findIndex((b) => b[1] >= y);
    if (i < 1) return i === 0 ? r < BOWL[0][0] : false;
    const [a, b] = [BOWL[i - 1], BOWL[i]];
    return r < a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]);
  };
  const inChute = (c) => {
    for (let i = 1; i < line.length; i++) {
      const d = tmp.copy(line[i]).sub(line[i - 1]);
      const u = Math.max(0, Math.min(1, c.clone().sub(line[i - 1]).dot(d) / d.lengthSq()));
      if (d.multiplyScalar(u).add(line[i - 1]).distanceTo(c) < PIPE_R) return true;
    }
    return false;
  };
  const chute = pipeSolid(line, UP, false, inBowl);
  const c = new Vector3();
  return (p, touch) => {
    chute(p, touch);
    const [dx, dz] = [p.x - pos.x, p.z - pos.z];
    const r = Math.hypot(dx, dz);
    const y = p.y - pos.y;
    if (r > 1.1 || y < -0.2 || y > 0.8 || r < 1e-6) return;
    let best = Infinity;
    let at = null;
    for (let i = 1; i < BOWL.length; i++) {
      const [a, b] = [BOWL[i - 1], BOWL[i]];
      const [ux, uy] = [b[0] - a[0], b[1] - a[1]];
      const u = Math.max(0, Math.min(1, ((r - a[0]) * ux + (y - a[1]) * uy) / (ux * ux + uy * uy)));
      const [qr, qy] = [a[0] + ux * u, a[1] + uy * u];
      const d = (qr - r) ** 2 + (qy - y) ** 2;
      if (d < best) [best, at] = [d, [qr, qy]];
    }
    c.set(pos.x + (dx / r) * at[0], pos.y + at[1], pos.z + (dz / r) * at[0]);
    if (!inChute(c)) touch(c, null, y > at[1]);
  };
}

function solid(piece) {
  const w = world(piece);
  const pts = w.verts ?? w.path;
  const lo = new Vector3(Infinity, Infinity, Infinity);
  const hi = lo.clone().negate();
  for (const v of pts) {
    lo.min(v);
    hi.max(v);
  }
  const pad = MARBLE_R + (isTube(piece.t) ? (piece.t === "funnel" ? 0.95 : COLLAR_R) : HALF_THICK);
  const nearest = piece.t === "funnel"
    ? funnelSolid(piece)
    : isTube(piece.t)
    ? pipeSolid(w.path, openWay(piece), true)
    : panelSolid(piece);
  return { piece, lo: lo.addScalar(-pad), hi: hi.addScalar(pad), nearest };
}

const within = ({ lo, hi }, p) =>
  p.x > lo.x && p.x < hi.x && p.y > lo.y && p.y < hi.y && p.z > lo.z && p.z < hi.z;

/** Does a marble fit here without touching anything? */
function fitsAt(solids, p, slack = 0.01) {
  let ok = p.y - MAT_Y > MARBLE_R - slack;
  for (const s of solids) {
    if (!ok) break;
    if (within(s, p)) s.nearest(p, (c) => (ok &&= c.distanceTo(p) > MARBLE_R - slack));
  }
  return ok;
}

/**
 * Everywhere a marble can be let go: the open pipe ends and the funnel bowls, highest first.
 * `at` is the spot to show, `p` and `v` are how the marble sets off.
 */
export function dropSpots(pieces) {
  const solids = pieces.map(solid);
  const ends = pieces.filter((p) => isTube(p.t)).flatMap((piece) =>
    world(piece).ports.map((o) => ({ piece, ...o }))
  );
  const out = [];
  for (const e of ends) {
    if (e.d.y < -0.5 || e.p.y < 0.3) continue;
    if (ends.some((o) => o.piece !== e.piece && o.p.distanceTo(e.p) < 0.05)) continue;
    const up = e.d.y > 0.5;
    const p = e.p.clone().addScaledVector(e.d, up ? 0.2 : -0.03);
    if (!up) p.y -= PIPE_R - MARBLE_R - 0.005;
    // There has to be room for a hand to bring it there too.
    const before = e.p.clone().addScaledVector(e.d, up ? 0.5 : 0.12);
    if (!fitsAt(solids, p) || !fitsAt(solids, before, 0.03)) continue;
    out.push({
      kind: "end",
      piece: e.piece,
      at: e.p.clone(),
      d: e.d.clone(),
      p,
      // Nobody lets go perfectly straight, and a perfect marble could balance on an edge.
      v: e.d.clone().multiplyScalar(-1).add(new Vector3(0.04, 0, 0.03)),
    });
  }
  for (const piece of pieces) {
    if (piece.t !== "funnel") continue;
    const { ports } = world(piece);
    const hub = new Vector3().fromArray(piece.p);
    const side = ports[0].d.clone().cross(UP);
    const p = hub.clone().addScaledVector(side, -0.5);
    p.y += 0.75;
    if (!fitsAt(solids, p)) continue;
    const at = hub.clone();
    at.y += 0.5;
    out.push({
      kind: "bowl",
      piece,
      at,
      d: UP.clone(),
      p,
      v: ports[0].d.clone().multiplyScalar(1.4),
    });
  }
  const rank = (s) => (s.kind === "bowl" ? 1 : 0);
  return out.sort((a, b) => b.at.y - a.at.y || rank(a) - rank(b))
    .map((s) => ({ ...s, id: [s.kind, ...s.at.toArray().map((n) => Math.round(n * 64))].join() }));
}

/** The pipes a marble should pass through from a drop spot, in order. */
export function route(pieces, start) {
  const tubes = pieces.filter((p) => isTube(p.t));
  const out = [start.piece];
  // Into a pipe by one end means out by the other; a funnel always empties through its hole.
  let at = start.kind === "bowl" ? null : key(start.at);
  for (;;) {
    const piece = out.at(-1);
    const { ports } = world(piece);
    const exit = piece.t === "funnel" ? ports[1] : ports.find((o) => key(o.p) !== at);
    at = key(exit.p);
    const next = tubes.find((p) => !out.includes(p) && world(p).ports.some((o) => key(o.p) === at));
    if (!next) return out;
    out.push(next);
  }
}

export class Marbles {
  constructor(pieces) {
    this.solids = pieces.map(solid);
    this.balls = [];
    this.spare = 0;
  }

  drop(start, extra = {}) {
    const ball = { p: start.p.clone(), v: start.v.clone(), quiet: 0, still: false, age: 0 };
    Object.assign(ball, {
      roll: 0,
      under: new Vector3(),
      normal: new Vector3(),
      tray: false,
      on: null,
      last: start.p.clone(),
    }, extra);
    this.balls.push(ball);
    return ball;
  }

  get moving() {
    return this.balls.some((b) => !b.still);
  }

  /** Move time on. Works in small even steps, so the result does not depend on the frame rate. */
  advance(dt) {
    this.spare += dt;
    while (this.spare >= STEP) {
      this.spare -= STEP;
      this.step();
    }
  }

  step() {
    for (const b of this.balls) {
      if (b.still) continue;
      b.age += STEP;
      b.v.y -= G * STEP;
      b.p.addScaledVector(b.v, STEP);
      b.roll = 0;
      b.under.set(0, 0, 0);
      b.tray = false;
      for (const s of this.solids) {
        if (!within(s, b.p)) continue;
        s.nearest(b.p, (c, face, inside, along) => {
          if (this.hit(b, c, face, ROLL) && isTube(s.piece.t)) {
            if (inside) {
              if (along) this.settle(b, along);
              b.on = s.piece;
              b.last.copy(b.p);
            }
            b.tray ||= s.piece.t === "funnel";
          }
        });
      }
      if (b.p.y < MAT_Y + MARBLE_R) this.hit(b, spot.set(b.p.x, MAT_Y, b.p.z), null, MAT_ROLL);
    }
    this.knock();
    for (const b of this.balls) {
      if (b.still) continue;
      if (b.roll && b.under.y > 0) {
        // Along the surface, gravity is (0, -1, 0) without its part into the surface.
        b.v.addScaledVector(b.under, -b.under.y * SPIN * G * STEP);
        b.v.y += SPIN * G * STEP;
      }
      const speed = b.v.length();
      if (b.roll) {
        const loss = b.roll * G + DRAG * speed + RATTLE * speed * speed +
          (b.tray ? FUNNEL_DRAG * Math.max(speed - FUNNEL_PACE, 0) : 0);
        b.v.multiplyScalar(Math.max(0, 1 - (loss * STEP) / Math.max(speed, 1e-9)));
      }
      b.quiet = speed < STILL && b.roll ? b.quiet + STEP : 0;
      if (b.quiet > 0.4) {
        b.still = true;
        b.v.set(0, 0, 0);
      }
    }
  }

  /** Calm the swing from side to side in a pipe, leaving the run along it alone. */
  settle(b, along) {
    const n = b.normal;
    const across = tmp.copy(along).cross(n);
    b.v.addScaledVector(across, -b.v.dot(across) * SLOSH * STEP);
  }

  hit(b, c, face, roll) {
    const n = b.p.clone().sub(c);
    let d = n.length();
    if (face) {
      n.copy(face).multiplyScalar(b.v.dot(face) > 0 ? -1 : 1);
      d = 0;
    } else {
      if (d >= MARBLE_R || d < 1e-9) return false;
      n.divideScalar(d);
    }
    b.p.addScaledVector(n, MARBLE_R - d);
    b.normal.copy(n);
    const into = b.v.dot(n);
    if (into < 0) b.v.addScaledVector(n, -into * (into < -BUMP ? 1 + BOUNCE : 1));
    b.roll = Math.max(b.roll, roll);
    if (n.y > b.under.y) b.under.copy(n);
    return true;
  }

  /** Marbles bumping into each other. */
  knock() {
    const n = tmp;
    this.balls.forEach((a, i) => {
      for (let j = 0; j < i; j++) {
        const b = this.balls[j];
        if (a.still && b.still) continue;
        const d = n.copy(a.p).sub(b.p).length();
        if (d >= 2 * MARBLE_R) continue;
        if (d < 1e-6) n.set(0, 1, 0);
        else n.divideScalar(d);
        const gap = (2 * MARBLE_R - d) / 2;
        a.p.addScaledVector(n, gap);
        b.p.addScaledVector(n, -gap);
        const into = a.v.dot(n) - b.v.dot(n);
        if (into < 0) {
          const push = (-into * (into < -BUMP ? 1.6 : 1)) / 2;
          a.v.addScaledVector(n, push);
          b.v.addScaledVector(n, -push);
        }
        for (const o of [a, b]) {
          if (o.still && (into < -0.1 || gap > 0.002)) {
            o.still = false;
            o.quiet = 0;
          }
        }
      }
    });
  }
}

export const onMat = (ball) => ball.p.y < MARBLE_R + 0.1;

/** Did it leave through the far end of the last pipe on its route, rather than over a side? */
export function rodeOut(ball, pieces, start) {
  const path = route(pieces, start);
  const last = path.at(-1);
  const { ports } = world(last);
  const from = path.length > 1 ? world(path.at(-2)).ports.map((o) => key(o.p)) : [key(start.at)];
  const exit = last.t === "funnel" ? ports[1] : ports.find((o) => !from.includes(key(o.p)));
  return onMat(ball) && ball.on === last && exit.p.distanceTo(ball.last) < 0.4;
}

/** Let one marble go, wait for it to stop, and say whether it rode the whole way to the mat. */
export function rollOut(pieces, start, limit = 90) {
  const m = new Marbles(pieces);
  const ball = m.drop(start);
  while (!ball.still && ball.age < limit) m.step();
  return { ball, finished: ball.still && rodeOut(ball, pieces, start) };
}

const NUDGES = [[0, 0], [0.04, -0.05], [-0.08, 0.02]];
/** Does a marble dropped in at the top make it all the way, however it is let go? */
export function runs(pieces) {
  const [top] = dropSpots(pieces);
  return !!top &&
    NUDGES.every(([x, z]) =>
      rollOut(pieces, { ...top, v: top.v.clone().add(new Vector3(x, 0, z)) }).finished
    );
}
