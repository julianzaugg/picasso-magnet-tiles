import { dropSpots, onMat, rodeOut } from "./physics.js";
import {
  BOXES,
  boxTotals,
  COLOUR_NAMES,
  colourName,
  COLOURS,
  comesInHalves,
  countParts,
  countPieces,
  ENDLESS,
  isFull,
  PIECES,
  shortfall,
  STYLES,
  TYPES,
} from "./pieces.js";
import {
  carryInserts,
  check,
  clashes,
  edgeChoices,
  frameOf,
  groundSnaps,
  insertsIn,
  insertSnaps,
  isInsert,
  isPanel,
  isTube,
  joined,
  panelSnaps,
  ringAt,
  samePlace,
  tubeSnaps,
  turnsFor,
  world,
} from "./geometry.js";
import { decodeDesign, encodeDesign } from "./file.js";
import { icon } from "./icons.js";
import { joint, play, setMuted, tick, wake } from "./sound.js";
import { buildSheet } from "./sheet.js";
import { makeSteps, plural, tally } from "./steps.js";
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
  held: null, // piece type picked up from the palette
  picked: null, // piece on the mat that is selected
  carrying: null, // {id, touch} while a piece is dragged out of the palette
  moving: null, // {piece, rest} while a piece is dragged
  colour: "auto",
  edge: 0,
  full: store.get("full", false) === true, // put pipes down as closed tubes, two halves at a time
  style: 0, // pattern of the window or door in hand
  spots: [], // where a marble can go in, highest first
  spot: null, // id of the one that was chosen
  choosing: false,
  variant: null, // id of the snap the user turned to
  snaps: [],
  at: 0,
  target: null,
  step: null,
  theme: store.get("theme", "marble"),
  size: store.get("size", "medium"),
  boxes: store.get("boxes", Object.keys(BOXES)),
  endless: store.get("endless", false) === true,
  limit: store.get("limit", 150),
  counts: store.get("counts", null),
  saves: store.get("saves", []),
};
const stock = () => state.endless ? ENDLESS : state.counts ?? boxTotals(state.boxes);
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
  play("turn");
  to.push({ pieces: state.pieces, name: state.name, design: state.design });
  Object.assign(state, from.pop());
  refresh();
}

function open(pieces, name, design = null) {
  play("design");
  closeSteps();
  commit(pieces, { name, design });
  stage.fit(pieces);
}

let health = { floating: [], wobbly: [], split: [], bareEnds: 0 };

function refresh() {
  stage.clearMarbles();
  health = check(state.pieces);
  state.spots = dropSpots(state.pieces);
  if (!state.spots.length) state.choosing = false;
  if (!state.pieces.includes(state.picked)) state.picked = null;
  clearGhost();
  show();
  drawPalette();
  drawStatus();
  $("undo").disabled = !state.undo.length;
  $("redo").disabled = !state.redo.length;
  $("clear").disabled = $("fit").disabled = !state.pieces.length;
  $("steps-open").hidden = state.pieces.length < 2;
  $("marble").hidden = $("choose").hidden = !state.spots.length;
  drawSpots();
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
  const bad = new Set(warn ? [...health.floating, ...health.wobbly, ...health.split] : []);
  stage.show(
    state.moving?.rest ?? state.pieces,
    (p) => (bad.has(p) ? "warn" : p === state.picked ? "lit" : "solid"),
  );
}

function problems() {
  const out = [];
  const short = Object.entries(shortfall(state.pieces, stock()));
  if (short.length) {
    out.push(
      `needs ${
        short.map(([t, n]) => `${n} more ${plural(PIECES[t].name.toLowerCase(), n)}`).join(
          ", ",
        )
      }`,
    );
  }
  if (health.floating.length) out.push(`${health.floating.length} not connected to the floor`);
  if (health.wobbly.length) out.push("might tip over");
  if (health.bareEnds) {
    out.push(
      `${health.bareEnds} pipe end${health.bareEnds > 1 ? "s" : ""} without a ring tile`,
    );
  }
  return out;
}

function drawStatus() {
  const s = $("status");
  const n = countParts(state.pieces);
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
  toast(`This build ${bad.join("; ").replace(/^(\d+ (not|pipe))/, "has $1")}.`);
  setTimeout(() => show(), 3200);
};

// ---------- placing pieces ----------

