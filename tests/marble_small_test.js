import { generatorTests } from "./helpers.js";

generatorTests("marble", ["pt100", "ptg100"], ["small"]);
generatorTests("marble", ["ptg100"], ["small"]);
