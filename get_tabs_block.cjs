const fs = require('fs');
const lines = fs.readFileSync('src/components/ImmigrationTasksJobs.tsx', 'utf8').split('\n');

const startIdx = lines.findIndex(l => l.includes('<div className="flex space-x-1 p-1 bg-neutral-100 dark:bg-neutral-800 rounded-xl mb-4 max-w-sm">'));
const endIdx = lines.findIndex(l => l.includes('{/* Filter Row */}'));

console.log(lines.slice(startIdx, endIdx).join('\n'));