const autoColour = (host) => {
  if (inHand() === "frame") return "clear";
  if (state.moving) return state.moving.piece.c;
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

const inHand = () => state.moving?.piece.t ?? state.held;
const leftOf = (t) => stock()[t] - countPieces(state.pieces)[t];
/** Is the pipe in hand a closed tube? With one half left, there is only a half to put down. */
const fullInHand = () =>
  state.moving
    ? isFull(state.moving.piece)
    : state.full && comesInHalves(state.held) && leftOf(state.held) >= 2;

/** Work out where the piece in hand would click into place under the pointer. */
function aim(x, y) {
  const t = inHand();
  const hit = stage.pick(x, y, isInsert(t));
  const all = state.moving?.rest ?? state.pieces;
  const full = comesInHalves(t) ? fullInHand() : undefined;
  if (!hit) return { snaps: [] };
  if (!hit.piece) {
    if (isInsert(t)) return { snaps: [], why: "Windows and doors clip into clear frame tiles." };
    return {
      snaps: groundSnaps(t, autoColour(), hit.point, all, full).map((s) => ({
        ...s,
        pieces: [s.piece],
      })),
    };
  }
  // Pointing at a window or door means pointing at the clear tile it is in.
  const host = isInsert(hit.piece.t) ? frameOf(hit.piece, all) ?? hit.piece : hit.piece;
  const c = autoColour(host);
  const wrap = (list, extra = []) => list.map((s) => ({ ...s, pieces: [...extra, s.piece] }));
  const w = world(host);

  if (isInsert(t)) {
    if (host.t !== "frame") {
      return { snaps: [], why: "Windows and doors clip into clear frame tiles." };
    }
    const style = state.moving?.piece.style ?? state.style;
    const snaps = insertSnaps(t, c, host, hit.point, all, style);
    return { snaps: wrap(snaps), why: "That clear tile is already full." };
  }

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
      const snaps = tubeSnaps(t, c, w.centre, w.normal.clone().multiplyScalar(s), all, full);
      if (snaps.length) return { snaps: wrap(snaps) };
    }
    return { snaps: [], why: "No room for that tube here." };
  }

  // The pointer is over a single half: a matching half dropped on its middle closes it into a tube.
  const reach = Math.min(...w.ports.map((o) => o.p.distanceTo(hit.point)));
  const pair = t === host.t && full === false && !isFull(host)
    ? [{ id: "pair", pieces: [{ ...host, full: true }], swap: host }]
    : [];
  if (pair.length && reach > 0.28 * w.ports[0].p.distanceTo(w.ports[1].p)) return { snaps: pair };

  // Otherwise use its nearest open end.
  const taken = (o) =>
    all.some((p) =>
      p !== host && isTube(p.t) && world(p).ports.some((q) => q.p.distanceTo(o.p) < 0.05)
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
    // Add the ring tile that joins them, if there is one to spare.
    const joint = ringAt(autoColour(host), o.p, o.d);
    const extra = ringed(o) || leftOf("ring") < 1 || clashes(joint, all) ? [] : [joint];
    const snaps = tubeSnaps(t, c, o.p, o.d, all, full);
    if (snaps.length) return { snaps: wrap(snaps, extra) };
  }
  if (pair.length) return { snaps: pair };
  return { snaps: [], why: "No open end with room on this tube." };
}

function hover(x, y) {
  if (!inHand() || state.step !== null || state.choosing) return;
  if (!state.moving && noneLeft()) return clearGhost();
  const { snaps, why } = aim(x, y);
  state.snaps = snaps;
  state.why = why;
  state.target = snaps.length ? { x, y } : null;
  const keep = snaps.findIndex((s) => s.id === state.variant);
  state.at = Math.max(keep, 0);
  if (keep < 0 && state.moving) {
    // Keep a moved piece facing the way it was, if that fits here.
    const was = state.moving.piece;
    const facing = (p) => {
      if (p.t === "door") return p.open === was.open ? 2 : 0;
      const same = Math.abs(p.q.reduce((sum, v, i) => sum + v * was.q[i], 0)) > 0.999;
      return same
        ? 2
        : isPanel(p.t) && Math.abs(world(p).normal.dot(world(was).normal)) > 0.999
        ? 1
        : 0;
    };
    const scores = snaps.map((s) => facing(s.pieces.at(-1)));
    state.at = Math.max(scores.indexOf(Math.max(...scores)), 0);
  }
  drawGhost();
}
const noneLeft = () => leftOf(state.held) < 1;
const usedUp = (t) => {
  toast(
    leftOf(t) > 0
      ? "A full tube takes two halves, and you only have one left."
      : `You have used every ${PIECES[t].name.toLowerCase()} in your boxes.`,
  );
};

