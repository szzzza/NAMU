const fs = require('fs');
const code = fs.readFileSync('src/components/TaskList.tsx', 'utf8');
const lines = code.split('\n');

let start = -1;
let end = -1;

for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes('<span>고객명</span>')) {
    start = i - 5;
  }
  if (start !== -1 && lines[i].includes('고객 연락처')) {
    end = i + 10;
    break;
  }
}

if (start !== -1 && end !== -1) {
  console.log(lines.slice(start, end).join('\n'));
} else {
  console.log('Not found');
}
