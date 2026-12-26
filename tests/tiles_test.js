import { generatorTests } from "./helpers.js";

for (const theme of ["castle", "city", "mosaic"]) {
  generatorTests(theme, ["pt100", "ptg100"]);
  generatorTests(theme, ["pt100"]);
}
generatorTests("mosaic", ["ptg100"]);
for (const theme of ["castle", "city"]) generatorTests(theme, ["pt100", "ptg100", "pt30"]);
