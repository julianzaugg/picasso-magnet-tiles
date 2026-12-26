// Pure geometry: where pieces can snap, whether they clash, and whether a build holds together.
import { Matrix4, Quaternion, Vector3 } from "three";
import { comesInHalves, isFull, OPENING, PIECES, STYLES } from "./pieces.js";

const V = (a) => new Vector3(a[0], a[1], a[2] ?? 0);
const UP = new Vector3(0, 1, 0);
const EPS = 1e-3;
const r5 = (x) => Math.round(x * 1e5) / 1e5 + 0;

export const isPanel = (t) => PIECES[t].kind === "panel";
export const isTube = (t) => PIECES[t].kind === "tube";
export const isInsert = (t) => PIECES[t].kind === "insert";

export function makePiece(t, c, pos, quat, full) {
  const piece = { t, c, p: pos.toArray().map(r5), q: quat.toArray().map(r5) };
  if (full !== undefined && comesInHalves(t)) piece.full = full;
  return piece;
}

/** Pose from an orthonormal basis (images of local x, y, z) and a position. */
export function pose(x, y, z, pos) {
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z)).normalize();
  return { pos: pos.clone(), quat: q };
}

const DOOR_ANGLES = [0, 0.9, Math.PI / 2]; // closed, ajar, wide open
/** Where a piece's own shape sits. Doors are stored by their tile, then hung on their hinge. */
export function placement(piece) {
  const quat = new Quaternion().fromArray(piece.q).normalize();
  const pos = V(piece.p);
  if (piece.t !== "door") return { pos, quat };
  const swing = DOOR_ANGLES[piece.open ?? 0];
  const hinge = new Vector3(piece.right ? OPENING : -OPENING, 0, 0).applyQuaternion(quat);
  const turn = new Quaternion().setFromAxisAngle(UP, piece.right ? Math.PI + swing : -swing);
  return { pos: pos.add(hinge), quat: quat.multiply(turn) };
}

const cache = new WeakMap();
/** World-space description of a piece (memoised; pieces are treated as immutable). */
export function world(piece) {
  let w = cache.get(piece);
  if (w) return w;
  const def = PIECES[piece.t];
  const { pos, quat: q } = placement(piece);
  const at = (a) => V(a).applyQuaternion(q).add(pos);
  if (def.poly) {
    const verts = def.poly.map(at);
    const normal = new Vector3(0, 0, 1).applyQuaternion(q);
    const centre = verts.reduce((s, v) => s.add(v), new Vector3()).divideScalar(verts.length);
    const edges = verts.map((a, i) => {
      const b = verts[(i + 1) % verts.length];
      const dir = b.clone().sub(a);
      const len = dir.length();
      dir.divideScalar(len);
      return { a, b, dir, len, out: dir.clone().cross(normal) };
    });
    w = { verts, normal, centre, edges, minY: Math.min(...verts.map((v) => v.y)) };
  } else {
    const ports = def.ports.map((o) => ({ p: at(o.p), d: V(o.d).applyQuaternion(q) }));
    const path = tubePath(piece.t).map((v) => v.clone().applyQuaternion(q).add(pos));
    const centre = path.reduce((s, v) => s.add(v), new Vector3()).divideScalar(path.length);
    let minY = Infinity;
    for (const v of path) minY = Math.min(minY, v.y);
    w = { ports, path, centre, minY };
  }
  cache.set(piece, w);
  return w;
}

/**
 * Which way the open side of a half pipe faces, or null for a closed tube. A half lying flat is
 * always put down as a gutter, open side up. Halves of a bend split along the plane it bends in.
 */
export function openWay(piece) {
  if (isFull(piece)) return null;
  const q = new Quaternion().fromArray(piece.q).normalize();
  if (piece.t === "elbow" || piece.t === "uturn") {
    const z = new Vector3(0, 0, 1).applyQuaternion(q);
    return Math.abs(z.y) > 0.9 ? UP.clone() : z;
  }
  const along = new Vector3(1, 0, 0).applyQuaternion(q);
  const straight = piece.t === "long" || piece.t === "short";
  return straight && Math.abs(along.y) < 0.1 ? UP.clone() : UP.clone().applyQuaternion(q);
}

