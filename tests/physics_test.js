import { assert, assertEquals } from "@std/assert";
import { dropSpots, MARBLE_R, Marbles, MAT_Y, onMat, rollOut, route } from "../src/physics.js";
import { groundSnaps, isTube, world } from "../src/geometry.js";
import { PIECES } from "../src/pieces.js";
import { DESIGNS } from "../src/designs.js";
import { Builder, DOWN, HEADINGS, UP, v3 } from "../src/lattice.js";

const [X] = HEADINGS;
const marbleDesigns = DESIGNS.filter((d) => d.theme === "Marble runs");

/** How deep a marble is inside the flat plastic of any tile, worked out separately from the app. */
function sunk(p, pieces) {
  let worst = MAT_Y + MARBLE_R - p.y;
  for (const piece of pieces) {
    if (isTube(piece.t)) continue;
    const w = world(piece);
    const h = p.clone().sub(w.edges[0].a).dot(w.normal);
    const flat = p.clone().addScaledVector(w.normal, -h);
    if (!w.edges.every((e) => flat.clone().sub(e.a).dot(e.out) < 0)) continue;
    const { hole, opening } = PIECES[piece.t];
    if (opening || (hole && flat.distanceTo(w.centre) < 0.27)) continue;
    worst = Math.max(worst, MARBLE_R + 0.0375 - Math.abs(h));
  }
  return worst;
}

for (const d of marbleDesigns) {
  Deno.test(`five marbles in ${d.name} never pass through a part or each other`, () => {
    const pieces = d.make();
    const m = new Marbles(pieces);
    const [top] = dropSpots(pieces);
    for (let t = 0; t < 40 * 60; t++) {
      if (t % 50 === 0 && m.balls.length < 5) m.drop(top);
      m.advance(1 / 60);
      m.balls.forEach((a, i) => {
        const deep = sunk(a.p, pieces);
        assert(deep < 0.03, `${deep.toFixed(3)} into a tile at ${a.p.toArray()}`);
        for (const b of m.balls.slice(0, i)) {
          assert(a.p.distanceTo(b.p) > 2 * MARBLE_R - 0.03, "two marbles overlap");
        }
      });
    }
  });
}

Deno.test("marbles go in at the highest opening unless told otherwise", () => {
  for (const d of marbleDesigns) {
    const pieces = d.make();
    const spots = dropSpots(pieces);
    assert(spots.length > 1, d.name);
    assertEquals(spots[0].at.y, Math.max(...spots.map((s) => s.at.y)));
    assertEquals(new Set(spots.map((s) => s.id)).size, spots.length);
    for (const s of spots) assertEquals(route(pieces, s)[0], s.piece);
  }
});

Deno.test("a tube holds a marble that falls down it, a single upright half lets it out", () => {
  const drop = (full) => {
    const b = new Builder().elbow("red", v3(0, 2, 0), UP, X);
    b.pieces[0].full = full;
    return rollOut(b.pieces, dropSpots(b.pieces).find((s) => s.d.y > 0.5)).ball;
  };
  assert(drop(true).p.x > 1, "rolls out of the end of the tube");
  assert(Math.abs(drop(false).p.z - 0.5) > 0.3, "falls out of the open side");
});

Deno.test("an open bend holds a slow marble but not a fast one", () => {
  const ride = (storeys, full) => {
    const b = new Builder();
    const y = storeys;
    b.elbow("red", v3(0, y, 0), UP, X);
    let cell = v3(1, y, 0);
    for (; cell.y > 0; cell = cell.clone().add(v3(2, -1, 0))) b.slope("red", cell, X);
    b.uturn("blue", cell, X, HEADINGS[1]);
    b.pieces.at(-1).full = full;
    return rollOut(b.pieces, dropSpots(b.pieces)[0]).finished;
  };
  assert(ride(0, false), "slow and open");
  assert(ride(3, true), "fast and closed");
  assert(!ride(3, false), "fast and open");
});

Deno.test("a solid tile stops a marble", () => {
  const b = new Builder().elbow("red", v3(0, 1, 0), UP, X).long("red", v3(1, 1, 0), X)
    .wall("square", "blue", "x", 3, 1, 0);
  const { ball, finished } = rollOut(b.pieces, dropSpots(b.pieces)[0]);
  assert(!finished && !onMat(ball) && ball.p.x < 3 - MARBLE_R);
});

Deno.test("a marble dropped in a funnel circles down and out of the hole", () => {
  const b = new Builder().funnel("red", v3(0, 1, 0), X);
  const bowl = dropSpots(b.pieces).find((s) => s.kind === "bowl");
  const { ball } = rollOut(b.pieces, bowl);
  assert(onMat(ball));
  assertEquals(route(b.pieces, bowl), b.pieces);
  assert(DOWN.y < 0 && groundSnaps("funnel", "red", v3(0, 0, 0), []).length > 0);
});

Deno.test("a closed slope keeps in a marble that jumps out of an open one", () => {
  const ride = (full) => {
    const b = new Builder().long("red", v3(0, 5, 0), UP).elbow("red", v3(0, 4, 0), UP, X)
      .slope("blue", v3(1, 4, 0), X);
    for (const p of b.pieces) if (p.t === "slope") p.full = full;
    return rollOut(b.pieces, dropSpots(b.pieces)[0]).finished;
  };
  assert(ride(true));
  assert(!ride(false));
});
