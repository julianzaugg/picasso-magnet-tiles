import { bestRun } from "./marble.js";
import {
  BOXES,
  boxTotals,
  COLOUR_NAMES,
  colourName,
  COLOURS,
  countPieces,
  PIECES,
  shortfall,
  TYPES,
} from "./pieces.js";
import {
  check,
  edgeChoices,
  groundSnaps,
  isPanel,
  joined,
  panelSnaps,
  ringAt,
  tubeSnaps,
  world,
} from "./geometry.js";
import { decodeDesign, encodeDesign } from "./file.js";
import { icon } from "./icons.js";
import { buildSheet } from "./sheet.js";
import { makeSteps, tally } from "./steps.js";
import { DESIGNS } from "./designs.js";
import { nameFor, THEMES } from "./generate.js";
import { Stage } from "./view.js";

const { document, matchMedia, MutationObserver, requestAnimationFrame } = globalThis;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const store = {
  get(k, fallback) {
    try {
      return JSON.parse(localStorage.getItem(`tiles.${k}`)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(`tiles.${k}`, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  },
};

// ---------- state ----------

const state = {
  pieces: [],
  name: "My build",
  design: null,
  undo: [],
  redo: [],
  tab: "ideas",
  tool: "look",
  type: "square",
  colour: "auto",
  edge: 0,
  variant: null, // id of the snap the user turned to
  snaps: [],
  at: 0,
  target: null,
  step: null,
  theme: store.get("theme", "marble"),
  size: store.get("size", "medium"),
  boxes: store.get("boxes", ["pt100", "ptg100"]),
  counts: store.get("counts", null),
  saves: store.get("saves", []),
};
const stock = () => state.counts ?? boxTotals(state.boxes);
const stage = new Stage($("view"));

let toastTimer;
function toast(text) {
  $("toast").textContent = text;
  $("toast").classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("on"), 3200);
}

function ask(text, yes) {
  $("ask-text").textContent = text;
  $("ask-yes").textContent = yes;
  $("ask").returnValue = "no";
  $("ask").showModal();
  return new Promise((r) =>
    $("ask").addEventListener("close", () => r($("ask").returnValue === "yes"), { once: true })
  );
}

// ---------- changing the build ----------

function commit(pieces, extra = {}) {
  state.undo.push({ pieces: state.pieces, name: state.name, design: state.design });
  if (state.undo.length > 200) state.undo.shift();
  state.redo = [];
  Object.assign(state, { pieces }, extra);
  refresh();
}

function travel(from, to) {
  if (!from.length) return;
  to.push({ pieces: state.pieces, name: state.name, design: state.design });
  Object.assign(state, from.pop());
  refresh();
}

function open(pieces, name, design = null) {
  closeSteps();
  commit(pieces, { name, design });
  stage.fit(pieces);
}

let health = { floating: [], wobbly: [], bareJoints: 0 };
let run = null;

function refresh() {
  stage.clearMarbles();
  health = check(state.pieces);
  run = bestRun(state.pieces);
  clearGhost();
  show();
  drawPalette();
  drawStatus();
  $("undo").disabled = !state.undo.length;
  $("redo").disabled = !state.redo.length;
  $("clear").disabled = $("fit").disabled = !state.pieces.length;
  $("steps-open").hidden = state.pieces.length < 2;
  $("marble").hidden = !run;
  for (const k of ["pdf", "picture", "file"]) $(`export-${k}`).disabled = !state.pieces.length;
  $("name").textContent = state.name;
  if (document.activeElement !== $("save-name")) $("save-name").value = state.name;
  document.querySelectorAll("#gallery .card").forEach((c) =>
    c.setAttribute("aria-current", c.dataset.id === state.design)
  );
  store.set("current", { pieces: state.pieces, name: state.name, design: state.design });
}

function show(warn = false) {
  if (state.step !== null) return showStep();
  const bad = new Set(warn ? [...health.floating, ...health.wobbly] : []);
  stage.show(state.pieces, (p) => (bad.has(p) ? "warn" : "solid"));
}

function problems() {
  const out = [];
  const short = Object.entries(shortfall(state.pieces, stock()));
  if (short.length) {
    out.push(
      `needs ${
        short.map(([t, n]) => `${n} more ${PIECES[t].name.toLowerCase()}${n > 1 ? "s" : ""}`).join(
          ", ",
        )
      }`,
    );
  }
  if (health.floating.length) out.push(`${health.floating.length} not connected to the floor`);
  if (health.wobbly.length) out.push("might tip over");
  if (health.bareJoints) {
    out.push(
      `${health.bareJoints} tube joint${health.bareJoints > 1 ? "s need" : " needs"} a ring tile`,
    );
  }
  return out;
}

function drawStatus() {
  const s = $("status");
  const n = state.pieces.length;
  const bad = problems();
  s.className = !n ? "empty" : bad.length ? "bad" : "";
  const text = !n
    ? "Pick a piece, then tap the mat"
    : `${n} piece${n > 1 ? "s" : ""}, ${bad.length ? bad[0] : "holds together"}`;
  s.textContent = text;
}
$("status").onclick = () => {
  const bad = problems();
  if (!bad.length) return;
  show(true);
  toast(`This build ${bad.join("; ").replace(/^(\d+ (not|tube))/, "has $1")}.`);
  setTimeout(() => show(), 3200);
};

// ---------- placing pieces ----------

const autoColour = (host) => {
  if (state.colour !== "auto") return state.colour;
  const near = new Set(
    host
      ? [host.c, ...state.pieces.filter((p) => p !== host && joined(p, host)).map((p) => p.c)]
      : [],
  );
  const choices = COLOUR_NAMES.filter((c) => !near.has(c));
  return (choices.length ? choices : COLOUR_NAMES)[
    state.pieces.length * 5 % (choices.length || COLOUR_NAMES.length)
  ];
};

/** Work out where the held piece would click into place under the pointer. */
function aim(x, y) {
  const hit = stage.pick(x, y);
  const t = state.type;
  const all = state.pieces;
  if (!hit) return { snaps: [] };
  if (!hit.piece) {
    return {
      snaps: groundSnaps(t, autoColour(), hit.point, all).map((s) => ({ ...s, pieces: [s.piece] })),
    };
  }
  const host = hit.piece;
  const c = autoColour(host);
  const wrap = (list, extra = []) => list.map((s) => ({ ...s, pieces: [...extra, s.piece] }));
  const w = world(host);

  if (isPanel(t) && isPanel(host.t)) {
    return { snaps: wrap(panelSnaps(t, c, host, hit.point, all, state.edge)) };
  }

  if (isPanel(host.t)) {
    // A tube meeting a tile: only ring tiles have sockets.
    if (host.t !== "ring") {
      return { snaps: [], why: "Tubes click into ring tiles. Add a ring tile first." };
    }
    const eye = stage.camera.position.clone().sub(w.centre);
    const front = Math.sign(eye.dot(w.normal)) || 1;
    for (const s of [front, -front]) {
      const snaps = tubeSnaps(t, c, w.centre, w.normal.clone().multiplyScalar(s), all);
      if (snaps.length) return { snaps: wrap(snaps) };
    }
    return { snaps: [], why: "No room for that tube here." };
  }

  // The pointer is over a tube: use its nearest open end.
  const taken = (o) =>
    all.some((p) =>
      p !== host && !isPanel(p.t) && world(p).ports.some((q) => q.p.distanceTo(o.p) < 0.05)
    );
  const ringed = (o) => all.some((p) => p.t === "ring" && world(p).centre.distanceTo(o.p) < 0.05);
  const ends = [...w.ports].sort((a, b) => a.p.distanceTo(hit.point) - b.p.distanceTo(hit.point));
  if (t === "ring") {
    const o = ends.find((e) => !ringed(e));
    if (!o) return { snaps: [], why: "Both ends already have a ring tile." };
    return { snaps: [{ id: "ring", pieces: [ringAt(c, o.p, o.d)] }] };
  }
  if (isPanel(t)) return { snaps: [], why: "Only ring tiles fit on the end of a tube." };
  for (const o of ends) {
    if (taken(o)) continue;
    const extra = ringed(o) ? [] : [ringAt(autoColour(host), o.p, o.d)];
    const snaps = tubeSnaps(t, c, o.p, o.d, all);
    if (snaps.length) return { snaps: wrap(snaps, extra) };
  }
  return { snaps: [], why: "No open end with room on this tube." };
}

function hover(x, y) {
  if (state.tool !== "place" || state.step !== null) return;
  if (countPieces(state.pieces)[state.type] >= stock()[state.type]) {
    clearGhost();
    return;
  }
  const { snaps, why } = aim(x, y);
  state.snaps = snaps;
  state.why = why;
  state.target = snaps.length ? { x, y } : null;
  const keep = snaps.findIndex((s) => s.id === state.variant);
  state.at = Math.max(keep, 0);
  drawGhost();
}
function drawGhost() {
  const s = state.snaps[state.at];
  stage.showGhost(s?.pieces ?? []);
  $("placer").hidden = !s;
  $("turn").disabled = state.snaps.length < 2;
  $("flip").hidden = !isPanel(state.type) || edgeChoices(state.type).length < 2;
}
function clearGhost() {
  state.snaps = [];
  state.target = null;
  drawGhost();
}
function turn(by = 1) {
  if (!state.snaps.length) return;
  state.at = (state.at + by + state.snaps.length) % state.snaps.length;
  state.variant = state.snaps[state.at].id;
  drawGhost();
}
function flip() {
  const n = edgeChoices(state.type).length;
  state.edge = (state.edge + 1) % n;
  if (state.target) hover(state.target.x, state.target.y);
}
function place() {
  const s = state.snaps[state.at];
  if (!s) return;
  const short = shortfall([...state.pieces, ...s.pieces], stock());
  const newShort = Object.keys(short).find((t) => s.pieces.some((p) => p.t === t));
  if (newShort) {
    return toast(`You have used every ${PIECES[newShort].name.toLowerCase()} in your boxes.`);
  }
  commit([...state.pieces, ...s.pieces], { design: null });
}

const canvas = $("view");
let press = null;
let lastTap = null;
canvas.addEventListener(
  "pointerdown",
  (e) => (press = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false }),
);
canvas.addEventListener("pointermove", (e) => {
  if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) press.moved = true;
  if (e.pointerType !== "touch" && !e.buttons) hover(e.clientX, e.clientY);
});
canvas.addEventListener("pointerleave", (e) => {
  if (e.pointerType !== "touch" && !$("placer").contains(e.relatedTarget)) clearGhost();
});
canvas.addEventListener("pointerup", (e) => {
  const p = press;
  press = null;
  if (!p || p.moved || e.button !== 0 || state.step !== null) return;
  const { clientX: x, clientY: y } = e;
  if (state.tool === "place") {
    const again = lastTap && state.target && Math.hypot(x - lastTap.x, y - lastTap.y) < 26;
    if (countPieces(state.pieces)[state.type] >= stock()[state.type]) {
      return toast(`You have used every ${PIECES[state.type].name.toLowerCase()} in your boxes.`);
    }
    if (e.pointerType === "touch" && !again) {
      lastTap = { x, y };
      hover(x, y);
    } else {
      if (!state.snaps.length) hover(x, y);
      if (state.snaps.length) {
        place();
        lastTap = null;
        if (e.pointerType !== "touch") hover(x, y);
      }
    }
    if (!state.snaps.length && state.why) toast(state.why);
    return;
  }
  const hit = stage.pick(x, y)?.piece;
  if (!hit) return;
  if (state.tool === "remove") commit(state.pieces.filter((q) => q !== hit), { design: null });
  if (state.tool === "paint") {
    const c = state.colour === "auto"
      ? COLOUR_NAMES[(COLOUR_NAMES.indexOf(hit.c) + 1) % COLOUR_NAMES.length]
      : state.colour;
    if (c !== hit.c) commit(state.pieces.map((q) => (q === hit ? { ...q, c } : q)));
  }
});

