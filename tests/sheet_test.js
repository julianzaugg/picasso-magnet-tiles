import { assert, assertEquals } from "@std/assert";
import { PDFDocument } from "pdf-lib";
import { DESIGNS } from "../src/designs.js";
import { buildSheet } from "../src/sheet.js";
import { makeSteps } from "../src/steps.js";

// The smallest JPEG that has a readable size header (1 by 1, no image data needed to embed it).
const header = [
  0xff,
  0xd8,
  0xff,
  0xc0,
  0,
  17,
  8,
  0,
  1,
  0,
  1,
  3,
  1,
  0x11,
  0,
  2,
  0x11,
  0,
  3,
  0x11,
  0,
  0xff,
  0xd9,
];
const jpeg = `data:image/jpeg;base64,${btoa(String.fromCharCode(...header))}`;

Deno.test("build sheet has a cover and six steps to a page, whatever the name", async () => {
  for (const d of DESIGNS) {
    const pieces = d.make();
    const bytes = await buildSheet(`${d.name} \u{1F3F0} \u{57CE}`, pieces, () => jpeg);
    const pdf = await PDFDocument.load(bytes);
    assertEquals(pdf.getPageCount(), 1 + Math.ceil(makeSteps(pieces).length / 6));
    assertEquals(pdf.getTitle(), d.name);
  }
  assert(await buildSheet("\u{1F3F0}", DESIGNS[0].make(), () => jpeg));
});