/** Funnel bowl cross-section, hole to rim: [radius, height]. The rim is level with the chute edges. */
export const BOWL = [[0.262, 0.055], [0.268, 0.1], [0.36, 0.125], [0.55, 0.165], [0.7, 0.24], [
  0.8,
  0.36,
], [0.84, 0.5]];
export function bowlHeight(r) {
  const i = BOWL.findIndex((p) => p[0] >= r);
  if (i < 1) return i < 0 ? BOWL.at(-1)[1] : BOWL[1][1];
  const [a, b] = [BOWL[i - 1], BOWL[i]];
  return a[1] + ((b[1] - a[1]) * (r - a[0])) / (b[0] - a[0]);
}
/** Middle of the funnel chute, from its mouth to where it runs along the bowl wall. */
export function chuteLine(n) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const u = i / n;
    return new Vector3(1.5 - 1.5 * u, 0.5, 0.5 * u * u * (3 - 2 * u));
  });
}

const paths = {};
/** Local centre line of a tube from port 0 to port 1. */
export function tubePath(t) {
  if (paths[t]) return paths[t];
  const out = [];
  const N = 24;
  const push = (x, y, z = 0) => out.push(new Vector3(x, y, z));
  if (t === "long" || t === "short") {
    const h = t === "long" ? 1 : 0.5;
    for (let i = 0; i <= 8; i++) push(-h + (2 * h * i) / 8, 0);
  } else if (t === "elbow") {
    // Quarter circle about the corner shared by the two faces.
    for (let i = 0; i <= N; i++) {
      const a = Math.PI + (i / N) * (Math.PI / 2);
      push(0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a));
    }
  } else if (t === "uturn") {
    for (let i = 0; i <= N; i++) {
      const a = -Math.PI / 2 + (i / N) * Math.PI;
      push(0.5 * Math.cos(a), 0.5 * Math.sin(a));
    }
  } else if (t === "slope") {
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      push(-1 + 2 * u, 0.5 - u * u * (3 - 2 * u));
    }
  } else if (t === "funnel") {
    const ride = 0.165; // marble radius: its centre rides this far above the plastic
    for (const p of chuteLine(12)) push(p.x, 0.5 - 0.09 * (1 - p.x / 1.5), p.z);
    const turns = 3.25;
    for (let i = 1; i <= 90; i++) {
      const u = i / 90;
      const a = Math.PI / 2 + u * turns * 2 * Math.PI;
      const r = 0.5 * (1 - u) + 0.015 * u;
      push(r * Math.cos(a), Math.min(bowlHeight(r) + ride, 0.41), r * Math.sin(a));
    }
    push(0, 0, 0);
  }
  return (paths[t] = out);
}

export const key = (v) => [v.x, v.y, v.z].map((n) => Math.round(n * 64)).join();

// ---------- snapping ----------

const DEG = 180 / Math.PI;
const LEAN = {
  tri: Math.acos(0.5 / (Math.sqrt(3) / 2)) * DEG,
  tall: Math.acos(0.5 / PIECES.tall.poly[2][1]) * DEG,
};

/** Fold angles worth offering: 0 is flat, 90 is a right-angle fold towards the host normal. */
function foldAngles(t, hostNormal, out) {
  const lying = Math.abs(hostNormal.y) > 0.99;
  const top = out.y > 0.99;
  const common = [90, -90, 0];
  let list;
  const lean = LEAN[t];
  if (lying) {
    list = lean ? [180 - lean, -(180 - lean), 90, -90, 0] : common;
  } else if (top) {
    list = lean ? [90 - lean, -(90 - lean), 0, 90, -90] : [0, 90, -90];
  } else {
    list = common;
  }
  const extra = [45, -45, 60, -60, 120, -120, 135, -135, 109.4712, -109.4712];
  if (lean) extra.unshift(90 - lean, lean - 90, 180 - lean, lean - 180);
  return [...new Set([...list, ...extra].map((a) => Math.round(a * 1e4) / 1e4))];
}

