const fs = require('fs');
const lines = fs.readFileSync('src/components/ImmigrationTasksJobs.tsx', 'utf8').split('\n');
const start = lines.findIndex(l => l.includes('{/* Filter Row */}'));
console.log(lines.slice(start, start + 180).join('\n'));
