import { generatorTests } from "./helpers.js";

generatorTests("marble", ["pt100", "ptg100"], ["large"]);
generatorTests("marble", ["ptg100"], ["large"]);