/** Pose placing edge `ei` of panel type `t` along a host edge, folded by `deg`. */
export function attachPanel(t, ei, flip, hostEdge, hostNormal, deg, align = 0) {
  const poly = PIECES[t].poly;
  const a = V(poly[ei]);
  const b = V(poly[(ei + 1) % poly.length]);
  const eLocal = b.clone().sub(a);
  const len = eLocal.length();
  eLocal.divideScalar(len);
  const inLocal = new Vector3(0, 0, 1).cross(eLocal);
  const th = deg / DEG;
  const u = hostEdge.out.clone().multiplyScalar(Math.cos(th)).addScaledVector(
    hostNormal,
    Math.sin(th),
  );
  const e = hostEdge.dir.clone().multiplyScalar(flip ? 1 : -1);
  const n = e.clone().cross(u);
  // Local basis (eLocal, inLocal, z) maps to world (e, u, n).
  const m = new Matrix4().makeBasis(e, u, n)
    .multiply(new Matrix4().makeBasis(eLocal, inLocal, new Vector3(0, 0, 1)).transpose());
  const quat = new Quaternion().setFromRotationMatrix(m).normalize();
  // Slide along the host edge: 0 = start at host a, 1 = finish at host b.
  const slack = hostEdge.len - len;
  const start = hostEdge.a.clone().addScaledVector(hostEdge.dir, slack * align + (flip ? 0 : len));
  const pos = start.sub(a.applyQuaternion(quat));
  return { pos, quat };
}

/** Distinct (edge, flip) ways to present a panel type to a host edge. */
export function edgeChoices(t) {
  if (t === "right") {
    return [[0, false], [0, true], [2, false], [2, true], [1, false]]
      .filter((c, i, a) => a.findIndex((d) => d[0] === c[0] && d[1] === c[1]) === i);
  }
  if (t === "tall") return [[0, false], [1, false], [2, false]];
  return [[0, false]];
}

/** All ranked snap poses for a panel next to `host` near `point`. */
export function panelSnaps(t, c, host, point, pieces, edgeChoice = 0) {
  const w = world(host);
  let best = null;
  let bestD = Infinity;
  for (const e of w.edges) {
    const s = Math.max(0, Math.min(e.len, point.clone().sub(e.a).dot(e.dir)));
    const d = point.distanceTo(e.a.clone().addScaledVector(e.dir, s));
    if (d < bestD) {
      bestD = d;
      best = { e, s };
    }
  }
  const { e, s } = best;
  const choices = edgeChoices(t);
  const [ei, flip] = choices[edgeChoice % choices.length];
  const poly = PIECES[t].poly;
  const len = V(poly[(ei + 1) % poly.length]).sub(V(poly[ei])).length();
  // The pointer picks which end of a longer edge to line up with.
  const align = Math.abs(len - e.len) < EPS
    ? 0
    : (len < e.len ? s > e.len / 2 : s < e.len / 2)
    ? 1
    : 0;
  const out = [];
  foldAngles(t, w.normal, e.out).forEach((deg, i) => {
    const { pos, quat } = attachPanel(t, ei, flip, e, w.normal, deg, align);
    const piece = makePiece(t, c, pos, quat);
    if (world(piece).minY < -EPS || clashes(piece, pieces)) return;
    out.push({ piece, id: `f${deg}`, score: sharedEdges(piece, pieces) * 10 - i });
  });
  return out.sort((a, b) => b.score - a.score);
}

const AXES = [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1], [0, 1, 0], [0, -1, 0]].map(V);

/** Every pose of tube `t` that joins port position `p`, where `d` points into the new tube. */
export function tubeSnaps(t, c, p, d, pieces, full) {
  const def = PIECES[t];
  const out = [];
  const seen = new Set();
  def.ports.forEach((port, k) => {
    const dl = V(port.d);
    const side = Math.abs(dl.x) > 0.5 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
    const third = dl.clone().cross(side);
    const target = d.clone().negate();
    for (const ax of AXES) {
      if (Math.abs(ax.dot(target)) > 0.01) continue;
      const m = new Matrix4().makeBasis(target, ax, target.clone().cross(ax))
        .multiply(new Matrix4().makeBasis(dl, side, third).transpose());
      const quat = new Quaternion().setFromRotationMatrix(m).normalize();
      const pos = p.clone().sub(V(port.p).applyQuaternion(quat));
      const piece = makePiece(t, c, pos, quat, full);
      if (!tubeUpright(piece) || world(piece).minY < -EPS) continue;
      const w = world(piece);
      const open = openWay(piece);
      const sig = [...w.path.map(key)].sort().join("|") + (open ? key(open) : "");
      if (seen.has(sig) || clashes(piece, pieces)) continue;
      seen.add(sig);
      const other = w.ports[1 - k];
      const drop = p.y - other.p.y;
      out.push({
        piece,
        id: `t${k}${key(ax)}`,
        score: (drop > 0.1 ? 2 : drop < -0.1 ? -2 : 0) - k * 0.1 +
          (open && open.y < 0.9 ? -5 : 0), // a gutter on its side holds no marble
      });
    }
  });
  return out.sort((a, b) => b.score - a.score);
}