$("turn").onclick = () => turn();
$("flip").onclick = flip;
$("place").onclick = place;

addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea, dialog")) return;
  const k = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && k === "z") {
    e.preventDefault();
    return e.shiftKey ? travel(state.redo, state.undo) : travel(state.undo, state.redo);
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (state.step !== null) {
    if (k === "arrowright") setStep(state.step + 1);
    if (k === "arrowleft") setStep(state.step - 1);
    if (k === "escape") closeSteps();
    return;
  }
  if (k === "r") turn(e.shiftKey ? -1 : 1);
  if (k === "f") flip();
  if (k === "escape") setTool("look");
});

// ---------- step by step ----------

let steps = [];
/** Keep the build out from under the step panel and, on phones, the title. */
function clearEdges() {
  const phone = $("stage").clientWidth < 520;
  stage.keepClear(
    phone ? $("top").offsetHeight : 0,
    state.step === null ? (phone ? 50 : 0) : $("steps").offsetHeight + 14,
  );
}
addEventListener("resize", clearEdges);

function openSteps() {
  setTool("look");
  steps = makeSteps(state.pieces);
  $("step-range").max = steps.length;
  $("steps").hidden = false;
  $("bottom").hidden = true;
  stage.clearMarbles();
  setStep(1);
  document.body.classList.add("stepping");
  clearEdges();
  stage.fit(state.pieces);
}
function setStep(n) {
  if (n > steps.length) return closeSteps();
  state.step = Math.max(1, n);
  $("step-title").textContent = `Step ${state.step} of ${steps.length}`;
  $("step-range").value = state.step;
  $("prev").disabled = state.step === 1;
  $("next").textContent = state.step === steps.length ? "All done" : "Next";
  $("step-pieces").innerHTML = tally(steps[state.step - 1])
    .map((g) => `<span>${icon(g.t, COLOURS[g.c])}${g.text}</span>`).join("");
  showStep();
}
function showStep() {
  const now = new Set(steps[state.step - 1]);
  stage.show(
    steps.slice(0, state.step).flat(),
    (p) => (now.has(p) ? "solid" : "pale"),
  );
}
function closeSteps() {
  if (state.step === null) return;
  state.step = null;
  $("steps").hidden = true;
  $("bottom").hidden = false;
  document.body.classList.remove("stepping");
  clearEdges();
  show();
}
$("steps-open").onclick = openSteps;
$("steps-close").onclick = closeSteps;
$("prev").onclick = () => setStep(state.step - 1);
$("next").onclick = () => setStep(state.step + 1);
$("step-range").oninput = (e) => setStep(+e.target.value);

