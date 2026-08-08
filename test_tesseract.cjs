const { createWorker } = require('tesseract.js');
async function run() {
  const worker = await createWorker('eng');
  console.log(Object.keys(worker));
  // check for getParameters or something
  // look at what we can do via FS or other methods
  await worker.terminate();
}
run();