/** Slopes and funnels only work one way up. */
export function tubeUpright(piece) {
  if (piece.t !== "slope" && piece.t !== "funnel") return true;
  const y = UP.clone().applyQuaternion(new Quaternion().fromArray(piece.q));
  return y.y > 0.99;
}

/** Poses for a piece put straight on the play mat, near `pt`. */
export function groundSnaps(t, c, pt, pieces, full) {
  const X = new Vector3(1, 0, 0);
  const Z = new Vector3(0, 0, 1);
  const out = [];
  if (isInsert(t)) return out;
  const add = (x, y, pos, id) => {
    const o = pose(x, y, x.clone().cross(y), pos);
    const piece = makePiece(t, c, o.pos, o.quat, full);
    const min = world(piece).minY;
    if (min < -EPS || clashes(piece, pieces)) return;
    out.push({ piece, id, score: -out.length });
  };
  const cx = Math.floor(pt.x) + 0.5;
  const cz = Math.floor(pt.z) + 0.5;
  const dirs = [X, Z.clone().negate(), X.clone().negate(), Z];
  if (isPanel(t)) {
    const h = t === "large" ? 1 : 0.5;
    const mx = t === "large" ? Math.round(pt.x) : cx;
    const mz = t === "large" ? Math.round(pt.z) : cz;
    const sq = PIECES[t].poly.length === 4;
    if (sq) {
      add(X, Z.clone().negate(), new Vector3(mx, 0, mz), "g0");
      add(X, UP, new Vector3(mx, h, Math.round(pt.z)), "g1");
      add(Z, UP, new Vector3(Math.round(pt.x), h, mz), "g2");
    } else {
      const off = t === "right" ? 0.5 : 0;
      dirs.forEach((d, i) => {
        const y = UP.clone().cross(d);
        const base = new Vector3(cx, 0, cz).addScaledVector(y, -0.5).addScaledVector(d, -off);
        add(d, y, base, `g${i}`);
      });
      [X, Z].forEach((d, i) => {
        const p = new Vector3(i ? Math.round(pt.x) : cx, 0, i ? cz : Math.round(pt.z));
        add(d, UP, p.addScaledVector(d, -off), `gs${i}`);
      });
    }
    return out;
  }
  if (t === "funnel") {
    dirs.forEach((d, i) => add(d, UP, new Vector3(cx, 0, cz), `g${i}`));
    return out;
  }
  const straight = t === "long" || t === "short";
  const h = t === "long" ? 1 : 0.5;
  if (straight) {
    // A tube stands up as a column; a single half is laid down as a gutter first.
    const stand = () => {
      const faces = full === false ? dirs : [X.clone().negate()];
      faces.forEach((d, i) => add(UP, d, new Vector3(cx, h, cz), i ? `gu${i}` : "g0"));
    };
    if (full !== false) stand();
    dirs.slice(0, 2).forEach((d, i) => {
      const p = new Vector3(cx, 0.5, cz);
      if (t === "long") p.addScaledVector(d, 0.5);
      add(d, UP, p, `g${i + 1}`);
    });
    if (full === false) stand();
  } else if (t === "slope") {
    dirs.forEach((d, i) => add(d, UP, new Vector3(cx, 1, cz).addScaledVector(d, 0.5), `g${i}`));
  } else {
    const upright = () =>
      dirs.forEach((d, i) => {
        const p = new Vector3(cx, t === "elbow" ? 0.5 : 1, cz);
        if (t === "uturn") p.addScaledVector(d, -0.5);
        add(d, UP, p, `g${i}`);
        // The other half of the same upright bend.
        if (full === false) {
          t === "elbow" ? add(UP, d, p, `gm${i}`) : add(d, UP.clone().negate(), p, `gm${i}`);
        }
      });
    const flat = () =>
      dirs.forEach((d, i) => {
        const y = UP.clone().cross(d);
        const p = new Vector3(cx, 0.5, cz);
        if (t === "uturn") p.addScaledVector(d, -0.5).addScaledVector(y, 0.5);
        add(d, y, p, `gf${i}`);
      });
    if (full === false) flat();
    upright();
    if (full !== false) flat();
  }
  return out;
}

