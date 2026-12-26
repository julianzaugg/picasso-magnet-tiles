// Everything three.js: piece meshes, lights, camera, thumbnails and the rolling marbles.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { COLOURS, comesInHalves, isFull, LEAF, OPENING, PIECES, STYLES } from "./pieces.js";
import { BOWL, chuteLine, openWay, placement, tubePath, world } from "./geometry.js";
import { MARBLE_R, Marbles } from "./physics.js";

const { devicePixelRatio, document, getComputedStyle, ResizeObserver } = globalThis;

const THICK = 0.075;
const TUBE_R = 0.26;
const COLLAR_R = 0.37;
// Ring tiles have eight small sockets around the hole; pipe pegs click into them.
export const SOCKETS = { at: 0.32, r: 0.034, count: 8 };
export const SEAT = 0.055; // tubes stop this far short of the tile centre, where their end ring sits

// ---------- geometry ----------

/** Shrink a convex polygon by `d` on every side. */
function inset(poly, d) {
  const n = poly.length;
  return poly.map((p, i) => {
    const a = poly[(i + n - 1) % n];
    const b = poly[(i + 1) % n];
    const u = [p[0] - a[0], p[1] - a[1]];
    const w = [b[0] - p[0], b[1] - p[1]];
    const lu = Math.hypot(...u);
    const lw = Math.hypot(...w);
    const n1 = [-u[1] / lu, u[0] / lu];
    const n2 = [-w[1] / lw, w[0] / lw];
    const k = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}
const vec2 = (l) => l.map(([x, y]) => new THREE.Vector2(x, y));

function slab(outer, holes, depth, bevel = 0) {
  const s = new THREE.Shape(vec2(outer));
  for (const h of holes) s.holes.push(h);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: depth - 2 * bevel,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 28,
  });
  g.translate(0, 0, -(depth - 2 * bevel) / 2);
  return g;
}
const circle = (r, x = 0, y = 0) => new THREE.Path().absarc(x, y, r, 0, Math.PI * 2, true);

function panelGeometry(t) {
  const { poly, hole, opening } = PIECES[t];
  const rim = 0.085;
  const inner = inset(poly, rim);
  const frame = [slab(inset(poly, 0.018), [new THREE.Path(vec2(inner))], THICK, 0.008)];
  const sockets = hole
    ? Array.from({ length: SOCKETS.count }, (_, i) => {
      const a = (i / SOCKETS.count) * Math.PI * 2;
      return [SOCKETS.at * Math.cos(a), SOCKETS.at * Math.sin(a)];
    })
    : [];
  const holes = hole ? [circle(hole), ...sockets.map(([x, y]) => circle(SOCKETS.r, x, y))] : [];
  const glass = slab(inner, holes, 0.03);
  if (hole) {
    // Raised rings: round the hole, round the outside of the sockets, and round each socket.
    const band = (r, width, x = 0, y = 0, depth = 0.055) => {
      const s = new THREE.Shape().absarc(x, y, r + width, 0, Math.PI * 2);
      s.holes.push(circle(r, x, y));
      const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 28 });
      return g.translate(0, 0, -depth / 2);
    };
    frame.push(band(hole, 0.022), band(0.366, 0.011, 0, 0, 0.045));
    for (const [x, y] of sockets) frame.push(band(SOCKETS.r, 0.013, x, y));
    // Rivets at the corners and edge middles.
    for (const x of [-0.455, 0, 0.455]) {
      for (const y of [-0.455, 0, 0.455]) {
        if (!x && !y) continue;
        const rivet = new THREE.CylinderGeometry(0.024, 0.024, THICK + 0.008, 16);
        frame.push(rivet.rotateX(Math.PI / 2).translate(x, y, 0));
      }
    }
  } else if (opening) {
    // Little clips in the corners hold a window or door.
    for (const x of [-0.455, 0, 0.455]) {
      for (const y of [-0.455, 0, 0.455]) {
        if (!x && !y) continue;
        const stud = new THREE.CylinderGeometry(0.02, 0.02, THICK + 0.006, 16);
        frame.push(stud.rotateX(Math.PI / 2).translate(x, y, 0));
      }
    }
  } else if (t === "large") {
    for (const w of [[1.8, 0.03], [0.03, 1.8]]) {
      frame.push(new THREE.BoxGeometry(w[0], w[1], 0.045));
    }
  } else {
    const o = inset(poly, 0.2);
    frame.push(slab(o, [new THREE.Path(vec2(inset(poly, 0.215)))], 0.04));
  }
  // Magnets show as dark bars inside the rim.
  const magnets = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const len = Math.hypot(dx, dy);
    const n = Math.max(2, Math.round(len * 2));
    const a = Math.atan2(dy, dx);
    for (let k = 0; k < n; k++) {
      const s = (0.12 + ((len - 0.24) * (k + 0.5)) / n) / len;
      const g = new THREE.BoxGeometry(((len - 0.24) / n) * 0.72, 0.034, THICK + 0.006);
      g.rotateZ(a);
      g.translate(p[0] + dx * s - (dy / len) * 0.047, p[1] + dy * s + (dx / len) * 0.047, 0);
      magnets.push(g);
    }
  });
  // A clear tile is only a see-through rim: nothing fills the middle.
  if (opening) return { clear: merge(frame), dark: merge(magnets) };
  return { frame: merge(frame), glass, dark: merge(magnets) };
}

