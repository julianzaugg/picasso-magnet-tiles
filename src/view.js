// Everything three.js: piece meshes, lights, camera, thumbnails and the rolling marbles.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { COLOURS, PIECES } from "./pieces.js";
import { tubePath, world } from "./geometry.js";

const { devicePixelRatio, document, getComputedStyle, ResizeObserver } = globalThis;

const THICK = 0.075;
const TUBE_R = 0.26;
const OPEN_AT = Math.PI / 2; // angle of "up" in the swept cross-section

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
const circle = (r) => new THREE.Path().absarc(0, 0, r, 0, Math.PI * 2, true);

function panelGeometry(t) {
  const { poly, hole } = PIECES[t];
  const rim = 0.085;
  const inner = inset(poly, rim);
  const frame = [slab(inset(poly, 0.018), [new THREE.Path(vec2(inner))], THICK, 0.008)];
  const glass = slab(inner, hole ? [circle(hole)] : [], 0.03);
  if (hole) {
    const lip = new THREE.Shape().absarc(0, 0, hole + 0.045, 0, Math.PI * 2);
    lip.holes.push(circle(hole));
    const g = new THREE.ExtrudeGeometry(lip, {
      depth: 0.055,
      bevelEnabled: false,
      curveSegments: 28,
    });
    g.translate(0, 0, -0.0275);
    frame.push(g);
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
  return { frame: merge(frame), glass, dark: merge(magnets) };
}
const merge = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));

/** Sweep an arc of a circle along a path that stays in a vertical or flat plane. */
function sweep(path, r, from, to, side, segs = 26) {
  const pos = [];
  const idx = [];
  path.forEach((p, i) => {
    const t = path[Math.min(i + 1, path.length - 1)].clone().sub(path[Math.max(i - 1, 0)])
      .normalize();
    const s = side.clone().addScaledVector(t, -side.dot(t)).normalize();
    const u = s.clone().cross(t).normalize();
    for (let j = 0; j <= segs; j++) {
      const a = from + ((to - from) * j) / segs;
      const v = p.clone().addScaledVector(s, r * Math.cos(a)).addScaledVector(u, r * Math.sin(a));
      pos.push(v.x, v.y, v.z);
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
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function tubeGeometry(t) {
  const frame = [];
  const Z = new THREE.Vector3(0, 0, 1);
  let glass;
  const flange = (port) => {
    const g = new THREE.TorusGeometry(TUBE_R + 0.012, 0.022, 10, 36);
    const d = new THREE.Vector3(...port.d);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Z, d));
    const p = new THREE.Vector3(...port.p).addScaledVector(d, -0.055);
    g.translate(p.x, p.y, p.z);
    frame.push(g);
  };
  PIECES[t].ports.forEach(flange);
  if (t === "funnel") {
    const bowl = [
      [0.25, 0.02],
      [0.26, 0.1],
      [0.36, 0.13],
      [0.55, 0.17],
      [0.72, 0.26],
      [0.82, 0.42],
      [0.84, 0.56],
    ];
    const lathe = new THREE.LatheGeometry(new THREE.SplineCurve(vec2(bowl)).getPoints(28), 56);
    const chute = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.5, 0.5, 0),
      new THREE.Vector3(1.15, 0.49, 0.06),
      new THREE.Vector3(0.75, 0.48, 0.32),
      new THREE.Vector3(0.45, 0.47, 0.5),
    ]).getPoints(24);
    glass = [lathe, sweep(chute, TUBE_R, 0, Math.PI, new THREE.Vector3(0, 0, 1))];
    glass.forEach((g) => g.deleteAttribute("uv"));
    const rim = new THREE.TorusGeometry(0.84, 0.02, 10, 64);
    rim.rotateX(Math.PI / 2);
    rim.translate(0, 0.56, 0);
    frame.push(rim);
  } else {
    // Slopes are open along the top; everything else is a closed tube.
    const open = t === "slope" ? 0.75 : 0;
    const path = tubePath(t);
    glass = [sweep(path, TUBE_R, OPEN_AT + open, OPEN_AT + Math.PI * 2 - open, Z, 30)];
  }
  return { frame: merge(frame), glass: merge(glass) };
}

