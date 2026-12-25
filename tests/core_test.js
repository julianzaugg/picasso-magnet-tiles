import { assert, assertEquals, assertThrows } from "@std/assert";
import { BOXES, countPieces, PIECES } from "../src/pieces.js";
import {
  check,
  clashes,
  groundSnaps,
  panelSnaps,
  samePlace,
  tubePath,
  tubeSnaps,
  turnsFor,
  world,
} from "../src/geometry.js";
import { decodeDesign, encodeDesign } from "../src/file.js";
import { makeSteps } from "../src/steps.js";
import { DESIGNS } from "../src/designs.js";
import { verify } from "./helpers.js";
import { bestRun } from "../src/marble.js";
import { v3 } from "../src/lattice.js";

Deno.test("each box holds 100 pieces", () => {
  for (const b of Object.values(BOXES)) {
    assertEquals(Object.values(b.contents).reduce((a, n) => a + n, 0) + (b.marbles ?? 0), 100);
  }
});

Deno.test("tube paths start and end on their ports", () => {
  for (const [t, d] of Object.entries(PIECES)) {
    if (d.kind !== "tube") continue;
    const path = tubePath(t);
    assert(path[0].distanceTo(v3(...d.ports[0].p)) < 1e-6, t);
    assert(path.at(-1).distanceTo(v3(...d.ports[1].p)) < 1e-6, t);
  }
});

for (const d of DESIGNS) {
  Deno.test(`design: ${d.name}`, () => {
    const pieces = d.make();
    verify(pieces, d.name);
    if (d.theme === "Marble runs") assertEquals(bestRun(pieces).end, "floor");
  });
}

Deno.test("snapping: walls, roofs and tubes land where a hand would put them", () => {
  const [flat] = groundSnaps("square", "red", v3(0.4, 0, 0.6), []);
  assertEquals(flat.piece.p, [0.5, 0, 0.5]);
  const wall = panelSnaps("square", "red", flat.piece, v3(0.95, 0, 0.5), [flat.piece])[0].piece;
  assert(Math.abs(world(wall).centre.y - 0.5) < 1e-4);
  const ring = groundSnaps("ring", "red", v3(0.5, 0, 0.5), [])[0].piece;
  const tubes = tubeSnaps("long", "blue", v3(0.5, 0, 0.5), v3(0, 1, 0), [ring]);
  assertEquals(tubes.length, 1);
  assertEquals(tubes[0].piece.p, [0.5, 1, 0.5]);
  assertEquals(countPieces([flat.piece, wall]).square, 2);
});

Deno.test("design files survive a round trip and reject junk", () => {
  for (const d of DESIGNS) {
    const pieces = d.make();
    assertEquals(decodeDesign(encodeDesign(d.name, pieces)), { name: d.name, pieces });
  }
  const good = JSON.parse(encodeDesign("x", DESIGNS[0].make()));
  for (
    const bad of [{ t: "__proto__" }, { c: "beige" }, { p: [0, 0] }, { q: [0, 0, 0, 0] }, {
      p: [0, null, 0],
    }]
  ) {
    const pieces = [{ ...good.pieces[0], ...bad }];
    assertThrows(() => decodeDesign(JSON.stringify({ ...good, pieces })));
  }
  assertThrows(() => decodeDesign("hello"));
});

Deno.test("steps cover every piece once, a few at a time", () => {
  for (const d of DESIGNS) {
    const pieces = d.make();
    const steps = makeSteps(pieces);
    assertEquals(new Set(steps.flat()).size, pieces.length);
    assert(steps.every((s) => s.length >= 1 && s.length <= 4));
  }
});

Deno.test("a placed piece can be turned through every option and back", () => {
  let checked = 0;
  for (const d of DESIGNS) {
    const pieces = d.make();
    for (const p of pieces.slice(-12)) {
      const rest = pieces.filter((q) => q !== p);
      const ways = turnsFor(p, rest);
      if (ways.length < 2) continue;
      checked++;
      assert(ways.some((w) => samePlace(w, p)), `${d.name}: ${p.t}@${p.p} loses its own position`);
      for (const w of ways) assert(!clashes(w, rest));
    }
  }
  assert(checked > 30, `only ${checked} checked`);
});

Deno.test("a marble run marks one joint per tube, for the sounds", () => {
  const r = bestRun(DESIGNS.find((d) => d.id === "rapids").make());
  assertEquals(r.points.filter((p) => p.joint).length, r.tubes);
});

Deno.test("a full pipe needs a ring tile at both ends, a gutter does not", () => {
  const ring = groundSnaps("ring", "red", v3(0.5, 0, 0.5), [])[0].piece;
  const column = tubeSnaps("long", "blue", v3(0.5, 0, 0.5), v3(0, 1, 0), [ring])[0].piece;
  assertEquals(check([ring, column]).bareEnds, 1);
  const top = { ...ring, p: [0.5, 2, 0.5] };
  assertEquals(check([ring, column, top]).bareEnds, 0);
  const gutter = groundSnaps("long", "blue", v3(5.5, 0, 0.5), []).find((s) => s.id === "g1").piece;
  assertEquals(check([gutter]).bareEnds, 0);
});