/** Ring tile centred on a tube port. */
export function ringAt(c, p, d) {
  const y = Math.abs(d.y) > 0.5 ? new Vector3(0, 0, -1) : UP.clone();
  const o = pose(y.clone().cross(d), y, d.clone(), p);
  return makePiece("ring", c, o.pos, o.quat);
}

// ---------- windows and doors ----------

const sameSpot = (a, b) =>
  a.p.every((v, i) => Math.abs(v - b.p[i]) < 0.05) &&
  Math.abs(facing(a).dot(facing(b))) > 0.99;
const facing = (p) =>
  new Vector3(0, 0, 1).applyQuaternion(new Quaternion().fromArray(p.q).normalize());

/** The clear tile an insert is clipped into. */
export const frameOf = (insert, pieces) =>
  pieces.find((p) => p.t === "frame" && sameSpot(p, insert));
/** The windows and doors clipped into a clear tile. */
export const insertsIn = (frame, pieces) =>
  frame.t === "frame" ? pieces.filter((p) => isInsert(p.t) && sameSpot(p, frame)) : [];

/** Clip an insert into a clear tile the right way up. `side` 1 faces the way the tile does. */
export function insertOn(frame, insert, side = 1) {
  const w = world(frame);
  const n = w.normal.clone().multiplyScalar(side);
  const up = w.edges.map((e) => e.dir).reduce((a, b) => (b.y > a.y + 0.01 ? b : a));
  const o = pose(up.clone().cross(n), up, n, V(frame.p));
  return { ...insert, ...makePiece(insert.t, insert.c, o.pos, o.quat) };
}

/** Move the windows and doors of one clear tile along with it to its new place. */
export const carryInserts = (from, to, inserts) =>
  inserts.map((p) => insertOn(to, p, Math.sign(facing(p).dot(facing(from)))));

/** Ways to clip a window or door into a clear tile. Doors hang on the side nearer the pointer. */
export function insertSnaps(t, c, frame, point, pieces, style = 0) {
  const free = (piece) => !clashes(piece, pieces);
  if (t === "window") {
    return Array.from({ length: STYLES }, (_, i) => (style + i) % STYLES)
      .map((s) => ({ piece: insertOn(frame, { t, c, style: s }), id: `w${s}` }))
      .filter((s) => free(s.piece));
  }
  const across = insertOn(frame, { t, c });
  const x = new Vector3(1, 0, 0).applyQuaternion(new Quaternion().fromArray(across.q));
  const near = point.clone().sub(V(frame.p)).dot(x) > 0;
  for (const right of [near, !near]) {
    const found = [[1, 1], [2, 1], [0, 1], [1, -1], [2, -1]].map(([open, side]) => ({
      // Seen from behind, left and right swap over.
      piece: insertOn(frame, { t, c, style, open, right: side > 0 ? right : !right }, side),
      id: `d${open}${side}`,
    })).filter((s) => world(s.piece).minY > -EPS && free(s.piece));
    if (found.length) return found;
  }
  return [];
}

// ---------- relationships ----------

function sharedEdges(piece, pieces) {
  const mine = world(piece).edges.map((e) => [key(e.a), key(e.b)].sort().join("/"));
  let n = 0;
  for (const o of pieces) {
    if (!isPanel(o.t)) continue;
    for (const e of world(o).edges) if (mine.includes([key(e.a), key(e.b)].sort().join("/"))) n++;
  }
  return n;
}

function inside(w, pt, margin) {
  return w.edges.every((e) => pt.clone().sub(e.a).dot(e.out) < -margin);
}