// ---------- marbles ----------

let ball = 0;
$("marble").onclick = () => {
  if (!run) return;
  const end = {
    stuck: "The marble ran out of puff. Give it more of a drop before that spot.",
    blocked: "A solid tile is in the way. Swap it for a ring tile.",
    loop: "The marble is going round in circles.",
  }[run.end];
  stage.drop(
    run,
    ["red", "blue", "yellow", "green", "purple"][ball++ % 5],
    () => end && toast(end),
  );
};

// ---------- panels ----------

const TOOLS = {
  look: [
    "Look",
    "Drag to spin the view, pinch or scroll to zoom, and drag with two fingers or the right button to slide.",
  ],
  place: [
    "Add",
    "Point at an edge, a ring tile or the mat and the piece shows where it will click in. R turns it.",
  ],
  paint: ["Paint", "Tap a piece to give it the chosen colour."],
  remove: ["Remove", "Tap a piece to take it off."],
};
function setTool(t) {
  state.tool = t;
  if (t !== "place") clearGhost();
  canvas.style.cursor =
    { look: "grab", place: "crosshair", paint: "cell", remove: "not-allowed" }[t];
  $("tools").innerHTML = Object.entries(TOOLS).map(([k, [n]]) =>
    `<button data-tool="${k}" aria-pressed="${k === t}">${n}</button>`
  ).join("");
  $("tool-help").textContent = TOOLS[t][1];
  drawPalette();
}
$("tools").onclick = (e) => e.target.dataset.tool && setTool(e.target.dataset.tool);

