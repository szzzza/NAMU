const fs = require('fs');
const lines = fs.readFileSync('src/components/ImmigrationTasksJobs.tsx', 'utf8').split('\n');

const startIdx = lines.findIndex(l => l.includes('{/* Filter Row */}'));
const endIdx = lines.findIndex((l, i) => i > startIdx && l.includes('{loading && !loadingMore && jobs.length === 0 ? ('));

console.log(lines.slice(startIdx, endIdx).join('\n'));