/** Where segment ab crosses the inside of a panel, or null. */
function pierce(a, b, w, margin) {
  const da = a.clone().sub(w.edges[0].a).dot(w.normal);
  const db = b.clone().sub(w.edges[0].a).dot(w.normal);
  if (da * db >= 0 || Math.abs(da) < 0.02 || Math.abs(db) < 0.02) return null;
  const pt = a.clone().lerp(b, da / (da - db));
  return inside(w, pt, margin) ? pt : null;
}

function panelsClash(A, B) {
  if (A.centre.distanceTo(B.centre) > 3.2) return false;
  if (
    Math.abs(A.normal.dot(B.normal)) > 0.9995 &&
    Math.abs(B.centre.clone().sub(A.centre).dot(A.normal)) < 0.02
  ) {
    // Coplanar: separating-axis test.
    for (const e of [...A.edges, ...B.edges]) {
      const range = (w) => {
        const s = w.verts.map((v) => v.dot(e.out));
        return [Math.min(...s), Math.max(...s)];
      };
      const [a0, a1] = range(A);
      const [b0, b1] = range(B);
      if (a1 < b0 + 0.02 || b1 < a0 + 0.02) return false;
    }
    return true;
  }
  return A.edges.some((e) => pierce(e.a, e.b, B, 0.03)) ||
    B.edges.some((e) => pierce(e.a, e.b, A, 0.03));
}

const TUBE_REACH = 0.2; // a tile this close to the middle of a pipe would cut into its wall
function tubePanelClash(tube, T, panel, P) {
  if (T.centre.distanceTo(P.centre) > 3.5) return false;
  const path = T.path;
  // Overlapping spans, so a tile standing exactly on a point of the path is still crossed.
  for (let i = 1; i < path.length; i++) {
    const hit = pierce(path[i - 1], path[Math.min(i + 1, path.length - 1)], P, -TUBE_REACH);
    if (hit && !(PIECES[panel.t].hole && hit.distanceTo(P.centre) < 0.1)) return true;
  }
  if (tube.t === "funnel") {
    // The tray is wide: nothing may stand up through it.
    const rim = T.ports[1].p.clone().add(new Vector3(0, 0.25, 0));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 2 * Math.PI;
      const q = rim.clone().add(new Vector3(0.7 * Math.cos(a), 0, 0.7 * Math.sin(a)));
      if (pierce(rim, q, P, 0)) return true;
    }
  }
  return false;
}

function tubesClash(A, B) {
  if (A.centre.distanceTo(B.centre) > 4) return false;
  const nearShared = A.ports.flatMap((a) =>
    B.ports.filter((b) => a.p.distanceTo(b.p) < 0.05).map(() => a.p)
  );
  for (const v of A.path) {
    if (nearShared.some((s) => s.distanceTo(v) < 0.55)) continue;
    for (const u of B.path) if (u.distanceTo(v) < 0.42) return true;
  }
  // Two tubes on the same port must sit on opposite sides of it.
  return A.ports.some((a) =>
    B.ports.some((b) => a.p.distanceTo(b.p) < 0.05 && a.d.dot(b.d) > -0.9)
  );
}

export function clash(a, b) {
  const pa = isPanel(a.t);
  const pb = isPanel(b.t);
  const A = world(a);
  const B = world(b);
  if (isInsert(a.t) || isInsert(b.t)) {
    if (sameSpot(a, b)) {
      if (a.t === "frame" || b.t === "frame") return false;
      // A pair of doors shares a tile if they hang on opposite sides.
      return a.t !== "door" || b.t !== "door" ||
        placement(a).pos.distanceTo(placement(b).pos) < 0.1;
    }
    if (isTube(a.t)) return tubePanelClash(a, A, b, B);
    if (isTube(b.t)) return tubePanelClash(b, B, a, A);
    return panelsClash(A, B);
  }
  if (pa && pb) return panelsClash(A, B);
  if (pa) return tubePanelClash(b, B, a, A);
  if (pb) return tubePanelClash(a, A, b, B);
  return tubesClash(A, B);
}
export const clashes = (piece, pieces) => pieces.some((o) => o !== piece && clash(piece, o));

