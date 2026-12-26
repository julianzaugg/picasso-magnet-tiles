# Magnet tile workshop

A 3D app for designing builds with three PicassoTiles boxes: the 100-piece Magnetic Tiles (PT100), the 100-piece Marble Run (PTG100) and the 30-piece Windows and Doors (PT30).
It runs entirely in your browser and sends nothing anywhere.

## Use it

Open https://julianzaugg.com/picasso-magnet-tiles/ in any browser, including on a phone.
To run it without the internet, download `magnet-tiles.html` and double-click it.

- **Ideas**: open a ready-made design, or press "Surprise me" to invent a marble run, castle, city or flat pattern from the pieces you own.
- **Build**: drag a part onto the mat, or click a part and then click where each one should go. Press R to turn it and F to use a different edge.
  Drag a piece to move it, or click it to turn, recolour or remove it.
  Pipes and slopes go down as one half or as a full tube of two.
  To close a half, drop another one on its middle, or select it and press H.
  Windows and doors clip into clear frame tiles, and F changes their pattern.
- **Saved**: keep builds in this browser, export them, or import a design file.
- **Build it step by step**: follow a design a few pieces at a time.
- **Drop a marble**: it goes in at the highest opening, or press "Choose where" and tap an arrow.
  Marbles are solid: they bump into parts and each other, and a fast one can jump out of an open half pipe.
- **My boxes**: say which boxes you own, change the counts, or switch on endless pieces.
  With endless pieces, "Surprise me" asks for the most pieces to use instead of a size.

Clicks and marble sounds are on by default; "Sound on" at the top, or the M key, mutes them.

### Export formats

| Format | Use |
| --- | --- |
| PDF | Printable build sheet with a picture, the pieces needed and every step |
| Picture | PNG of the finished build |
| Design file | `.tiles.json`, which can be imported again to keep editing |

Saved builds live in one browser's storage, so export a design file for anything you want to keep for good.

## Piece counts

The counts come from the manufacturer's page (PT100) and retailers' "in the box" lists (PTG100 and PT30).
If your boxes differ, change the numbers under "My boxes", on the Ideas or Build tab.

## Limits

The balance check compares the centre of mass with the footprint.
It does not model magnet strength, so tall or long builds may need a helping hand.
Each half pipe counts as one piece and a full tube as two.
The ready-made designs use full tubes for columns, bends and U-turns, and open halves for slopes and pipes lying flat.
The halves only sit together, so a full pipe needs a ring tile at both ends to hold it.
Marbles are simulated in the browser with friction tuned by eye, so treat a run that only just works as a maybe.
"Surprise me" only offers marble runs where a marble reaches the end in the simulation.
Tube sizes are inferred from the instruction booklet: a slope spans two tiles and drops one.

## Develop

Needs [Deno](https://deno.com) 2.4 or later.

```bash
deno task test
```

```bash
deno task build
```

`deno task build` bundles `src/` into `magnet-tiles.html`, which is committed so the app works straight from a clone.
Pushing to `main` updates the web link.

| File | Role |
| --- | --- |
| `src/pieces.js` | Piece shapes, colours and box contents |
| `src/geometry.js` | Snapping, clashes, balance and build order |
| `src/generate.js` | Random designs |
| `src/designs.js`, `src/marble-designs.js` | Gallery designs |
| `src/physics.js` | Solid marbles and where they can go in |
| `src/view.js` | 3D rendering |
| `src/sound.js` | Sound effects |
| `src/sheet.js`, `src/file.js` | PDF and design files |
| `src/main.js` | User interface |
