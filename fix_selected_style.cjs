const fs = require('fs');

const file = 'src/components/document-ocr/ResidenceCardOcrRegionSettings.tsx';
let content = fs.readFileSync(file, 'utf8');

// Replace the isSelected styling
content = content.replace(
  /"bg-blue-50\/80 text-blue-600 dark:bg-blue-900\/30 dark:text-blue-400"/,
  '"bg-blue-600 text-white dark:bg-blue-600 dark:text-white"'
);

fs.writeFileSync(file, content, 'utf8');
console.log('Selected style updated');
