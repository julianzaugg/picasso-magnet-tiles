import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { comesInHalves, parts, PIECES, STYLES } from "../src/pieces.js";
import { geo, SEAT, SOCKETS } from "../src/view.js";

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

Deno.test("plastic stops at the collar, and only the pegs reach into the tile", () => {
  for (const [t, { ports }] of tubes) {
    for (const half of comesInHalves(t) ? [false, true] : [false]) {
      for (const port of ports) {
        assertAlmostEquals(reach(geo(t, half).glass, port), -SEAT, 0.001, `${t} plastic`);
        const tip = reach(geo(t, half).frame, port);
        assert(tip > -SEAT && tip < 0.001, `${t} pegs reach ${tip}`);
      }
    }
  }
});

Deno.test("pipes are counted in halves", () => {
  const X = [0, 0, 0, 1];
  const up = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
  assertEquals(parts({ t: "long", q: X }), 1);
  assertEquals(parts({ t: "long", q: up }), 2);
  assertEquals(parts({ t: "elbow", q: X }), 2);
  assertEquals(parts({ t: "slope", q: X }), 1);
});

Deno.test("a single slope is half a pipe", () => {
  // Halfway along, the wall runs from the bottom up to the centre line and no higher.
  const a = geo("slope", true).glass.attributes.position;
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

Deno.test("every pipe peg lands inside a ring tile socket", () => {
  for (const [t, { ports }] of tubes) {
    for (const { p, d } of ports) {
      const a = geo(t).frame.attributes.position;
      let pegs = 0;
      for (let i = 0; i < a.count; i++) {
        const v = [a.getX(i) - p[0], a.getY(i) - p[1], a.getZ(i) - p[2]];
        const out = v[0] * d[0] + v[1] * d[1] + v[2] * d[2];
        if (out < -0.03 || Math.hypot(...v) > 0.5) continue;
        // Position across the tile face: z, and whichever of x or y the pipe does not point along.
        const across = d[0] ? v[1] : v[0];
        const step = (Math.PI * 2) / SOCKETS.count;
        const a0 = Math.round(Math.atan2(across, v[2]) / step) * step;
        const miss = Math.hypot(
          v[2] - SOCKETS.at * Math.cos(a0),
          across - SOCKETS.at * Math.sin(a0),
        );
        assert(miss < SOCKETS.r, `${t}: peg misses its socket by ${miss - SOCKETS.r}`);
        pegs++;
      }
      assert(pegs > 0 || t === "funnel", `${t} has no pegs`);
    }
  }
});

Deno.test("a half pipe is drawn as half a pipe", () => {
  const size = (g) => {
    g.computeBoundingBox();
    const { min, max } = g.boundingBox;
    return max.clone().sub(min);
  };
  // Straight pipes lose their top; bends lose one side of the plane they bend in.
  for (const [t, axis] of [["long", "y"], ["short", "y"], ["elbow", "z"], ["uturn", "z"]]) {
    const whole = size(geo(t, false).glass)[axis];
    assertAlmostEquals(size(geo(t, true).glass)[axis], whole / 2, 0.001, t);
  }
});

Deno.test("every window and door pattern fits inside a clear tile", () => {
  for (const t of ["window", "door"]) {
    for (let style = 0; style < STYLES; style++) {
      for (const g of Object.values(geo(t, style))) {
        g.computeBoundingBox();
        const { min, max } = g.boundingBox;
        const wide = t === "door" ? [-0.02, 0.41] : [-0.41, 0.41];
        assert(min.x >= wide[0] && max.x <= wide[1], `${t} ${style}: ${min.x} to ${max.x}`);
        assert(min.y >= -0.41 && max.y <= 0.41, `${t} ${style}: ${min.y} to ${max.y}`);
      }
    }
  }
});
