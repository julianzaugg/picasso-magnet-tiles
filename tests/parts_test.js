import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  carryInserts,
  check,
  clashes,
  groundSnaps,
  insertsIn,
  insertSnaps,
  openWay,
  ringAt,
  samePlace,
  tubeSnaps,
  turnsFor,
  world,
} from "../src/geometry.js";
import { countParts, countPieces, ENDLESS, HALVES, isFull } from "../src/pieces.js";
import { decodeDesign, encodeDesign } from "../src/file.js";
import { Builder, v3 } from "../src/lattice.js";
import { THEMES } from "../src/generate.js";
import { verify } from "./helpers.js";

const ring = () => ringAt("red", v3(0.5, 0, 0.5), v3(0, 1, 0));

Deno.test("each half pipe counts as one piece, whichever way it is put down", () => {
  for (const t of HALVES) {
    const ways = groundSnaps(t, "red", v3(0.5, 0, 0.5), [], false);
    const standing = tubeSnaps(t, "red", v3(0.5, 0, 0.5), v3(0, 1, 0), [ring()], false);
    assert(ways.length > 1 && (standing.length > 0 || t === "slope"), t);
    for (const { piece } of [...ways, ...standing]) assertEquals(countParts([piece]), 1);
    for (const { piece } of groundSnaps(t, "red", v3(0.5, 0, 0.5), [], true)) {
      assertEquals(countParts([piece]), 2);
    }
    // First choice on the mat is a gutter that can hold a marble.
    assert(openWay(ways[0].piece).y > 0.99, t);
  }
});

Deno.test("turning a half pipe keeps it a half, and offers its open side all ways round", () => {
  const base = ring();
  const half = tubeSnaps("long", "red", v3(0.5, 0, 0.5), v3(0, 1, 0), [base], false)[0].piece;
  const ways = turnsFor(half, [base]);
  assertEquals(ways.length, 4);
  assert(ways.every((p) => !isFull(p)));
  assertEquals(ways.filter((p) => samePlace(p, half)).length, 1);
});

Deno.test("a tube moved from lying to standing uses no more pieces", () => {
  const lying = groundSnaps("short", "red", v3(5.5, 0, 0.5), [], true)
    .find((s) => Math.abs(world(s.piece).ports[0].d.y) < 0.1).piece;
  const [up] = tubeSnaps("short", "red", v3(0.5, 0, 0.5), v3(0, 1, 0), [ring()], isFull(lying));
  assertEquals(countPieces([up.piece]).short, countPieces([lying]).short);
});

Deno.test("a tile standing right on the middle of a pipe is in the way", () => {
  const b = new Builder().long("red", v3(0, 1, 0), v3(1, 0, 0)).spike("tri", "red", "x", 1, 1, 0);
  assert(clashes(b.pieces[0], [b.pieces[1]]));
});

Deno.test("windows and doors clip into clear tiles, right way up, two doors to a tile", () => {
  const frame = new Builder().wall("frame", "clear", "z", 0, 0, 0).pieces[0];
  const windows = insertSnaps("window", "red", frame, v3(0.5, 0.5, 0), [frame]);
  assertEquals(windows.length, 6);
  const left = insertSnaps("door", "red", frame, v3(0.1, 0.5, 0), [frame])[0].piece;
  assert(world(left).centre.x < 0.5);
  const right = insertSnaps("door", "red", frame, v3(0.1, 0.5, 0), [frame, left])[0].piece;
  assert(world(right).centre.x > 0.5, "the second door takes the free side");
  const full = [frame, left, right];
  assertEquals(insertSnaps("door", "red", frame, v3(0.1, 0.5, 0), full), []);
  assertEquals(insertSnaps("window", "red", frame, v3(0.1, 0.5, 0), full), []);
  verify(full, "door pair");
  assertEquals(turnsFor(left, [frame, right]).length, 5);
  assertEquals(check([left]).floating.length, 1);
});

Deno.test("doors and windows travel with their tile", () => {
  const b = new Builder().wall("frame", "clear", "z", 0, 0, 0).doors("red", 2);
  const [from, ...doors] = b.pieces;
  const to = new Builder().wall("frame", "clear", "x", 4, 1, 3).pieces[0];
  const moved = carryInserts(from, to, doors);
  assertEquals(insertsIn(to, [to, ...moved]).length, 2);
  assertEquals(moved.map((d) => [d.style, d.open, d.right]), [[2, 1, false], [2, 1, true]]);
});

Deno.test("half pipes, windows and doors survive a design file, and nonsense does not", () => {
  const b = new Builder().wall("frame", "clear", "z", 0, 0, 0).doors("red", 2, 2);
  const half = groundSnaps("elbow", "blue", v3(4.5, 0, 0.5), [], false)[0].piece;
  const pieces = [...b.pieces, half];
  assertEquals(decodeDesign(encodeDesign("x", pieces)).pieces, pieces);
  for (const bad of [{ style: 9 }, { open: -1 }, { right: "yes" }]) {
    assertThrows(() => decodeDesign(encodeDesign("x", [{ ...pieces[1], ...bad }])));
  }
  assertThrows(() => decodeDesign(encodeDesign("x", [{ ...half, full: 1 }])));
});

for (const theme of Object.keys(THEMES)) {
  for (const limit of [40, 150, 400]) {
    Deno.test(`endless pieces: ${theme} keeps to ${limit}`, () => {
      for (let seed = 1; seed <= 3; seed++) {
        const pieces = THEMES[theme].make(seed * 7919, ENDLESS, "medium", limit);
        assert(pieces, `seed ${seed} gave nothing`);
        verify(pieces, `${theme} ${limit}`, ENDLESS);
        const n = countParts(pieces);
        assert(n <= limit && n >= Math.min(limit, 300) * 0.4, `${n} pieces for ${limit}`);
      }
    });
  }
}

Deno.test("a pipe lying on the mat is on the floor, one in the air is not", () => {
  const { piece } = groundSnaps("long", "red", v3(0.5, 0, 0.5), [], false)[0];
  assertEquals(check([piece]), { floating: [], wobbly: [], split: [], bareEnds: 0 });
  assertEquals(check([{ ...piece, p: [0.5, 1.5, 0.5] }]).floating.length, 1);
});