function drawPalette() {
  const have = stock();
  const used = countPieces(state.pieces);
  const colour = state.colour === "auto" ? undefined : COLOURS[state.colour];
  $("palette").innerHTML = TYPES.map((t) => {
    const left = have[t] - used[t];
    const on = state.tool === "place" && state.type === t;
    return `<button data-type="${t}" aria-pressed="${on}" class="${left < 0 ? "over" : ""}" ${
      left <= 0 && !on ? "disabled" : ""
    }>${icon(t, on && !colour ? "#ffcc00" : colour)}<span>${
      PIECES[t].name
    }</span><b>${left}</b></button>`;
  }).join("");
}
$("palette").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  closeSteps();
  Object.assign(state, { type: b.dataset.type, edge: 0, variant: null });
  setTool("place");
};

function drawSwatches() {
  const wheel = `conic-gradient(${
    COLOUR_NAMES.map((c, i) => `${COLOURS[c]} ${i * 12.5}% ${(i + 1) * 12.5}%`).join(",")
  })`;
  $("swatches").innerHTML = ["auto", ...COLOUR_NAMES].map((c) =>
    `<button data-c="${c}" aria-pressed="${c === state.colour}" aria-label="${
      c === "auto" ? "Mixed colours" : c
    }" title="${c === "auto" ? "Mixed colours" : colourName(c)}" style="--c:${
      c === "auto" ? wheel : COLOURS[c]
    }"></button>`
  ).join("");
}
$("swatches").onclick = (e) => {
  if (!e.target.dataset.c) return;
  state.colour = e.target.dataset.c;
  drawSwatches();
  drawPalette();
};