function drawGhost() {
  const s = state.snaps[state.at];
  stage.showGhost(s ? [...s.pieces, ...riders(s)] : []);
  drawBar();
}
/** Windows and doors that come along when their clear tile is moved. */
const riders = (s) =>
  state.moving ? carryInserts(state.moving.piece, s.pieces.at(-1), state.moving.inserts) : [];
/** The floating buttons: for the ghost of a held piece, or for the selected piece. */
function drawBar() {
  const ghost = state.held && !state.carrying && !state.moving && state.snaps[state.at];
  const picked = !state.moving && !state.carrying && !ghost && state.step === null && state.picked;
  $("placer").hidden = !ghost && !picked;
  $("place").hidden = !ghost;
  $("remove").hidden = !picked;
  $("turn").disabled = ghost
    ? state.snaps.length < 2
    : picked
    ? turnsFor(picked, others(picked)).length < 2
    : true;
  const t = ghost ? state.held : picked ? picked.t : null;
  const patterned = t === "door" || (t === "window" && !ghost);
  $("flip").hidden = !patterned && !(ghost && isPanel(t) && edgeChoices(t).length > 1);
  $("flip-name").textContent = patterned ? "Pattern" : "Other edge";
  // The label says what pressing it gives you.
  $("halve").hidden = !t || !comesInHalves(t) || state.snaps[state.at]?.id === "pair";
  $("halve-name").textContent = (ghost ? fullInHand() : t && isFull(picked))
    ? "Use half"
    : "Full tube";
}
function clearGhost() {
  state.snaps = [];
  state.target = null;
  drawGhost();
}
function turn(by = 1) {
  if (!state.snaps.length) return turnPicked(by);
  state.at = (state.at + by + state.snaps.length) % state.snaps.length;
  state.variant = state.snaps[state.at].id;
  play("turn");
  drawGhost();
}
function flip() {
  const { picked } = state;
  if (picked && isInsert(picked.t)) {
    play("turn");
    return replacePicked({ ...picked, style: ((picked.style ?? 0) + 1) % STYLES });
  }
  if (!state.held) return;
  if (isInsert(state.held)) state.style = (state.style + 1) % STYLES;
  const n = edgeChoices(state.held).length;
  state.edge = (state.edge + 1) % n;
  if (state.target) hover(state.target.x, state.target.y);
}
/** Swap between a single half and a full tube, for the pipe in hand or the one selected. */
function halve() {
  const { picked } = state;
  if (picked && comesInHalves(picked.t)) {
    const next = { ...picked, full: !isFull(picked) };
    if (next.full && leftOf(picked.t) < 1) return usedUp(picked.t);
    play(next.full ? "snap" : "remove");
    return replacePicked(next);
  }
  if (state.held && comesInHalves(state.held)) setFull(!state.full);
}
function setFull(full) {
  state.full = full;
  state.variant = null;
  store.set("full", full);
  play("turn");
  drawPipes();
  if (state.target) hover(state.target.x, state.target.y);
}

function place() {
  const s = state.snaps[state.at];
  if (!s) return;
  const rest = (state.moving?.rest ?? state.pieces).filter((p) => p !== s.swap);
  const next = [...rest, ...s.pieces, ...riders(s)];
  const short = shortfall(next, stock());
  const before = shortfall(state.pieces, stock());
  const gone = Object.keys(short).find((t) => short[t] > (before[t] ?? 0));
  if (gone) return usedUp(gone);
  play("snap");
  commit(next, { design: null });
}

// ---------- pieces already on the mat ----------

/** Everything else on the mat. A clear tile's windows and doors count as part of it. */
const others = (piece) => {
  const inserts = new Set(insertsIn(piece, state.pieces));
  return state.pieces.filter((p) => p !== piece && !inserts.has(p));
};

