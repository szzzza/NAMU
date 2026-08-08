const { createWorker } = require('tesseract.js');
async function run() {
  const worker = await createWorker('eng');
  console.log(Object.keys(worker));
  await worker.terminate();
}
run();
