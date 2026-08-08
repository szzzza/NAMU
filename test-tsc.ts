import { createWorker } from "tesseract.js";
createWorker("eng", 1, { logger: m => console.log(m) });
