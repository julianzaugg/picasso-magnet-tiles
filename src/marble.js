// Follow a marble through connected tubes, with simple energy bookkeeping.
import { Vector3 } from "three";
import { isPanel, key, world } from "./geometry.js";

const G = 9.8;
const FRICTION = 0.045; // share of gravity lost per unit of track

function portIndex(pieces) {
  const map = new Map();
  for (const p of pieces) {
    if (isPanel(p.t)) continue;
    world(p).ports.forEach((o, k) => {
      const id = key(o.p);
      if (!map.has(id)) map.set(id, []);
      map.get(id).push({ piece: p, k, o });
    });
  }
  return map;
}

const blockedBy = (pieces, p) =>
  pieces.some((q) => {
    if (!isPanel(q.t) || q.t === "ring") return false;
    const w = world(q);
    return Math.abs(p.clone().sub(w.centre).dot(w.normal)) < 0.05 &&
      w.edges.every((e) => p.clone().sub(e.a).dot(e.out) < -0.1);
  });

/** Roll from an open port. Returns {points:[{p, v}], end, tubes, length}. */
export function trace(pieces, piece, k, index = portIndex(pieces)) {
  const points = [];
  const visited = new Set();
  let e = 0.35; // a gentle push to start
  let length = 0;
  let last = null;
  let cur = { piece, k };
  const step = (p) => {
    if (last) {
      const ds = p.distanceTo(last);
      e += G * (last.y - p.y) - FRICTION * G * ds;
      length += ds;
    }
    points.push({ p: p.clone(), v: Math.sqrt(Math.max(2 * e, 0.3)) });
    last = p;
    return e > 0;
  };
  const done = (end) => ({ points, end, tubes: visited.size, length });
  while (cur) {
    if (visited.has(cur.piece)) return done("loop");
    visited.add(cur.piece);
    const w = world(cur.piece);
    // The tray hole cannot be entered from below, and trays swallow speed.
    if (cur.piece.t === "funnel") {
      if (cur.k === 1) return done("stuck");
      e = Math.min(e, 2.5) + 0.6;
    }
    const path = cur.k === 0 ? w.path : [...w.path].reverse();
    const entry = points.length;
    for (const p of path) if (!step(p)) return done("stuck");
    points[entry].joint = true;
    const exit = w.ports[1 - cur.k];
    if (blockedBy(pieces, exit.p)) return done("blocked");
    const next = index.get(key(exit.p)).find((n) => n.piece !== cur.piece);
    if (!next) {
      fall(points, exit, e);
      return done(exit.d.y > 0.5 ? "stuck" : "floor");
    }
    cur = next;
  }
}

function fall(points, exit, e) {
  if (exit.d.y > 0.5) return;
  const v0 = Math.sqrt(Math.max(2 * e, 0.3));
  const vel = exit.d.clone().multiplyScalar(Math.min(v0, 3));
  const p = exit.p.clone();
  const dt = 0.03;
  while (p.y > 0.12) {
    vel.y -= G * dt;
    p.addScaledVector(vel, dt);
    p.y = Math.max(p.y, 0.12);
    points.push({ p: p.clone(), v: Math.max(vel.length(), 0.8) });
  }
  const roll = new Vector3(exit.d.x, 0, exit.d.z);
  if (roll.length() < 0.5) return;
  for (let i = 1; i <= 12; i++) {
    points.push({ p: p.clone().addScaledVector(roll, i * 0.09), v: 2.2 * (1 - i / 13) + 0.15 });
  }
}

/** The most rewarding place to drop a marble in. */
export function bestRun(pieces) {
  const index = portIndex(pieces);
  let best = null;
  for (const list of index.values()) {
    if (list.length !== 1) continue;
    const { piece, k, o } = list[0];
    if (o.d.y < -0.5 || o.p.y < 0.3 || blockedBy(pieces, o.p)) continue;
    const r = trace(pieces, piece, k, index);
    const score = r.length + (r.end === "floor" ? 4 : 0) + o.p.y * 0.1;
    if (!best || score > best.score) best = { ...r, score, start: o };
  }
  return best;
}
