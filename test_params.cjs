const { createWorker } = require('tesseract.js');
async function run() {
  const worker = await createWorker('eng');
  const params = await worker.setParameters({ tessedit_pageseg_mode: '1' });
  console.log(params);
  await worker.terminate();
}
run();