// ----- windows and doors -----

const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const hole = (points) => new THREE.Path(vec2(points));
/** The curved pane at the top of an arched window. */
function archHole(width, y0, y1) {
  const p = new THREE.Path().absellipse(0, y0, width, y1 - y0, 0, Math.PI, false);
  p.closePath();
  return p;
}
/** One pane of a round window: a quarter circle set back from the cross bars. */
function quarterHole(k, r, gap) {
  const a = (k * Math.PI) / 2;
  const turn = Math.asin(gap / r);
  const p = new THREE.Path();
  const corner = Math.SQRT2 * gap;
  p.moveTo(corner * Math.cos(a + Math.PI / 4), corner * Math.sin(a + Math.PI / 4));
  p.lineTo(r * Math.cos(a + turn), r * Math.sin(a + turn)); // an arc does not join itself on
  p.absarc(0, 0, r, a + turn, a + Math.PI / 2 - turn, false);
  p.closePath();
  return p;
}
const bar = (x0, y0, x1, y1, width, depth) => {
  const g = new THREE.BoxGeometry(Math.hypot(x1 - x0, y1 - y0) + width, width, depth);
  return g.rotateZ(Math.atan2(y1 - y0, x1 - x0)).translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
};

function windowGeometry(style) {
  const o = OPENING - 0.012; // room for the rounded edge
  const e = o - 0.075;
  const g = 0.022;
  const holes = [
    // Four panes, an arch over three panes, a quilted sheet, bars, a round window, two panes.
    () =>
      [[-e, -e, -g, -g], [g, -e, e, -g], [-e, g, -g, e], [g, g, e, e]].map((r) => hole(rect(...r))),
    () => [
      ...[-1, 0, 1].map((i) => hole(rect(i * 0.215 - 0.088, 0.02 - e, i * 0.215 + 0.088, -0.02))),
      archHole(e - 0.02, 0.03, e - 0.02),
    ],
    () => [],
    () => [-2, -1, 0, 1, 2].map((i) => hole(rect(-e, i * 0.134 - 0.043, e, i * 0.134 + 0.043))),
    () => [0, 1, 2, 3].map((k) => quarterHole(k, e - 0.01, g)),
    () => [hole(rect(-e, -e, -g, e)), hole(rect(g, -e, e, e))],
  ][style]();
  const outer = rect(-o, -o, o, o);
  const frame = [slab(outer, [hole(rect(-e, -e, e, e))], 0.06, 0.006)];
  const glass = slab(rect(-e, -e, e, e), [], 0.012);
  if (style === 2) {
    for (let i = -3; i <= 3; i++) {
      // Both diagonals through the points of a grid, cut off at the frame.
      const s = i * 0.168;
      const [x0, x1] = [Math.max(-e, s - e), Math.min(e, s + e)];
      frame.push(
        bar(x0, s - x0, x1, s - x1, 0.012, 0.03),
        bar(x0, x0 - s, x1, x1 - s, 0.012, 0.03),
      );
    }
    return { frame: merge(frame), glass };
  }
  frame.push(slab(rect(-e - 0.002, -e - 0.002, e + 0.002, e + 0.002), holes, 0.04));
  return { frame: merge(frame) };
}