function edgesTouch(A, B) {
  for (const e of A.edges) {
    for (const f of B.edges) {
      if (Math.abs(e.dir.dot(f.dir)) < 0.999) continue;
      const rel = f.a.clone().sub(e.a);
      if (rel.clone().addScaledVector(e.dir, -rel.dot(e.dir)).length() > 0.03) continue;
      const s = [f.a, f.b].map((v) => v.clone().sub(e.a).dot(e.dir)).sort((x, y) => x - y);
      if (Math.min(e.len, s[1]) - Math.max(0, s[0]) > 0.3) return true;
    }
  }
  return false;
}

export function joined(a, b) {
  if (isInsert(a.t) || isInsert(b.t)) return (a.t === "frame" || b.t === "frame") && sameSpot(a, b);
  const pa = isPanel(a.t);
  const pb = isPanel(b.t);
  const A = world(a);
  const B = world(b);
  if (pa && pb) return A.centre.distanceTo(B.centre) < 3.2 && edgesTouch(A, B);
  if (!pa && !pb) return A.ports.some((p) => B.ports.some((q) => p.p.distanceTo(q.p) < 0.05));
  const [tube, panel, type] = pa ? [B, A, a.t] : [A, B, b.t];
  return type === "ring" &&
    tube.ports.some((p) =>
      p.p.distanceTo(panel.centre) < 0.05 && Math.abs(p.d.dot(panel.normal)) > 0.99
    );
}

/** Other ways a placed piece could sit where it is: same neighbour, turned or folded differently. */
export function turnsFor(piece, others) {
  const w = world(piece);
  if (isInsert(piece.t)) {
    const frame = frameOf(piece, others);
    if (!frame) return [];
    const list = insertSnaps(piece.t, piece.c, frame, placement(piece).pos, others, piece.style);
    return list.map((s) => s.piece);
  }
  const full = comesInHalves(piece.t) ? isFull(piece) : undefined;
  let fallback = [];
  // Use the first neighbour whose options include where the piece is now.
  const offer = (snaps) => {
    const list = snaps.map((s) => s.piece);
    if (list.length > fallback.length) fallback = list;
    return list.length > 1 && list.some((p) => samePlace(p, piece)) ? list : null;
  };
  for (const host of others.filter((o) => joined(piece, o))) {
    const h = world(host);
    if (isPanel(piece.t) && isPanel(host.t)) {
      for (const edge of h.edges.filter((e) => edgesTouch({ edges: [e] }, w))) {
        // Lean towards the piece, so tiles of different sizes line up at the same end.
        const point = edge.a.clone().add(edge.b).multiplyScalar(0.5);
        const along = w.centre.clone().sub(point).dot(edge.dir);
        point.addScaledVector(edge.dir, Math.max(-0.2, Math.min(0.2, along)));
        const found = offer(
          edgeChoices(piece.t).flatMap((_, i) =>
            panelSnaps(piece.t, piece.c, host, point, others, i)
          ),
        );
        if (found) return found;
      }
    } else if (!isPanel(piece.t)) {
      const spots = isPanel(host.t) ? [h.centre] : h.ports.map((o) => o.p);
      const port = w.ports.find((o) => spots.some((p) => p.distanceTo(o.p) < 0.05));
      const found = offer(
        tubeSnaps(piece.t, piece.c, port.p, port.d.clone().negate(), others, full),
      );
      if (found) return found;
    }
  }
  return (w.minY < 0.02 && offer(groundSnaps(piece.t, piece.c, w.centre, others, full))) ||
    fallback;
}

/** Same type in the same place, whichever way round a symmetric tile was described. */
export function samePlace(a, b) {
  const spots = (p) => {
    const open = isTube(p.t) && openWay(p);
    return (world(p).verts ?? world(p).path).map(key).sort().join("|") +
      (open ? key(open) : "") + (p.style ?? "");
  };
  return a.t === b.t && spots(a) === spots(b);
}

/** Groups of pieces that hold together. */
export function components(pieces) {
  const parent = pieces.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < pieces.length; i++) {
    for (let j = 0; j < i; j++) {
      if (find(i) !== find(j) && joined(pieces[i], pieces[j])) parent[find(i)] = find(j);
    }
  }
  const groups = {};
  pieces.forEach((p, i) => (groups[find(i)] ??= []).push(p));
  return Object.values(groups);
}

