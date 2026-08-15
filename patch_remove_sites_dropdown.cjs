const fs = require('fs');
let content = fs.readFileSync('src/components/ImmigrationTasksJobs.tsx', 'utf8');

const regex = /\{\/\*\s*Site Dropdown\s*\*\/\}.*?<\/AnimatePresence>\s*<\/div>/s;
content = content.replace(regex, '');

// Also remove from "Selected Badges Row"
const siteBadgeRegex = /\{selectedSites\.map\(site => \([\s\S]*?<\/span>\s*\)\)\}/s;
content = content.replace(siteBadgeRegex, '');

// Also fix the clear button 
content = content.replace(/setSelectedSites\(\[\]\);\s*/, '');
content = content.replace(/selectedSites\.length > 0 \|\| /g, '');

// Also fix the client-side filtering where it filters by sites
const siteFilterRegex = /\/\/\ 4\. Sites[\s\S]*?if \(\!matchesSite\) return false;\s*\}/s;
content = content.replace(siteFilterRegex, '');

fs.writeFileSync('src/components/ImmigrationTasksJobs.tsx', content);
console.log('Removed Site Dropdown');