function pick(piece) {
  state.picked = piece;
  show();
  drawBar();
}
/** Swap the selected piece for a changed one and keep it selected. */
function replacePicked(piece) {
  const was = state.picked;
  const inserts = insertsIn(was, state.pieces);
  const moved = carryInserts(was, piece, inserts);
  commit(
    state.pieces.map((p) => (p === was ? piece : moved[inserts.indexOf(p)] ?? p)),
    { design: null, picked: piece },
  );
}
function turnPicked(by) {
  if (!state.picked) return;
  const ways = turnsFor(state.picked, others(state.picked));
  if (ways.length < 2) return;
  play("turn");
  const at = ways.findIndex((p) => samePlace(p, state.picked));
  replacePicked(ways[at < 0 ? 0 : (at + by + ways.length) % ways.length]);
}
function removePicked() {
  if (!state.picked) return;
  play("remove");
  commit(others(state.picked), { design: null });
}

function startMove(piece) {
  play("lift");
  hold(null);
  Object.assign(state, { picked: null, variant: null, moving: null });
  state.moving = { piece, rest: others(piece), inserts: insertsIn(piece, state.pieces) };
  stage.clearMarbles();
  show();
  canvas.style.cursor = "grabbing";
}
/** Let go: click into place, or go back where it came from. */
function endMove(drop) {
  const { piece } = state.moving;
  const why = state.why;
  const put = drop && state.snaps[state.at]?.pieces.at(-1);
  if (put && !samePlace(put, piece)) {
    place();
    state.moving = null;
    pick(state.pieces.includes(put) ? put : piece);
  } else {
    if (put) play("snap");
    state.moving = null;
    clearGhost();
    pick(piece);
    if (drop && !put && why) toast(why);
  }
  clearGhost();
  canvas.style.cursor = "";
}

// ---------- pointer ----------

const canvas = $("view");
let press = null;
let lastTap = null;
const canEdit = () => state.tab === "build" && state.step === null && !state.choosing;

// Runs before the camera controls see the press, so a press on a piece moves it, not the view.
$("stage").addEventListener("pointerdown", (e) => {
  if (e.target !== canvas) return;
  if (press) {
    // A second finger means pinch or slide.
    press.moved = true;
    press.piece = null;
    if (state.moving) endMove(false);
    return;
  }
  const piece = canEdit() && e.button === 0 ? stage.pick(e.clientX, e.clientY)?.piece : null;
  press = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, piece };
  stage.controls.enabled = !piece;
  if (piece) canvas.setPointerCapture(e.pointerId);
}, true);
canvas.addEventListener("pointermove", (e) => {
  if (press && e.pointerId === press.id && !press.moved) {
    press.moved = Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6;
    if (press.moved && press.piece) startMove(press.piece);
  }
  if (state.moving) hover(e.clientX, e.clientY);
  else if (e.pointerType !== "touch" && !e.buttons) {
    hover(e.clientX, e.clientY);
    if (state.choosing) {
      canvas.style.cursor = stage.pickSpot(e.clientX, e.clientY) ? "pointer" : "";
    } else if (canEdit() && !state.held) {
      canvas.style.cursor = stage.pick(e.clientX, e.clientY)?.piece ? "grab" : "";
    }
  }
});
canvas.addEventListener("pointerleave", (e) => {
  if (!state.moving && e.pointerType !== "touch" && !$("placer").contains(e.relatedTarget)) {
    clearGhost();
  }
});
function release(e, drop) {
  if (!press || e.pointerId !== press.id) return;
  const p = press;
  press = null;
  stage.controls.enabled = true;
  if (state.moving) return endMove(drop);
  if (!drop || p.moved || e.button !== 0) return;
  if (state.choosing) {
    const spot = stage.pickSpot(e.clientX, e.clientY);
    if (spot) {
      state.spot = spot.id;
      drawSpots();
      dropMarble();
    }
    return;
  }
  if (!canEdit()) return;
  if (!state.held) return pick(p.piece === state.picked ? null : p.piece);
  const { clientX: x, clientY: y } = e;
  if (noneLeft()) return usedUp(state.held);
  const again = lastTap && state.target && Math.hypot(x - lastTap.x, y - lastTap.y) < 26;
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
}
canvas.addEventListener("pointerup", (e) => release(e, true));
canvas.addEventListener("pointercancel", (e) => release(e, false));

$("remove").onclick = removePicked;
$("turn").onclick = () => turn();
$("flip").onclick = flip;
$("halve").onclick = halve;
$("place").onclick = place;

addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea, dialog")) return;
  const k = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && k === "z") {
    e.preventDefault();
    return e.shiftKey ? travel(state.redo, state.undo) : travel(state.undo, state.redo);
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (k === "m") return toggleSound();
  if (state.step !== null) {
    if (k === "arrowright") $("next").click();
    if (k === "arrowleft") $("prev").click();
    if (k === "escape") closeSteps();
    return;
  }
  if (k === "r") turn(e.shiftKey ? -1 : 1);
  if (k === "f") flip();
  if (k === "h") halve();
  if (k === "delete" || k === "backspace") removePicked();
  if (k === "escape") {
    if (state.choosing) choose(false);
    else if (state.carrying) endCarry(null);
    else if (state.moving) endMove(false);
    else if (state.held) hold(null);
    else pick(null);
  }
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
  hold(null);
  choose(false);
  state.picked = null;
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
$("prev").onclick = () => {
  play("turn");
  setStep(state.step - 1);
};
$("next").onclick = () => {
  play(state.step === steps.length ? "finish" : "snap");
  setStep(state.step + 1);
};
$("step-range").oninput = (e) => setStep(+e.target.value);

// ---------- marbles ----------

let ball = 0;
stage.onTick = tick;
stage.onJoint = joint;

/** Where the next marble goes in: the chosen spot, or else the highest one. */
const dropSpot = () => state.spots.find((s) => s.id === state.spot) ?? state.spots[0];

function drawSpots() {
  stage.showSpots(state.choosing ? state.spots : [], dropSpot()?.id);
  $("choose").setAttribute("aria-pressed", state.choosing);
}
function choose(on) {
  if (state.choosing === on) return;
  state.choosing = on;
  if (on) {
    hold(null);
    pick(null);
    toast(
      state.spots.length > 1
        ? "Tap an arrow to drop marbles there. The yellow one is in use."
        : "This build has one place for a marble to go in.",
    );
  }
  canvas.style.cursor = "";
  drawSpots();
}
$("choose").onclick = () => choose(!state.choosing);

/** What went wrong, or null if the marble rolled out of the end of its run. */
function mishap(marble, start) {
  if (onMat(marble)) {
    if (rodeOut(marble, state.pieces, start)) return null;
    if (marble.on?.t === "funnel") {
      return "The marble shot over the edge of a funnel. Give it less of a drop before that.";
    }
    return marble.on && comesInHalves(marble.on.t) && !isFull(marble.on)
      ? "The marble fell out of an open half pipe. Make that one a full tube to keep it in."
      : "The marble jumped off the track. A full tube would keep it in.";
  }
  const wall = state.pieces.some((p) =>
    !isTube(p.t) && p.t !== "ring" && Math.abs(world(p).normal.y) < 0.5 &&
    world(p).centre.distanceTo(marble.p) < 0.45
  );
  return wall
    ? "A solid tile is in the way. Swap it for a ring tile."
    : "The marble ran out of puff. Give it more of a drop before that spot.";
}
function dropMarble() {
  const start = dropSpot();
  if (!start) return;
  stage.drop(start, ["red", "blue", "yellow", "green", "purple"][ball++ % 5], (marble) => {
    const why = mishap(marble, start);
    play(why ? "stuck" : "finish");
    if (why) toast(why);
  });
}
$("marble").onclick = dropMarble;

// ---------- panels ----------

/** Take a piece type from the palette, or put it back with null. */
function hold(t) {
  Object.assign(state, { held: t, edge: 0, variant: null });
  if (t) {
    state.picked = null;
    choose(false);
  }
  clearGhost();
  canvas.style.cursor = t ? "crosshair" : "";
  $("help").textContent = t
    ? `${
      isInsert(t)
        ? "Point at a clear frame tile, then click to clip it in."
        : "Point at an edge, a ring tile or the mat, then click to snap it on."
    } To stop adding, click the piece here again or press Esc.`
    : "Drag a part onto the mat, or click it to add several. Drag a placed piece to move it, or click it to turn, recolour or remove it. Drag the mat to spin the view.";
  drawPalette();
}

function drawPalette() {
  const have = stock();
  const used = countPieces(state.pieces);
  const colour = state.colour === "auto" ? undefined : COLOURS[state.colour];
  $("palette").innerHTML = TYPES.map((t) => {
    const left = have[t] - used[t];
    const on = state.held === t;
    const count = left === Infinity ? "\u221e" : left;
    return `<button data-type="${t}" aria-pressed="${on}" class="${left < 0 ? "over" : ""}" ${
      left <= 0 && !on ? "disabled" : ""
    }>${
      icon(t, on && (!colour || t === "frame") ? "#ffcc00" : t === "frame" ? undefined : colour)
    }<span>${PIECES[t].name}</span><b${
      left === Infinity ? ` aria-label="no limit"` : ""
    }>${count}</b></button>`;
  }).join("");
}
function drawPipes() {
  $("pipes").innerHTML = [[false, "One half"], [true, "Full tube"]].map(([full, name]) =>
    `<button type="button" data-full="${full}" aria-pressed="${
      full === state.full
    }">${name}</button>`
  ).join("");
}
$("pipes").onclick = (e) => e.target.dataset.full && setFull(e.target.dataset.full === "true");

// ----- dragging a piece out of the palette -----

const palette = $("palette");
let grab = null; // a press that may become a drag
let justCarried = false;

/** With a finger, aim a little above it so the piece stays visible. */
const aimPoint = (e) => ({ x: e.clientX, y: e.clientY - (grab.touch ? 44 : 0) });

function startCarry() {
  closeSteps();
  play("lift");
  state.carrying = grab;
  // The palette is not redrawn until the drop: replacing the pressed button would end the touch.
  Object.assign(state, { held: grab.type, picked: null, edge: 0, variant: null });
  show();
  palette.setPointerCapture(grab.id);
  $("carry").innerHTML = icon(
    grab.type,
    state.colour === "auto" ? "#ffcc00" : COLOURS[state.colour],
  );
  document.body.classList.add("carrying");
}
function carry({ x, y }) {
  const r = canvas.getBoundingClientRect();
  const over = x > r.left && x < r.right && y > r.top && y < r.bottom;
  if (over) hover(x, y);
  else clearGhost();
  // Show the loose icon until the piece finds somewhere to snap.
  $("carry").hidden = state.snaps.length > 0;
  $("carry").style.translate = `${x}px ${y}px`;
  return over;
}
/** Let go at a point, or pass null to cancel. */
function endCarry(point) {
  const over = point && carry(point);
  const { snaps, at, why } = state;
  if (over && snaps.length) place();
  const put = snaps[at]?.pieces.at(-1);
  state.carrying = null;
  grab = null;
  $("carry").hidden = true;
  document.body.classList.remove("carrying");
  hold(null);
  // Leave it selected, ready to turn or recolour.
  pick(over && state.pieces.includes(put) ? put : null);
  if (over && !snaps.length && why) toast(why);
}

palette.addEventListener("pointerdown", (e) => {
  const b = e.target.closest("button");
  if (!b || b.disabled || e.button !== 0 || grab) return;
  const touch = e.pointerType === "touch";
  grab = { type: b.dataset.type, id: e.pointerId, x: e.clientX, y: e.clientY, touch };
  justCarried = false;
});
// Followed across the whole window, since a quick flick can leave the list in one step.
addEventListener("pointermove", (e) => {
  if (!grab || e.pointerId !== grab.id) return;
  const far = Math.hypot(e.clientX - grab.x, e.clientY - grab.y) > 7;
  if (!state.carrying) {
    if (!far) return;
    startCarry();
  }
  if (far) grab.moved = true;
  carry(aimPoint(e));
});
addEventListener("pointerup", (e) => {
  if (!grab || e.pointerId !== grab.id) return;
  if (!state.carrying) return void (grab = null);
  // Pressing and letting go without moving is just a slow tap.
  justCarried = grab.moved;
  endCarry(grab.moved ? aimPoint(e) : null);
});
addEventListener("pointercancel", (e) => {
  if (!grab || e.pointerId !== grab.id) return;
  if (state.carrying) endCarry(null);
  grab = null;
});
// The stylesheet lets the browser scroll the list only along its own length, so a finger moving
// towards the mat always reaches us. Once a piece is picked up, nothing scrolls.
palette.addEventListener("touchmove", (e) => state.carrying && e.preventDefault(), {
  passive: false,
});
palette.addEventListener("contextmenu", (e) => e.preventDefault());

$("palette").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b || justCarried) return void (justCarried = false);
  closeSteps();
  hold(b.dataset.type === state.held ? null : b.dataset.type);
  show();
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
  const { picked, colour } = state;
  if (picked && picked.t !== "frame" && colour !== "auto" && colour !== picked.c) {
    play("paint");
    replacePicked({ ...picked, c: colour });
  }
  drawSwatches();
  drawPalette();
};

