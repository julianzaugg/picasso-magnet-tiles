// A small vocabulary for describing builds on the tile grid.
import { Vector3 } from "three";
import { attachPanel, insertOn, makePiece, pose, ringAt, UP } from "./geometry.js";
import { PIECES } from "./pieces.js";

export const v3 = (x, y, z) => new Vector3(x, y, z);
export const HEADINGS = [v3(1, 0, 0), v3(0, 0, 1), v3(-1, 0, 0), v3(0, 0, -1)];
const DOWN = v3(0, -1, 0);

export class Builder {
  constructor() {
    this.pieces = [];
  }
  put(t, c, o) {
    this.pieces.push(makePiece(t, c, o.pos, o.quat));
    return this;
  }
  /** Flat tile covering the grid cell whose low corner is (x, z), at height y. */
  floor(t, c, x, y, z) {
    const h = t === "large" ? 1 : 0.5;
    return this.put(t, c, pose(v3(1, 0, 0), v3(0, 0, -1), UP, v3(x + h, y, z + h)));
  }
  /** Upright tile. axis "x" faces along x (sits on the plane at x); axis "z" faces along z. */
  wall(t, c, axis, x, y, z) {
    const h = t === "large" ? 1 : 0.5;
    return axis === "x"
      ? this.put(t, c, pose(v3(0, 0, -1), UP, v3(1, 0, 0), v3(x, y + h, z + h)))
      : this.put(t, c, pose(v3(1, 0, 0), UP, v3(0, 0, 1), v3(x + h, y + h, z)));
  }
  /** Four walls around a w by w footprint. cols and types cycle front, right, back, left. */
  box(t, cols, x, y, z, w = 1) {
    const T = (i) => (Array.isArray(t) ? t[i % t.length] : t);
    const C = (i) => (Array.isArray(cols) ? cols[i % cols.length] : cols);
    return this.wall(T(0), C(0), "z", x, y, z + w).wall(T(1), C(1), "x", x + w, y, z)
      .wall(T(2), C(2), "z", x, y, z).wall(T(3), C(3), "x", x, y, z);
  }
  /** Clip a window into the clear tile just added. */
  window(c, style) {
    this.pieces.push(insertOn(this.pieces.at(-1), { t: "window", c, style }));
    return this;
  }
  /** Hang a pair of doors in the clear tile just added. `open`: 0 closed, 1 ajar, 2 wide. */
  doors(c, style, open = 1, side = 1) {
    const frame = this.pieces.at(-1);
    for (const right of [false, true]) {
      this.pieces.push(insertOn(frame, { t: "door", c, style, open, right }, side));
    }
    return this;
  }
  /** Upright triangle standing on a wall top or the floor. */
  spike(t, c, axis, x, y, z) {
    return axis === "x"
      ? this.put(t, c, pose(v3(0, 0, -1), UP, v3(1, 0, 0), v3(x, y, z + 0.5)))
      : this.put(t, c, pose(v3(1, 0, 0), UP, v3(0, 0, 1), v3(x + 0.5, y, z)));
  }
  /** Triangle lying on the floor: `mid` is the middle of its base, `to` points at its tip. */
  flatTri(t, c, mid, to) {
    return this.put(t, c, pose(to.clone().cross(UP), to.clone(), UP, mid));
  }
  /** Pyramid of four triangles over one cell; dir -1 points it downwards. */
  pyramid(t, cols, x, y, z, dir = 1) {
    const h = PIECES[t].poly[2][1];
    const rise = Math.sqrt(h * h - 0.25);
    const mid = v3(x + 0.5, y, z + 0.5);
    HEADINGS.forEach((d, i) => {
      const up = d.clone().multiplyScalar(-0.5).add(v3(0, dir * rise, 0)).normalize();
      const along = v3(-d.z, 0, d.x);
      this.put(
        t,
        Array.isArray(cols) ? cols[i % cols.length] : cols,
        pose(along, up, along.clone().cross(up), mid.clone().addScaledVector(d, 0.5)),
      );
    });
    return this;
  }
  /** Flat panel joined to edge `edge` of piece `host`. */
  join(t, c, hostWorld, edge, deg = 0, ei = 0, flip = false, align = 0) {
    return this.put(
      t,
      c,
      attachPanel(t, ei, flip, hostWorld.edges[edge], hostWorld.normal, deg, align),
    );
  }

  // ----- tubes: `cell` is the low corner of a grid cube, `d` a heading -----
  ringFace(c, cell, d) {
    this.pieces.push(ringAt(c, centre(cell).addScaledVector(d, 0.5), d));
    return this;
  }
  elbow(c, cell, from, to) {
    return this.put("elbow", c, pose(to, from, to.clone().cross(from), centre(cell)));
  }
  short(c, cell, d) {
    return this.put("short", c, straight(d, centre(cell)));
  }
  long(c, cell, d) {
    return this.put("long", c, straight(d, centre(cell).addScaledVector(d, 0.5)));
  }
  /** Drops one storey while travelling two cells along d. */
  slope(c, cell, d) {
    return this.put(
      "slope",
      c,
      pose(d, UP, d.clone().cross(UP), centre(cell).addScaledVector(d, 0.5).add(v3(0, -0.5, 0))),
    );
  }
  /** Enters `cell` heading d; the hole is one cell further on, in the cell floor. */
  funnel(c, cell, d) {
    const x = d.clone().negate();
    return this.put(
      "funnel",
      c,
      pose(x, UP, x.clone().cross(UP), centre(cell).addScaledVector(d, 1).add(v3(0, -0.5, 0))),
    );
  }
  /** Enters `cell` heading d and comes back out of the neighbouring cell on `side`. */
  uturn(c, cell, d, side) {
    const pos = centre(cell).addScaledVector(d, -0.5).addScaledVector(side, 0.5);
    return this.put("uturn", c, pose(d, side, d.clone().cross(side), pos));
  }
  /** Tube column holding up the floor of a cell, from the ground to height y. Ring at every joint. */
  column(cols, x, y, z) {
    const C = (i) => cols[i % cols.length];
    let h = 0;
    let i = 0;
    this.floor("ring", C(i++), x, 0, z);
    while (h < y) {
      const len = y - h >= 2 ? 2 : 1;
      this.put(
        len === 2 ? "long" : "short",
        C(i++),
        straight(UP, v3(x + 0.5, h + len / 2, z + 0.5)),
      );
      h += len;
      this.floor("ring", C(i++), x, h, z);
    }
    return this;
  }
}

export const centre = (c) => v3(c.x + 0.5, c.y + 0.5, c.z + 0.5);

function straight(d, pos) {
  const y = Math.abs(d.y) > 0.5 ? v3(-Math.sign(d.y), 0, 0) : UP.clone();
  return pose(d.clone(), y, d.clone().cross(y), pos);
}
export { DOWN, UP };