function setTab(t) {
  state.tab = t;
  for (const id of ["ideas", "build", "saved"]) {
    $(id).hidden = id !== t;
    $(`tab-${id}`).setAttribute("aria-selected", id === t);
  }
  if (t !== "build") setTool("look");
  document.querySelector("aside").scrollTop = 0;
}
document.querySelector("nav").onclick = (e) => e.target.dataset.tab && setTab(e.target.dataset.tab);

const SIZES = { small: "Quick", medium: "Medium", large: "Huge" };
function drawInvent() {
  const seg = (o, cur) =>
    Object.entries(o).map(([k, n]) =>
      `<button type="button" data-k="${k}" aria-pressed="${k === cur}">${n}</button>`
    ).join("");
  $("themes").innerHTML = seg(
    Object.fromEntries(Object.entries(THEMES).map(([k, t]) => [k, t.name])),
    state.theme,
  );
  $("sizes").innerHTML = seg(SIZES, state.size);
}
for (const [id, k] of [["themes", "theme"], ["sizes", "size"]]) {
  $(id).onclick = (e) => {
    if (!e.target.dataset.k) return;
    state[k] = e.target.dataset.k;
    store.set(k, state[k]);
    drawInvent();
  };
}
$("invent").onsubmit = (e) => {
  e.preventDefault();
  const b = $("surprise");
  b.disabled = true;
  b.textContent = "Thinking";
  setTimeout(() => {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    const pieces = THEMES[state.theme].make(seed, stock(), state.size);
    b.disabled = false;
    b.textContent = "Surprise me";
    if (!pieces) {
      return toast(
        "There are not enough pieces in your boxes for that. Try a smaller size or another kind.",
      );
    }
    open(pieces, nameFor(state.theme, seed));
  }, 30);
};

const made = DESIGNS.map((d) => ({ ...d, pieces: d.make() }));
function drawGallery() {
  $("gallery").innerHTML = made.map((d) => {
    const short = Object.keys(shortfall(d.pieces, stock())).length;
    return `<button class="card" data-id="${d.id}" aria-current="${d.id === state.design}" title="${
      esc(d.note)
    }">${d.img ? `<img src="${d.img}" alt="">` : `<span class="blank"></span>`}<b>${
      esc(d.name)
    }</b><small>${
      short ? "Needs more pieces" : `${d.level}, ${d.pieces.length} pieces`
    }</small></button>`;
  }).join("");
}
$("gallery").onclick = (e) => {
  const d = made.find((x) => x.id === e.target.closest(".card")?.dataset.id);
  if (!d) return;
  open(d.pieces, d.name, d.id);
  toast(d.note);
};

// ---------- saving ----------

function drawSaves() {
  $("saves").innerHTML = state.saves.length
    ? state.saves.map((s, i) =>
      `<div class="saved"><button class="card" data-open="${i}"><img src="${
        esc(s.img)
      }" alt=""><b>${
        esc(s.name)
      }</b><small>${s.pieces.length} pieces</small></button><button class="link" data-del="${i}">Delete</button></div>`
    ).join("")
    : `<p class="hint">Nothing saved yet. Builds are kept in this browser.</p>`;
}
$("save-form").onsubmit = (e) => {
  e.preventDefault();
  if (!state.pieces.length) return toast("There is nothing on the mat to save yet.");
  const name = $("save-name").value.trim() || "My build";
  const next = [
    { name, pieces: state.pieces, img: stage.thumbnail(state.pieces) },
    ...state.saves.filter((s) => s.name !== name),
  ];
  if (!store.set("saves", next)) {
    return toast("This browser would not save it. Export it as a design file instead.");
  }
  state.saves = next;
  state.name = name;
  $("name").textContent = name;
  drawSaves();
  toast(`Saved "${name}".`);
};
$("saves").onclick = async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.open) {
    const s = state.saves[b.dataset.open];
    return open(s.pieces, s.name);
  }
  const s = state.saves[b.dataset.del];
  if (!await ask(`Delete "${s.name}"? This cannot be undone.`, "Delete")) return;
  state.saves = state.saves.filter((x) => x !== s);
  store.set("saves", state.saves);
  drawSaves();
};