function setTab(t) {
  state.tab = t;
  for (const id of ["ideas", "build", "saved"]) {
    $(id).hidden = id !== t;
    $(`tab-${id}`).setAttribute("aria-selected", id === t);
  }
  hold(null);
  pick(null);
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
  // With endless pieces the size is whatever number you ask for.
  $("size-set").hidden = state.endless;
  $("limit-set").hidden = !state.endless;
  $("limit").value = $("limit-range").value = state.limit;
  const boxes = Object.keys(BOXES).filter((k) => state.boxes.includes(k));
  $("using").textContent = state.endless
    ? "Endless pieces"
    : state.counts
    ? "Using your own piece counts"
    : boxes.length
    ? `Using ${boxes.map((k) => k.toUpperCase()).join(", ").replace(/, (?=[^,]*$)/, " and ")}`
    : "No boxes chosen";
}
const LIMIT = { least: 20, most: 400 };
function setLimit(n) {
  state.limit = Math.max(LIMIT.least, Math.min(LIMIT.most, Math.round(+n) || 150));
  store.set("limit", state.limit);
  $("limit").value = $("limit-range").value = state.limit;
}
$("limit").onchange = $("limit-range").oninput = (e) => setLimit(e.target.value);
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
    const pieces = THEMES[state.theme].make(
      seed,
      stock(),
      state.size,
      state.endless ? state.limit : Infinity,
    );
    b.disabled = false;
    b.textContent = "Surprise me";
    if (!pieces) {
      return toast(
        state.endless
          ? "That is too few pieces for this kind. Raise the number and try again."
          : "There are not enough pieces in your boxes for that. Try a smaller size or another kind.",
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
      short ? "Needs more pieces" : `${d.level}, ${countParts(d.pieces)} pieces`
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
      }" alt=""><b>${esc(s.name)}</b><small>${
        countParts(s.pieces)
      } pieces</small></button><button class="link" data-del="${i}">Delete</button></div>`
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
  $("endless").checked = state.endless;
  $("counts-hint").hidden =
    $("box-toggles").hidden =
    $("counts").hidden =
    $("counts-reset").hidden =
      state.endless;
  if (state.endless) return;
  $("counts").innerHTML = TYPES.map((t) =>
    `<label>${icon(t)}<span>${
      PIECES[t].name
    }</span><input type="number" id="count-${t}" data-t="${t}" min="0" max="999" value="${
      stock()[t]
    }"></label>`
  ).join("");
}
for (const b of document.querySelectorAll(".boxes-open")) {
  b.onclick = () => {
    drawBoxes();
    $("boxes").showModal();
  };
}
$("endless").onchange = (e) => {
  state.endless = e.target.checked;
  saveBoxes();
  drawBoxes();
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
  store.set("endless", state.endless);
  drawInvent();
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

// Follow the device until someone picks a side with the button.
const systemDark = matchMedia("(prefers-color-scheme: dark)");
const root = document.documentElement;
const isDark = () => (root.dataset.theme ? root.dataset.theme === "dark" : systemDark.matches);
function retheme() {
  $("theme").textContent = isDark() ? "Light mode" : "Dark mode";
  stage.theme();
}
const chosen = store.get("look", null);
if (chosen === "light" || chosen === "dark") root.dataset.theme = chosen;
retheme();
$("theme").onclick = () => {
  root.dataset.theme = isDark() ? "light" : "dark";
  store.set("look", root.dataset.theme);
};
systemDark.addEventListener("change", retheme);

let quiet = store.get("muted", false) === true;
function drawSound() {
  setMuted(quiet);
  $("sound").textContent = quiet ? "Sound off" : "Sound on";
  $("sound").setAttribute("aria-pressed", !quiet);
}
function toggleSound() {
  quiet = !quiet;
  store.set("muted", quiet);
  drawSound();
  play("snap");
}
$("sound").onclick = toggleSound;
for (const press of ["pointerdown", "pointerup", "touchend", "click", "keydown"]) {
  addEventListener(press, wake, true);
}
drawSound();
new MutationObserver(retheme).observe(document.documentElement, {
  attributeFilter: ["data-theme"],
});

setTab("ideas");
drawInvent();
drawPipes();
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
