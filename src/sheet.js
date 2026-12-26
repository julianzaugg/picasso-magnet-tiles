// Printable build sheet: picture, shopping list and every step, on A4.
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { iconLayers } from "./icons.js";
import { COLOURS, countParts, countPieces, PIECES, TYPES } from "./pieces.js";
import { makeSteps, tally } from "./steps.js";

const [W, H] = [595.28, 841.89];
const M = 42;
const INK = rgb(0.106, 0.11, 0.2);
const SOFT = rgb(0.38, 0.39, 0.5);
const PAPER = rgb(1, 1, 1);
const hex = (h) => rgb(...[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));

/** `picture(pieces, options)` returns a JPEG data URL. */
export async function buildSheet(name, pieces, picture) {
  const pdf = await PDFDocument.create();
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const plain = await pdf.embedFont(StandardFonts.Helvetica);
  // The built-in fonts cover Latin text only; anything else would throw.
  const known = new Set(bold.getCharacterSet());
  const title = [...name].filter((c) => known.has(c.codePointAt(0))).join("").trim() || "My build";
  pdf.setTitle(title);

  const drawIcon = (page, t, colour, x, y, scale) => {
    const c = hex(colour);
    for (const l of iconLayers(t)) {
      page.drawSvgPath(l.d, {
        x,
        y,
        scale,
        color: l.fill === "tint" || l.fill === "solid" ? c : l.fill === "paper" ? PAPER : undefined,
        opacity: l.fill === "tint" ? 0.45 : 1,
        borderColor: l.stroke ? c : undefined,
        borderWidth: l.stroke ? l.width : 0,
      });
    }
  };
  const image = (list, options) => pdf.embedJpg(picture(list, { type: "image/jpeg", ...options }));

  // Cover: the finished build and what to fetch from the boxes.
  const steps = makeSteps(pieces);
  let page = pdf.addPage([W, H]);
  let size = 30;
  while (bold.widthOfTextAtSize(title, size) > W - 2 * M) size--;
  page.drawText(title, { x: M, y: H - M - 24, size, font: bold, color: INK });
  page.drawText(`${countParts(pieces)} pieces, ${steps.length} steps`, {
    x: M,
    y: H - M - 44,
    size: 12,
    font: plain,
    color: SOFT,
  });
  const cover = await image(pieces, { w: 1400, h: 1050 });
  const cw = W - 2 * M;
  const ch = cw * 0.75;
  page.drawImage(cover, { x: M, y: H - M - 56 - ch, width: cw, height: ch });
  let y = H - M - 56 - ch - 28;
  page.drawText("Pieces you need", { x: M, y, size: 16, font: bold, color: INK });
  const used = countPieces(pieces);
  const kinds = TYPES.filter((t) => used[t]);
  const col = cw / 4;
  y -= 14;
  kinds.forEach((t, i) => {
    const x = M + (i % 4) * col;
    const top = y - Math.floor(i / 4) * 52;
    drawIcon(page, t, "#5a63a0", x - 4, top, 0.8);
    page.drawText(String(used[t]), { x: x + 44, y: top - 17, size: 15, font: bold, color: INK });
    page.drawText(PIECES[t].name, { x: x + 44, y: top - 30, size: 9.5, font: plain, color: SOFT });
  });

  // Steps, six to a page. New pieces in full colour, the rest faded.
  const cellW = (W - 2 * M - 22) / 2;
  const imgH = cellW * 0.7;
  const cellH = (H - 2 * M) / 3;
  for (let i = 0; i < steps.length; i++) {
    if (i % 6 === 0) page = pdf.addPage([W, H]);
    const x = M + (i % 2) * (cellW + 22);
    const top = H - M - Math.floor((i % 6) / 2) * cellH;
    const fresh = new Set(steps[i]);
    const soFar = steps.slice(0, i + 1).flat();
    const shot = await image(soFar, {
      w: 760,
      h: 532,
      look: (p) => (fresh.has(p) ? "solid" : "pale"),
    });
    page.drawText(`Step ${i + 1}`, { x, y: top - 13, size: 14, font: bold, color: INK });
    page.drawImage(shot, { x, y: top - 18 - imgH, width: cellW, height: imgH });
    tally(steps[i]).forEach((g, k) => {
      const gx = x + (k % 2) * (cellW / 2);
      const gy = top - 22 - imgH - Math.floor(k / 2) * 19;
      drawIcon(page, g.t, COLOURS[g.c], gx - 2, gy, 0.36);
      page.drawText(g.text, { x: gx + 20, y: gy - 11, size: 8.5, font: plain, color: INK });
    });
  }
  pdf.getPages().forEach((p, i, all) => {
    const text = `${title}, page ${i + 1} of ${all.length}`;
    p.drawText(text, {
      x: W - M - plain.widthOfTextAtSize(text, 8.5),
      y: 20,
      size: 8.5,
      font: plain,
      color: SOFT,
    });
  });
  return pdf.save();
}