function doorGeometry(style) {
  const [x0, x1, y0, y1] = [0.012, LEAF - 0.006, -OPENING + 0.01, OPENING - 0.01];
  const inner = [x0 + 0.045, y0 + 0.045, x1 - 0.045, y1 - 0.045];
  const [a, b, c, d] = inner;
  const mid = (a + c) / 2;
  const w = 0.016;
  const depth = 0.036;
  const line = (p, q, r, s) => bar(p, q, r, s, w, depth);
  const half = (c - a) / 2;
  const arch = (y) => {
    const curve = new THREE.EllipseCurve(mid, y, half, half, 0, Math.PI);
    const pts = curve.getPoints(16);
    return pts.slice(1).map((p, i) => line(pts[i].x, pts[i].y, p.x, p.y));
  };
  const patterns = [
    // Panels under an arch, a long diamond, a church window, a lattice, planks, plain panels.
    () => [
      ...arch(d - half),
      line(a, d - half, c, d - half),
      line(mid, d - half, mid, d),
      line(a, 0, c, 0),
      line(mid, b, mid, 0),
    ],
    () => [line(mid, d, c, 0), line(c, 0, mid, b), line(mid, b, a, 0), line(a, 0, mid, d)],
    () => [
      ...arch(d - half),
      ...[1, 2, 3].map((i) => line(a, b + i * 0.13, c, b + i * 0.13)),
      line(a + half * 0.66, b, a + half * 0.66, d - half),
      line(c - half * 0.66, b, c - half * 0.66, d - half),
    ],
    () => {
      const step = (d - b) / 3;
      return [0, 1, 2].flatMap((i) => [
        line(a, b + i * step, c, b + (i + 1) * step),
        line(a, b + (i + 1) * step, c, b + i * step),
      ]);
    },
    () => [1, 2, 3].map((i) => line(a + (i * (c - a)) / 4, b, a + (i * (c - a)) / 4, d)),
    () => [line(a, -0.12, c, -0.12), line(a, 0.12, c, 0.12), line(mid, -0.12, mid, 0.12)],
  ];
  const frame = [
    slab(rect(x0, y0, x1, y1), [hole(rect(a, b, c, d))], 0.04, 0.004),
    ...patterns[style](),
    new THREE.BoxGeometry(0.022, 0.1, 0.075).translate(x1 - 0.022, -0.02, 0), // handle
  ];
  // Hinge pins that click into the clear tile.
  for (const y of [y0 + 0.1, y1 - 0.1]) {
    frame.push(new THREE.CylinderGeometry(0.014, 0.014, 0.07, 12).translate(0.004, y, 0));
  }
  return { frame: merge(frame), glass: slab(rect(a, b, c, d), [], 0.014) };
}
const merge = (list) =>
  mergeGeometries(list.map((g) => {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.deleteAttribute("uv");
    return flat;
  }));

