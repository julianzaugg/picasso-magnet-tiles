import { generatorTests } from "./helpers.js";

generatorTests("marble", ["pt100", "ptg100"], ["medium"]);
generatorTests("marble", ["ptg100"], ["medium"]);
