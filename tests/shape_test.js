import { assert, assertAlmostEquals } from "@std/assert";
import { PIECES } from "../src/pieces.js";
import { geo, SEAT } from "../src/view.js";

/** Furthest a mesh reaches out of a port, measured along the port's direction. */
function reach(geometry, { p, d }) {
  const a = geometry.attributes.position;
  let out = -Infinity;
  for (let i = 0; i < a.count; i++) {
    const v = [a.getX(i) - p[0], a.getY(i) - p[1], a.getZ(i) - p[2]];
    if (Math.hypot(...v) < 0.4) out = Math.max(out, v[0] * d[0] + v[1] * d[1] + v[2] * d[2]);
  }
  return out;
}

const tubes = Object.entries(PIECES).filter(([, d]) => d.kind === "tube");

Deno.test("plastic stops exactly at the end ring on every tube", () => {
  for (const [t, { ports }] of tubes) {
    for (const port of ports) {
      assertAlmostEquals(reach(geo(t).glass, port), -SEAT, 0.001, `${t} plastic`);
      const ring = reach(geo(t).frame, port);
      assert(ring > -SEAT && ring < 0, `${t} ring reaches ${ring}`);
    }
  }
});

Deno.test("slopes are half pipes", () => {
  // Halfway along, the wall runs from the bottom up to the centre line and no higher.
  const a = geo("slope").glass.attributes.position;
  let top = -Infinity;
  for (let i = 0; i < a.count; i++) if (Math.abs(a.getX(i)) < 0.05) top = Math.max(top, a.getY(i));
  assert(top < 0.06, `wall reaches ${top}`);
});

Deno.test("the funnel wall runs all the way round, with no gaps", () => {
  const a = geo("funnel").glass.attributes.position;
  let low = Infinity;
  for (let i = 0; i < a.count; i++) low = Math.min(low, a.getY(i));
  assertAlmostEquals(low, SEAT, 0.001);
  // Walk round the bowl wall just under the rim: there is plastic, or the opening to the chute.
  const angles = new Set();
  for (let i = 0; i < a.count; i++) {
    if (a.getY(i) > 0.3) {
      angles.add(Math.floor((Math.atan2(a.getZ(i), a.getX(i)) * 180) / Math.PI / 6));
    }
  }
  assert(angles.size >= 58, `wall covers only ${angles.size} of 60 sectors`);
});
