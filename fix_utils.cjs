const fs = require("fs");
const path = require("path");
const file = path.join(__dirname, "src/lib/utils.ts");
let content = fs.readFileSync(file, "utf8");
content = content.replace(/for \(const \[key, g\] of groups.entries\(\)\) \{/g, 'for (const [key, g] of Array.from(groups.entries())) {');
content = content.replace(/for \(const \[pKey, pG\] of groups.entries\(\)\) \{/g, 'for (const [pKey, pG] of Array.from(groups.entries())) {');
fs.writeFileSync(file, content);
