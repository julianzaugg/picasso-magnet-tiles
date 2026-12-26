// Break a build into small steps, and describe the pieces in each.
import { buildOrder, world } from "./geometry.js";
import { colourName, parts, PIECES, TYPES } from "./pieces.js";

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
  for (const piece of pieces) {
    const { t, c } = piece;
    const g = groups.get(`${t}/${c}`) ?? { t, c, n: 0 };
    g.n += parts(piece);
    groups.set(`${t}/${c}`, g);
  }
  return [...groups.values()]
    .sort((a, b) => TYPES.indexOf(a.t) - TYPES.indexOf(b.t))
    .map((g) => ({
      ...g,
      text: `${g.n} ${g.c === "clear" ? "" : `${colourName(g.c)} `}${
        plural(PIECES[g.t].name.toLowerCase(), g.n)
      }`,
    }));
}

/** "bend half" becomes "bend halves", everything else just gains an s. */
export const plural = (name, n) =>
  n === 1 ? name : name.endsWith("half") ? `${name.slice(0, -1)}ves` : `${name}s`;
