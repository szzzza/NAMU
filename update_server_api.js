const fs = require('fs');
let code = fs.readFileSync('server.ts', 'utf-8');

const regex = /(app\.get\("\/api\/job-contact", async \(req, res\) => {.*?)(if \(!contact\) {.*?    })([\s\S]*?)jobContactCache\.set\(url, \{ data: \{ contact, address \}/gms;

const match = regex.exec(code);
if (match) {
  console.log("Matched");
} else {
  console.log("Not matched");
}