/** Sweep an arc of a circle along a path that stays in a vertical or flat plane. */
function sweep(path, r, from, to, side, segs = 26, ends = {}) {
  const pos = [];
  const nor = [];
  const idx = [];
  path.forEach((p, i) => {
    const t = (i === 0 && ends.first) || (i === path.length - 1 && ends.last) ||
      path[Math.min(i + 1, path.length - 1)].clone().sub(path[Math.max(i - 1, 0)]).normalize();
    const s = side.clone().addScaledVector(t, -side.dot(t)).normalize();
    const u = s.clone().cross(t).normalize();
    for (let j = 0; j <= segs; j++) {
      const a = from + ((to - from) * j) / segs;
      const n = s.clone().multiplyScalar(Math.cos(a)).addScaledVector(u, Math.sin(a));
      nor.push(n.x, n.y, n.z);
      pos.push(p.x + r * n.x, p.y + r * n.y, p.z + r * n.z);
    }
    if (i) {
      for (let j = 0; j < segs; j++) {
        const a = (i - 1) * (segs + 1) + j;
        const b = i * (segs + 1) + j;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

function distanceToLine(p, line) {
  const seg = new THREE.Line3();
  const near = new THREE.Vector3();
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    seg.set(line[i - 1], line[i]).closestPointToPoint(p, true, near);
    best = Math.min(best, near.distanceTo(p));
  }
  return best;
}

/** Keep only the part of a surface where gap(point) is positive, cutting triangles cleanly. */
function trim(geometry, gap) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const { position, normal } = g.attributes;
  const pos = [];
  const nor = [];
  for (let i = 0; i < position.count; i += 3) {
    const corners = [0, 1, 2].map((k) => {
      const p = new THREE.Vector3().fromBufferAttribute(position, i + k);
      // A hair of overlap, so rounding can never leave a crack.
      return { p, n: new THREE.Vector3().fromBufferAttribute(normal, i + k), d: gap(p) + 0.0005 };
    });
    const kept = [];
    corners.forEach((a, k) => {
      const b = corners[(k + 1) % 3];
      if (a.d > 0) kept.push(a);
      if ((a.d > 0) !== (b.d > 0)) {
        const s = a.d / (a.d - b.d);
        kept.push({ p: a.p.clone().lerp(b.p, s), n: a.n.clone().lerp(b.n, s).normalize() });
      }
    });
    for (let k = 2; k < kept.length; k++) {
      for (const c of [kept[0], kept[k - 1], kept[k]]) {
        pos.push(c.p.x, c.p.y, c.p.z);
        nor.push(c.n.x, c.n.y, c.n.z);
      }
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return out;
}

/** Shrink a tube's centre line so it runs from end ring to end ring, keeping its curve smooth. */
function seat(t, path) {
  const fit = {
    long: (p) => p.setX(p.x * (1 - SEAT)),
    short: (p) => p.setX(p.x * (1 - 2 * SEAT)),
    slope: (p) => p.setX(p.x * (1 - SEAT)),
    elbow: (p) => p.multiplyScalar(1 - 2 * SEAT),
    uturn: (p) => p.setX(SEAT + p.x * (1 - 2 * SEAT)),
    funnel: (p) => p.setX(p.x * (1 - SEAT / 1.5)),
  }[t];
  return path.map((p) => fit(p.clone()));
}
/** Directions of travel at each end of a tube, for cutting the plastic square to its rings. */
const squareEnds = (t) => {
  const [a, b] = PIECES[t].ports.map((o) => new THREE.Vector3(...o.d));
  return { first: a.negate(), last: t === "funnel" ? null : b };
};

/** A line running alongside a path at a level distance to one side. */
function beside(path, distance) {
  return path.map((p, i) => {
    const t = path[Math.min(i + 1, path.length - 1)].clone().sub(path[Math.max(i - 1, 0)]);
    return p.clone().addScaledVector(new THREE.Vector3(-t.z, 0, t.x).normalize(), distance);
  });
}

/**
 * Collar and pegs on the end of a pipe: a flat plate that lies against a ring tile.
 * `turns` says where round the pipe each half of it starts.
 */
function collar(port, turns) {
  const d = new THREE.Vector3(...port.d);
  const side = new THREE.Vector3(0, 0, 1);
  const up = side.clone().cross(d);
  if (up.y < 0) up.negate();
  const at = (r, a, depth) =>
    new THREE.Vector3(...port.p).addScaledVector(d, -depth)
      .addScaledVector(side, r * Math.cos(a)).addScaledVector(up, r * Math.sin(a));
  const out = [];
  for (const turn of turns) {
    // Plate: a flat half ring around the mouth.
    const gap = 0.015;
    const plate = new THREE.Shape();
    plate.absarc(0, 0, COLLAR_R, turn + gap, turn + Math.PI - gap, false);
    plate.absarc(0, 0, TUBE_R - 0.008, turn + Math.PI - gap, turn + gap, true);
    const g = new THREE.ExtrudeGeometry(plate, {
      depth: 0.02,
      bevelEnabled: false,
      curveSegments: 28,
    });
    g.translate(0, 0, -0.01);
    const normal = side.clone().cross(up);
    g.applyMatrix4(new THREE.Matrix4().makeBasis(side, up, normal).setPosition(at(0, 0, SEAT)));
    out.push(g);
    // Two pairs of little pegs that click into the ring tile.
    for (const spot of [0.25, 0.75]) {
      for (const nudge of [-0.055, 0.055]) {
        const peg = new THREE.CapsuleGeometry(0.01, 0.03, 4, 8);
        peg.applyQuaternion(
          new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d),
        );
        const p = at(SOCKETS.at, turn + Math.PI * spot + nudge, 0.028);
        out.push(peg.translate(p.x, p.y, p.z));
      }
    }
  }
  return out;
}

/** `half` draws one moulded half on its own, rather than the pair that makes a tube. */
function tubeGeometry(t, half) {
  const Z = new THREE.Vector3(0, 0, 1);
  const { ports } = PIECES[t];
  const whole = comesInHalves(t) && !half;
  // Straight pipes and slopes split into top and bottom. Bends split along the plane they bend in.
  const bend = t === "elbow" || t === "uturn";
  const from = bend ? Math.PI / 2 : Math.PI;
  const turns = whole ? [from, from + Math.PI] : [from];
  const frame = [];
  let glass;
  const bead = (points, r) =>
    sweep(points, r, 0, Math.PI * 2, bend ? Z : new THREE.Vector3(0.01, 1, 0), 10);
  frame.push(...collar(ports[0], turns));
  if (t === "funnel") {
    // The tray's hole has a plain round lip that sits in the ring tile below.
    const lip = new THREE.TorusGeometry(TUBE_R, 0.02, 12, 56);
    lip.rotateX(Math.PI / 2);
    frame.push(lip.translate(0, SEAT, 0));
  } else frame.push(...collar(ports[1], turns));
  if (t === "funnel") {
    // One moulded piece: bowl and chute are each trimmed exactly where they enter the other,
    // so the wall opens into the chute and a single rim follows both.
    const line = seat(t, chuteLine(72));
    const rimR = BOWL.at(-1)[0];
    const profile = new THREE.SplineCurve(vec2(BOWL)).getPoints(60);
    const radiusAt = (y) => {
      const i = profile.findIndex((p) => p.y >= y);
      if (i < 1) return i < 0 ? rimR : profile[0].x;
      const [p, q] = [profile[i - 1], profile[i]];
      return p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y || 1);
    };
    const outsideChute = (p) => distanceToLine(p, line) - TUBE_R;
    const outsideBowl = (p) => Math.hypot(p.x, p.z) - radiusAt(p.y);
    glass = [
      trim(new THREE.LatheGeometry(profile, 160), outsideChute),
      trim(sweep(line, TUBE_R, 0, Math.PI, Z, 40, squareEnds(t)), outsideBowl),
    ];

    // The rim: along one chute edge, round the bowl, and back along the other edge.
    const corners = [1, -1].map((side) => {
      const edge = beside(line, side * TUBE_R);
      const i = edge.findIndex((p) => Math.hypot(p.x, p.z) < rimR);
      const [p, q] = [edge[i - 1], edge[i]].map((e) => Math.hypot(e.x, e.z) - rimR);
      const corner = edge[i - 1].clone().lerp(edge[i], p / (p - q));
      return { edge: [...edge.slice(0, i), corner], corner, angle: Math.atan2(corner.z, corner.x) };
    }).sort((p, q) => p.angle - q.angle);
    const [from, to] = [corners[1].angle, corners[0].angle + Math.PI * 2];
    const round = Array.from({ length: 200 }, (_, i) => {
      const a = from + ((to - from) * i) / 199;
      return new THREE.Vector3(rimR * Math.cos(a), 0.5, rimR * Math.sin(a));
    });
    frame.push(
      bead([...corners[1].edge, ...round.slice(1, -1), ...corners[0].edge.toReversed()], 0.014),
    );
    for (const { corner } of corners) {
      const joint = new THREE.SphereGeometry(0.014, 16, 12);
      frame.push(joint.translate(corner.x, corner.y, corner.z));
    }
  } else {
    // The edges of the halves show as fine lines.
    const path = seat(t, tubePath(t));
    glass = [
      sweep(
        path,
        TUBE_R,
        from,
        from + Math.PI * (whole ? 2 : 1),
        Z,
        whole ? 48 : 28,
        squareEnds(t),
      ),
    ];
    const ends = squareEnds(t);
    for (const side of [1, -1]) {
      const edge = path.map((p, i) => {
        if (!bend) return p.clone().addScaledVector(Z, side * TUBE_R);
        const along = i === 0
          ? ends.first
          : i === path.length - 1
          ? ends.last
          : path[i + 1].clone().sub(path[i - 1]).normalize();
        return p.clone().addScaledVector(Z.clone().cross(along), side * TUBE_R);
      });
      frame.push(bead(edge, 0.009));
    }
  }
  return { frame: merge(frame), glass: merge(glass) };
}

const geos = {};
/** Shapes for a piece type, by material. `variant` is a half pipe (true) or a pattern number. */
export function geo(t, variant = 0) {
  const { kind } = PIECES[t];
  return geos[`${t}/${variant}`] ??= kind === "panel"
    ? panelGeometry(t)
    : t === "window"
    ? windowGeometry(variant % STYLES)
    : t === "door"
    ? doorGeometry(variant % STYLES)
    : tubeGeometry(t, variant === true);
}

// ---------- materials ----------

const mats = new Map();
function material(role, colour, look) {
  const id = `${role}/${colour}/${look}`;
  if (mats.has(id)) return mats.get(id);
  const base = new THREE.Color(
    role === "dark" ? (look === "lit" ? "#ffffff" : "#2a2730") : COLOURS[colour],
  );
  if (look === "pale") base.lerp(new THREE.Color("#ffffff"), 0.5);
  const ghost = look === "ghost";
  const seeThrough = role === "glass" || role === "clear";
  const m = new THREE.MeshStandardMaterial({
    color: base,
    roughness: role === "dark" ? 0.5 : 0.16,
    metalness: 0,
    transparent: seeThrough || ghost,
    opacity: role === "clear"
      ? (ghost ? 0.4 : look === "pale" ? 0.35 : 0.55)
      : ghost
      ? (role === "glass" ? 0.32 : 0.6)
      : role === "glass"
      ? (look === "pale" ? 0.4 : 0.52)
      : 1,
    depthWrite: !seeThrough && !ghost,
    side: role === "glass" ? THREE.DoubleSide : THREE.FrontSide,
    envMapIntensity: role === "glass" ? 0.9 : 0.6,
  });
  if (role !== "dark") {
    m.emissive = base.clone();
    m.emissiveIntensity = look === "lit" ? 0.5 : 0.12;
    if (look === "lit") m.emissive.lerp(new THREE.Color("#ffffff"), 0.45);
    if (look === "warn") {
      m.emissive = new THREE.Color("#ff0033");
      m.emissiveIntensity = 0.7;
    }
  }
  mats.set(id, m);
  return m;
}

const openingShape = new THREE.BoxGeometry(2 * OPENING, 2 * OPENING, 0.02);
export function pieceMesh(piece, look = "solid") {
  const g = new THREE.Group();
  const half = comesInHalves(piece.t) && !isFull(piece);
  const shapes = geo(piece.t, half || (piece.style ?? 0));
  const { pos, quat } = placement(piece);
  // Halves are modelled open along +Y (straight) or +Z (bends): turn them to face the right way.
  const open = half && openWay(piece).applyQuaternion(quat.clone().invert());
  for (const role of ["frame", "clear", "dark", "glass"]) {
    if (!shapes[role]) continue;
    const m = new THREE.Mesh(shapes[role], material(role, piece.c, look));
    m.userData.role = role;
    if (open && (piece.t === "long" || piece.t === "short")) {
      m.rotation.x = Math.atan2(open.z, open.y);
    } else if (open && open.z < -0.5) m.scale.z = -1;
    m.castShadow = look !== "ghost";
    m.receiveShadow = role === "frame";
    m.renderOrder = role === "glass" || role === "clear" ? 2 : 1;
    g.add(m);
  }
  if (PIECES[piece.t].opening) {
    // Never drawn: something to point at in the empty middle of a clear tile.
    const target = new THREE.Mesh(openingShape);
    target.visible = false;
    target.userData.opening = true;
    g.add(target);
  }
  g.position.copy(pos);
  g.quaternion.copy(quat);
  g.userData.piece = piece;
  return g;
}

const setLook = (g, look) =>
  g.children.filter((m) => m.userData.role).forEach((
    m,
  ) => (m.material = material(m.userData.role, g.userData.piece.c, look)));

// ---------- the stage ----------

const PACE = 1.25; // marbles run a touch faster than the clock, which looks right at this size
const calm = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") ?? { matches: false };
const marbleShape = new THREE.SphereGeometry(MARBLE_R, 28, 20);
const marbleMaterial = (colour) =>
  new THREE.MeshStandardMaterial({
    color: COLOURS[colour],
    roughness: 0.08,
    emissive: COLOURS[colour],
    emissiveIntensity: 0.45,
  });

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.NoToneMapping;
    const s = this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    s.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    s.environmentIntensity = 0.55;
    const sun = this.sun = new THREE.DirectionalLight("#fff6e6", 1.9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 5;
    sun.shadow.bias = -0.0006;
    s.add(sun, sun.target, new THREE.HemisphereLight("#ffffff", "#c9d6ff", 0.7));

    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshBasicMaterial());
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = -0.055;
    this.shade = new THREE.Mesh(this.floor.geometry, new THREE.ShadowMaterial({ opacity: 0.2 }));
    this.shade.rotation.x = -Math.PI / 2;
    this.shade.position.y = -0.05;
    this.shade.receiveShadow = true;
    s.add(this.floor, this.shade);

    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 300);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, {
      enableDamping: true,
      dampingFactor: 0.12,
      maxPolarAngle: Math.PI / 2 - 0.02,
      minDistance: 2.5,
      maxDistance: 60,
    });
    this.controls.addEventListener("change", () => (this.dirty = true));
    this.build = new THREE.Group();
    this.ghost = new THREE.Group();
    this.marbles = new THREE.Group();
    this.markers = new THREE.Group();
    s.add(this.build, this.ghost, this.marbles, this.markers);
    this.meshes = new Map();
    this.ray = new THREE.Raycaster();
    this.sim = null;
    this.dirty = true;
    this.clear = { top: 0, bottom: 0 };
    this.theme();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
    let t0 = performance.now();
    r.setAnimationLoop((t) => {
      const dt = Math.min((t - t0) / 1000, 0.1);
      t0 = t;
      this.controls.update();
      if (this.sim?.moving) this.roll(dt);
      if (this.markers.children.length) this.bob(t);
      if (this.dirty) {
        this.dirty = false;
        r.render(s, this.camera);
      }
    });
  }

  theme() {
    const css = getComputedStyle(this.canvas);
    const mat = css.getPropertyValue("--mat-rgb").trim();
    const line = css.getPropertyValue("--mat-line").trim();
    this.scene.background = new THREE.Color(mat);
    this.floor.material.color.set(mat);
    if (this.grid) this.scene.remove(this.grid);
    const g = this.grid = new THREE.GridHelper(60, 60, line, line);
    g.position.y = -0.048;
    g.material.transparent = true;
    g.material.opacity = 0.9;
    this.scene.add(g);
    this.scene.fog = new THREE.Fog(mat, 34, 70);
    this.dirty = true;
  }

  /** Keep this many pixels at the top and bottom of the stage clear of the build. */
  keepClear(top, bottom) {
    this.clear = { top, bottom };
    this.resize();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    // Centre the view in the part of the stage that no panel covers.
    const { top, bottom } = this.clear;
    const seen = Math.max(h - top - bottom, h * 0.3);
    this.camera.aspect = w / seen;
    this.camera.setViewOffset(w, seen, 0, -top, w, h);
    this.dirty = true;
  }

  /** Show these pieces; `look(piece)` may return solid, lit or warn. */
  show(pieces, look = () => "solid") {
    const keep = new Set(pieces);
    for (const [p, m] of this.meshes) {
      if (!keep.has(p)) {
        this.build.remove(m);
        this.meshes.delete(p);
      }
    }
    for (const p of pieces) {
      let m = this.meshes.get(p);
      if (!m) {
        m = pieceMesh(p);
        this.build.add(m);
        this.meshes.set(p, m);
      }
      const l = look(p);
      if ((m.userData.look ?? "solid") !== l) setLook(m, l);
      m.userData.look = l;
    }
    this.light(pieces);
    this.dirty = true;
  }

  light(pieces) {
    const b = bounds(pieces);
    const c = b.getCenter(new THREE.Vector3());
    const r = Math.max(b.getSize(new THREE.Vector3()).length() / 2 + 1.5, 4);
    this.sun.position.copy(c).add(
      new THREE.Vector3(0.55, 1.5, 0.75).normalize().multiplyScalar(r * 2.5),
    );
    this.sun.target.position.copy(c);
    const cam = this.sun.shadow.camera;
    Object.assign(cam, { left: -r, right: r, top: r, bottom: -r, near: 0.1, far: r * 5 });
    cam.updateProjectionMatrix();
  }

  showGhost(pieces) {
    this.ghost.clear();
    for (const p of pieces) this.ghost.add(pieceMesh(p, "ghost"));
    this.dirty = true;
  }

  /** Frame the whole build. */
  fit(pieces) {
    // Spend any spin left over from dragging, so it cannot tilt the new view.
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = true;
    const flat = pieces.length > 0 && bounds(pieces).max.y < 0.2;
    const at = frame(this.camera, pieces, flat ? [0.12, 1, 0.42] : [0.72, 0.5, 1], 1.35);
    this.controls.target.copy(at);
    this.controls.update();
    this.dirty = true;
  }

  /**
   * What is under the pointer: {piece, point} or {point} on the mat. The empty middle of a clear
   * tile only counts with `openings`; otherwise you point straight through it.
   */
  pick(x, y, openings = false) {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(
      new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2),
      this.camera,
    );
    const hit = this.ray.intersectObjects(this.build.children, true)
      .find((h) => openings || !h.object.userData.opening);
    if (hit) return { piece: hit.object.parent.userData.piece, point: hit.point };
    const o = this.ray.ray;
    if (o.direction.y > -0.02) return null;
    const point = o.origin.clone().addScaledVector(o.direction, -o.origin.y / o.direction.y);
    return point.length() < 28 ? { point } : null;
  }

  // ----- marbles -----

  /** Let a marble go. They stay where they stop, so later ones bump into them. */
  drop(start, colour, onEnd) {
    this.sim ??= new Marbles([...this.meshes.keys()]);
    const m = new THREE.Mesh(marbleShape, marbleMaterial(colour));
    m.castShadow = true;
    this.marbles.add(m);
    // There are five marbles in the box: a sixth is the first one, picked up again.
    if (this.sim.balls.length >= 5) this.marbles.remove(this.sim.balls.shift().m);
    this.sim.drop(start, { m, onEnd, knock: 0.9 });
    m.position.copy(start.p);
    this.dirty = true;
  }
  roll(dt) {
    this.dirty = true;
    this.sim.advance(dt * PACE);
    for (const b of this.sim.balls) {
      b.m.position.copy(b.p);
      const v = b.v.length();
      if (b.on !== b.was) {
        if (b.on && b.age > 0.1) this.onJoint?.(v);
        b.was = b.on;
      }
      // Knock every so often along the track, unevenly, as a real marble does.
      if (b.roll && v > 0.3 && (b.knock -= v * dt) < 0) {
        b.knock = 0.22 + Math.random() * 0.3;
        this.onTick?.(v);
      }
      if (b.still && b.onEnd) {
        b.onEnd(b);
        b.onEnd = null;
      }
    }
  }
  clearMarbles() {
    this.marbles.clear();
    this.sim = null;
    this.dirty = true;
  }

  /** Point at the places a marble can go in. Pass an empty list to hide them. */
  showSpots(spots, chosen) {
    this.markers.clear();
    for (const spot of spots) {
      const g = new THREE.Group();
      const on = spot.id === chosen;
      const mat = new THREE.MeshBasicMaterial({
        color: on ? "#ffcc00" : "#ffffff",
        depthTest: false,
        transparent: true,
        opacity: 0.96,
      });
      const edge = new THREE.MeshBasicMaterial({
        color: "#1b1c33",
        depthTest: false,
        transparent: true,
      });
      // An arrow pointing into the opening, with a dark outline so it shows on any colour.
      for (const [material, grow, order] of [[edge, 1, 10], [mat, 0, 11]]) {
        const head = new THREE.ConeGeometry(0.17 + grow * 0.045, 0.26 + grow * 0.085, 24);
        const tail = new THREE.CylinderGeometry(0.06 + grow * 0.025, 0.06 + grow * 0.025, 0.24, 16);
        head.rotateX(Math.PI).translate(0, 0.17, 0);
        tail.translate(0, 0.4 + grow * 0.02, 0);
        const arrow = new THREE.Mesh(merge([head, tail]), material);
        arrow.renderOrder = order;
        g.add(arrow);
      }
      g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), spot.d);
      g.position.copy(spot.at);
      g.userData = { spot };
      this.markers.add(g);
    }
    this.dirty = true;
  }
  bob(t) {
    for (const g of this.markers.children) {
      const { at, d } = g.userData.spot;
      const lift = calm.matches ? 0.12 : 0.12 + 0.06 * Math.sin(t / 260);
      g.position.copy(at).addScaledVector(d, lift);
    }
    if (!calm.matches) this.dirty = true;
  }
  /** The marker under or near a point on the screen. */
  pickSpot(x, y, reach = 34) {
    const r = this.canvas.getBoundingClientRect();
    let best = null;
    for (const { userData: { spot } } of this.markers.children) {
      const p = spot.at.clone().addScaledVector(spot.d, 0.35).project(this.camera);
      if (p.z > 1) continue;
      const d = Math.hypot(
        r.left + ((p.x + 1) / 2) * r.width - x,
        r.top + ((1 - p.y) / 2) * r.height - y,
      );
      if (d < reach) [best, reach] = [spot, d];
    }
    return best;
  }

  /** Picture of a design, as a data URL. Borrows the main canvas for one frame. */
  thumbnail(
    pieces,
    { w = 360, h = 270, type = "image/webp", look = () => "solid" } = {},
  ) {
    const { scene, renderer } = this;
    const group = new THREE.Group();
    pieces.forEach((p) => group.add(pieceMesh(p, look(p))));
    const hidden = [this.build, this.ghost, this.marbles, this.markers, this.grid, this.floor];
    const { background, fog } = scene;
    hidden.forEach((o) => (o.visible = false));
    Object.assign(scene, { background: null, fog: null });
    scene.add(group);
    this.light(pieces);
    const cam = new THREE.PerspectiveCamera(30, w / h, 0.1, 200);
    frame(cam, pieces, bounds(pieces).max.y < 0.2 ? [0.05, 1, 0.3] : [0.72, 0.5, 1]);
    const ratio = renderer.getPixelRatio();
    renderer.setPixelRatio(1);
    const over = w > 1000 ? 1.5 : 2; // supersample, within common GPU limits
    renderer.setSize(w * over, h * over, false);
    renderer.setClearColor(0x000000, 0);
    renderer.render(scene, cam);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const x = c.getContext("2d");
    x.imageSmoothingQuality = "high";
    if (type !== "image/webp") {
      x.fillStyle = "#ffffff";
      x.fillRect(0, 0, w, h);
    }
    x.drawImage(this.canvas, 0, 0, w, h);
    scene.remove(group);
    Object.assign(scene, { background, fog });
    hidden.forEach((o) => (o.visible = true));
    renderer.setPixelRatio(ratio);
    this.light([...this.meshes.keys()]);
    this.resize();
    renderer.render(scene, this.camera);
    return c.toDataURL(type, 0.86);
  }
}