const geos = {};
const geo = (t) => (geos[t] ??= PIECES[t].kind === "panel" ? panelGeometry(t) : tubeGeometry(t));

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
  const m = new THREE.MeshStandardMaterial({
    color: base,
    roughness: role === "dark" ? 0.5 : 0.16,
    metalness: 0,
    transparent: role === "glass" || ghost,
    opacity: ghost
      ? (role === "glass" ? 0.32 : 0.6)
      : role === "glass"
      ? (look === "pale" ? 0.4 : 0.52)
      : 1,
    depthWrite: role !== "glass" && !ghost,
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

export function pieceMesh(piece, look = "solid") {
  const g = new THREE.Group();
  const parts = geo(piece.t);
  for (const role of ["frame", "dark", "glass"]) {
    if (!parts[role]) continue;
    const m = new THREE.Mesh(parts[role], material(role, piece.c, look));
    m.userData.role = role;
    m.castShadow = look !== "ghost";
    m.receiveShadow = role === "frame";
    m.renderOrder = role === "glass" ? 2 : 1;
    g.add(m);
  }
  g.position.fromArray(piece.p);
  g.quaternion.fromArray(piece.q).normalize();
  g.userData.piece = piece;
  return g;
}

const setLook = (g, look) =>
  g.children.forEach((m) => (m.material = material(m.userData.role, g.userData.piece.c, look)));

// ---------- the stage ----------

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
    s.add(this.build, this.ghost, this.marbles);
    this.meshes = new Map();
    this.ray = new THREE.Raycaster();
    this.balls = [];
    this.dirty = true;
    this.clear = { top: 0, bottom: 0 };
    this.theme();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
    let t0 = performance.now();
    r.setAnimationLoop((t) => {
      const dt = Math.min((t - t0) / 1000, 0.05);
      t0 = t;
      this.controls.update();
      if (this.balls.length) this.roll(dt);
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

  /** What is under the pointer: {piece, point} or {point} on the mat. */
  pick(x, y) {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(
      new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2),
      this.camera,
    );
    const hit = this.ray.intersectObjects(this.build.children, true)[0];
    if (hit) return { piece: hit.object.parent.userData.piece, point: hit.point };
    const o = this.ray.ray;
    if (o.direction.y > -0.02) return null;
    const point = o.origin.clone().addScaledVector(o.direction, -o.origin.y / o.direction.y);
    return point.length() < 28 ? { point } : null;
  }

  // ----- marbles -----
  drop(run, colour, onEnd) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(0.165, 28, 20),
      new THREE.MeshStandardMaterial({
        color: COLOURS[colour],
        roughness: 0.08,
        emissive: COLOURS[colour],
        emissiveIntensity: 0.45,
      }),
    );
    m.castShadow = true;
    this.marbles.add(m);
    if (this.balls.length >= 5) this.marbles.remove(this.balls.shift().m);
    const from = run.start.p.clone().addScaledVector(run.start.d, 0.9);
    const lead = [];
    for (let i = 0; i < 8; i++) {
      lead.push({ p: from.clone().lerp(run.start.p, i / 8), v: 1 + i * 0.25 });
    }
    this.balls.push({ m, pts: [...lead, ...run.points], i: 0, s: 0, knock: 0.9, hold: 2.5, onEnd });
    this.dirty = true;
  }
  roll(dt) {
    this.dirty = true;
    for (const b of [...this.balls]) {
      let move = dt * Math.min(0.6 + b.pts[b.i].v * 0.55, 4.2);
      // Knock every so often along the track, unevenly, as a real marble does.
      if (b.i < b.pts.length - 1 && (b.knock -= move) < 0) {
        b.knock = 0.22 + Math.random() * 0.3;
        this.onTick?.(b.pts[b.i].v);
      }
      while (b.i < b.pts.length - 1) {
        const seg = b.pts[b.i].p.distanceTo(b.pts[b.i + 1].p);
        if (b.s + move < seg) {
          b.s += move;
          break;
        }
        move -= seg - b.s;
        b.s = 0;
        b.i++;
        if (b.pts[b.i].joint) this.onJoint?.(b.pts[b.i].v);
      }
      const a = b.pts[b.i].p;
      const n = b.pts[b.i + 1]?.p;
      b.m.position.copy(a);
      if (n) b.m.position.lerp(n, b.s / Math.max(a.distanceTo(n), 1e-6));
      else {
        if (b.onEnd) {
          b.onEnd();
          b.onEnd = null;
        }
        if ((b.hold -= dt) < 0) {
          this.marbles.remove(b.m);
          this.balls.splice(this.balls.indexOf(b), 1);
        }
      }
    }
  }
  clearMarbles() {
    this.marbles.clear();
    this.balls = [];
    this.dirty = true;
  }

  /** Picture of a design, as a data URL. Borrows the main canvas for one frame. */
  thumbnail(
    pieces,
    { w = 360, h = 270, type = "image/webp", look = () => "solid" } = {},
  ) {
    const { scene, renderer } = this;
    const group = new THREE.Group();
    pieces.forEach((p) => group.add(pieceMesh(p, look(p))));
    const hidden = [this.build, this.ghost, this.marbles, this.grid, this.floor];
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
