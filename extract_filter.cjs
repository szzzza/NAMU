const fs = require('fs');
const lines = fs.readFileSync('src/components/ImmigrationTasksJobs.tsx', 'utf8').split('\n');
const start = lines.findIndex(l => l.trim() === 'return (');
console.log(lines.slice(start, start + 120).join('\n'));