function bounds(pieces) {
  const b = new THREE.Box3();
  for (const p of pieces) {
    const w = world(p);
    for (const v of w.verts ?? w.path) b.expandByPoint(v);
  }
  if (b.isEmpty()) b.set(new THREE.Vector3(-1.5, 0, -1.5), new THREE.Vector3(2.5, 1.5, 2.5));
  return b;
}

/** Move a camera so every piece just fits in view from a direction. Returns the point looked at. */
function frame(cam, pieces, dir, pad = 1.12) {
  const box = bounds(pieces);
  let pts = pieces.flatMap((p) => world(p).verts ?? world(p).path);
  if (!pts.length) {
    pts = [
      new THREE.Vector3(-4, 0, 4),
      new THREE.Vector3(4, 0, -4),
      new THREE.Vector3(-4, 0, -4),
      new THREE.Vector3(4, 0, 4),
    ];
  }
  const reach = pieces.some((p) => PIECES[p.t].kind === "tube") ? 0.3 : 0.05;
  const c = box.getCenter(new THREE.Vector3());
  const d = new THREE.Vector3(...dir).normalize();
  cam.position.copy(c).add(d);
  cam.lookAt(c);
  cam.updateMatrixWorld();
  const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
  // Two passes: centre what is seen, then back away until it fits.
  for (const axis of [right, up]) {
    const s = pts.map((p) => p.dot(axis) - c.dot(axis));
    c.addScaledVector(axis, (Math.min(...s) + Math.max(...s)) / 2);
  }
  const th = Math.tan((cam.fov * Math.PI) / 360) / pad;
  let dist = 3.5;
  for (const p of pts) {
    const v = p.clone().sub(c);
    const need = Math.max(
      (Math.abs(v.dot(up)) + reach) / th,
      (Math.abs(v.dot(right)) + reach) / (th * cam.aspect),
    );
    dist = Math.max(dist, v.dot(d) + need);
  }
  cam.position.copy(c).addScaledVector(d, dist);
  return c;
}