function download(blob, ext) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${
    state.name.trim().replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase() || "my-build"
  }.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast(`Exported ${a.download} to your downloads.`);
}
$("export-file").onclick = () =>
  download(
    new Blob([encodeDesign(state.name, state.pieces)], { type: "application/json" }),
    "tiles.json",
  );
$("export-picture").onclick = async () => {
  const url = stage.thumbnail(state.pieces, { w: 1600, h: 1200, type: "image/png" });
  download(await (await fetch(url)).blob(), "png");
};
$("export-pdf").onclick = async () => {
  const b = $("export-pdf");
  b.disabled = true;
  toast("Drawing the build sheet.");
  try {
    const bytes = await buildSheet(
      state.name,
      state.pieces,
      (pieces, options) => stage.thumbnail(pieces, options),
    );
    download(new Blob([bytes], { type: "application/pdf" }), "pdf");
  } catch (err) {
    console.error(err);
    toast("The PDF could not be made. Try again, or export a picture instead.");
  }
  b.disabled = false;
};
$("import-open").onclick = () => $("import-file").click();
$("import-file").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const { name, pieces } = decodeDesign(await file.text());
    open(pieces, name);
    toast(`Opened "${name}".`);
  } catch {
    toast("That file is not a magnet tile design. Choose one ending in .tiles.json.");
  }
  e.target.value = "";
};

// ---------- boxes ----------

function drawBoxes() {
  $("box-toggles").innerHTML = Object.entries(BOXES).map(([k, b]) =>
    `<label><input type="checkbox" id="box-${k}" data-box="${k}" ${
      state.boxes.includes(k) ? "checked" : ""
    }>${b.name}</label>`
  ).join("");
  $("counts").innerHTML = TYPES.map((t) =>
    `<label>${icon(t)}<span>${
      PIECES[t].name
    }</span><input type="number" id="count-${t}" data-t="${t}" min="0" max="999" value="${
      stock()[t]
    }"></label>`
  ).join("");
}
$("boxes-open").onclick = () => {
  drawBoxes();
  $("boxes").showModal();
};
$("box-toggles").onchange = (e) => {
  const on = new Set(state.boxes);
  e.target.checked ? on.add(e.target.dataset.box) : on.delete(e.target.dataset.box);
  state.boxes = [...on];
  state.counts = null;
  saveBoxes();
  drawBoxes();
};
$("counts").onchange = (e) => {
  const n = Math.max(0, Math.min(999, Math.round(+e.target.value) || 0));
  e.target.value = n;
  state.counts = { ...stock(), [e.target.dataset.t]: n };
  saveBoxes();
};
$("counts-reset").onclick = () => {
  state.boxes = Object.keys(BOXES);
  state.counts = null;
  saveBoxes();
  drawBoxes();
};
function saveBoxes() {
  store.set("boxes", state.boxes);
  store.set("counts", state.counts);
  drawPalette();
  drawGallery();
  drawStatus();
}

$("undo").onclick = () => travel(state.undo, state.redo);
$("redo").onclick = () => travel(state.redo, state.undo);
$("fit").onclick = () => stage.fit(state.pieces);
$("clear").onclick = () => {
  closeSteps();
  commit([], { name: "My build", design: null });
  stage.fit([]);
};

// ---------- start ----------

const retheme = () => stage.theme();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", retheme);
new MutationObserver(retheme).observe(document.documentElement, {
  attributeFilter: ["data-theme"],
});

setTab("ideas");
drawInvent();
drawSwatches();
drawGallery();
drawSaves();
const was = store.get("current", null);
const first = made.find((d) => d.id === "rapids");
Object.assign(
  state,
  was?.pieces?.length ? was : { pieces: first.pieces, name: first.name, design: first.id },
);
refresh();
clearEdges();
stage.fit(state.pieces);

// Draw gallery pictures one per frame so the page stays responsive.
(function next(i) {
  if (i >= made.length) return;
  made[i].img = stage.thumbnail(made[i].pieces);
  const blank = document.querySelector(`#gallery [data-id="${made[i].id}"] .blank`);
  if (blank) blank.outerHTML = `<img src="${made[i].img}" alt="">`;
  requestAnimationFrame(() => next(i + 1));
})(0);
