const fs = require('fs');
let code = fs.readFileSync('server.ts', 'utf-8');

const regex = /(app\.get\("\/api\/job-contact", async \(req, res\) => {[\s\S]*?if \(!contact\) {[\s\S]*?    })([\s\S]*?)jobContactCache\.set/gm;

const match = regex.exec(code);
if (match) {
  console.log("Matched");
} else {
  console.log("Not matched");
}
