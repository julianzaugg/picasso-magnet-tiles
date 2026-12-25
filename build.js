// Bundles src/ into one self-contained page: magnet-tiles.html
const run = await new Deno.Command("deno", {
  args: ["bundle", "--quiet", "--platform", "browser", "--minify", "src/main.js"],
  stdout: "piped",
  stderr: "inherit",
}).output();
if (!run.success) Deno.exit(1);
const js = new TextDecoder().decode(run.stdout).replaceAll("</script", "<\\/script");
const read = (f) => Deno.readTextFile(`src/${f}`);
const css = await read("style.css");
const html = (await read("index.html")).replace("/*STYLE*/", () => css).replace(
  "/*SCRIPT*/",
  () => js,
);
await Deno.writeTextFile("magnet-tiles.html", html);
console.log(`magnet-tiles.html, ${Math.round(html.length / 1024)} KB`);
