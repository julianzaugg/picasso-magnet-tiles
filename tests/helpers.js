import { assert, assertEquals } from "@std/assert";
import { boxTotals, shortfall } from "../src/pieces.js";
import { buildOrder, check, clashes, isTube } from "../src/geometry.js";
import { THEMES } from "../src/generate.js";
import { runs } from "../src/physics.js";

const stock = boxTotals();

/** A build is valid if it fits the boxes, nothing overlaps, and it all holds together. */
export function verify(pieces, label, limit = stock) {
  assertEquals(shortfall(pieces, limit), {}, `${label}: pieces`);
  pieces.forEach((p, i) => {
    const hit = pieces.slice(0, i).find((q) => clashes(p, [q]));
    assert(!hit, `${label}: ${p.t}@${p.p} clashes with ${hit?.t}@${hit?.p}`);
  });
  const c = check(pieces);
  assertEquals(c.floating.map((p) => `${p.t}@${p.p}`), [], `${label}: floating`);
  assertEquals(c.wobbly.length, 0, `${label}: wobbly`);
  assertEquals(c.bareEnds, 0, `${label}: bare pipe ends`);
  assertEquals(buildOrder(pieces).length, pieces.length);
}

/** Run one theme at each size with one choice of boxes. */
export function generatorTests(theme, bx, sizes = ["small", "medium", "large"]) {
  const { make } = THEMES[theme];
  for (const size of sizes) {
    Deno.test(`generator: ${theme} ${size} with ${bx.join(" + ")}`, () => {
      const s = boxTotals(bx);
      const t0 = performance.now();
      const ns = [];
      for (let seed = 1; seed <= 12; seed++) {
        const pieces = make(seed * 7919, s, size);
        assert(pieces, `seed ${seed} gave nothing`);
        verify(pieces, `${theme} ${size} ${seed}`, s);
        ns.push(pieces.length);
        if (theme === "marble") {
          assert(runs(pieces), `seed ${seed}: the marble never gets to the bottom`);
          assert(pieces.filter((p) => isTube(p.t)).length >= 3);
        }
      }
      console.log(
        theme,
        size,
        bx.join(),
        "pieces",
        ns.join(","),
        Math.round((performance.now() - t0) / 12),
        "ms each",
      );
    });
  }
}