function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const h = [];
    for (const q of list) {
      while (h.length > 1) {
        const [a, b] = h.slice(-2);
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
        h.pop();
      }
      h.push(q);
    }
    h.pop();
    return h;
  };
  return p.length < 3 ? p : [...half(p), ...half([...p].reverse())];
}

/** The end of a pipe lying on the mat: its middle is half a tile up, level with a ring tile. */
const lying = (port) => port.p.y < 0.51 && Math.abs(port.d.y) < 0.1;

/** Does the group's centre of mass sit over its footprint (with a little magnet grace)? */
export function balanced(group, grace = 0.15) {
  const com = new Vector3();
  let m = 0;
  const feet = [];
  for (const p of group) {
    const w = world(p);
    const mass = PIECES[p.t].area ?? PIECES[p.t].mass;
    com.addScaledVector(w.centre, mass);
    m += mass;
    if (!isTube(p.t)) { for (const v of w.verts) if (v.y < 0.02) feet.push([v.x, v.z]); }
    else {
      for (const o of w.ports) {
        if (o.p.y < 0.02 || lying(o)) {
          for (const [x, z] of [[-1, -1], [1, 1], [1, -1], [-1, 1]]) {
            feet.push([o.p.x + x * 0.3, o.p.z + z * 0.3]);
          }
        }
      }
    }
  }
  if (!feet.length) return false;
  com.divideScalar(m);
  const h = hull(feet);
  if (h.length < 3) {
    const [a, b = a] = [h[0], h[h.length - 1]];
    const d = [b[0] - a[0], b[1] - a[1]];
    const l2 = d[0] ** 2 + d[1] ** 2 || 1;
    const s = Math.max(0, Math.min(1, ((com.x - a[0]) * d[0] + (com.z - a[1]) * d[1]) / l2));
    return Math.hypot(com.x - a[0] - s * d[0], com.z - a[1] - s * d[1]) <= grace;
  }
  return h.every((a, i) => {
    const b = h[(i + 1) % h.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return ((b[0] - a[0]) * (com.z - a[1]) - (b[1] - a[1]) * (com.x - a[0])) / l >= -grace;
  });
}

const touchesFloor = (p) => world(p).minY < 0.02 || !!world(p).ports?.some(lying);

/** Problems a builder would hit on the carpet. */
export function check(pieces) {
  const floating = [];
  const wobbly = [];
  for (const g of components(pieces)) {
    if (!g.some(touchesFloor)) floating.push(...g);
    else if (!balanced(g)) wobbly.push(...g);
  }
  const rings = pieces.filter((p) => p.t === "ring");
  const bare = [];
  const split = []; // pipes that would come apart
  for (const p of pieces) {
    if (!isTube(p.t)) continue;
    // The two halves of a full pipe only sit together: the ring tile at each end is what holds
    // them. A single half needs one only where it meets another pipe.
    const pair = isFull(p);
    for (const o of world(p).ports) {
      const mate = pieces.some((q) =>
        q !== p && isTube(q.t) && world(q).ports.some((r) => r.p.distanceTo(o.p) < 0.05)
      );
      if ((pair || mate) && !rings.some((r) => world(r).centre.distanceTo(o.p) < 0.05)) {
        bare.push(o.p);
        split.push(p);
      }
    }
  }
  return { floating, wobbly, split, bareEnds: new Set(bare.map(key)).size };
}

/** Order pieces the way hands would: from the floor up, each touching something already placed. */
export function buildOrder(pieces) {
  const left = [...pieces].sort((a, b) =>
    world(a).minY - world(b).minY || world(a).centre.y - world(b).centre.y
  );
  const done = [];
  while (left.length) {
    const lowest = world(left[0]).minY;
    let i = left.findIndex((p) => world(p).minY < lowest + 0.6 && done.some((d) => joined(p, d)));
    if (i < 0) i = left.findIndex(touchesFloor);
    if (i < 0) i = left.findIndex((p) => done.some((d) => joined(p, d)));
    done.push(left.splice(Math.max(i, 0), 1)[0]);
  }
  return done;
}

export { UP };
