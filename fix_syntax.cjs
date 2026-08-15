const fs = require('fs');
let content = fs.readFileSync('src/components/ImmigrationTasksJobs.tsx', 'utf8');

content = content.replace(/\{activeTab !== 'sites' && \(\s*<>\s*\{\/\*\s*Filter Row\s*\*\/\}/, '{/* Filter Row */}');
content = content.replace(/<\/form>\s*<\/div>\s*<\/>\s*\)\}/, '</form>\n      </div>');

fs.writeFileSync('src/components/ImmigrationTasksJobs.tsx', content);
console.log('Fixed syntax by reverting the wrapper around Filter Row');
