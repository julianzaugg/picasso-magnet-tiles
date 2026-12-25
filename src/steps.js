// Break a build into small steps, and describe the pieces in each.
import { buildOrder, world } from "./geometry.js";
import { colourName, PIECES, TYPES } from "./pieces.js";

const PER_STEP = 4;

export function makeSteps(pieces) {
  const steps = [];
  let level = null;
  for (const p of buildOrder(pieces)) {
    const l = Math.floor(world(p).minY + 0.05);
    if (l !== level || steps.at(-1).length >= PER_STEP) steps.push([]);
    steps.at(-1).push(p);
    level = l;
  }
  return steps;
}

/** Group pieces by type and colour: [{t, c, n, text}]. */
export function tally(pieces) {
  const groups = new Map();
  for (const { t, c } of pieces) {
    const g = groups.get(`${t}/${c}`) ?? { t, c, n: 0 };
    g.n++;
    groups.set(`${t}/${c}`, g);
  }
  return [...groups.values()]
    .sort((a, b) => TYPES.indexOf(a.t) - TYPES.indexOf(b.t))
    .map((g) => ({
      ...g,
      text: `${g.n} ${colourName(g.c)} ${PIECES[g.t].name.toLowerCase()}${g.n > 1 ? "s" : ""}`,
    }));
}
