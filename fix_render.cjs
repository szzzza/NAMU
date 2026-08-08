const fs = require('fs');
const file = './src/utils/renderPdfMappings.ts';
let content = fs.readFileSync(file, 'utf8');

const target = `    } else if (mapping.type === "erase") {
      if (value && mapping.eraseRect) {
        page.drawRectangle({ x: mapping.x, y: mapping.y, width: mapping.eraseRect.width, height: mapping.eraseRect.height, color: rgb(1, 1, 1) });
        stats.renderedCount++;
      }
    }`;

const replace = `    } else if (mapping.type === "erase") {
      if (value && mapping.eraseRect) {
        page.drawRectangle({ x: mapping.x, y: mapping.y, width: mapping.eraseRect.width, height: mapping.eraseRect.height, color: rgb(1, 1, 1) });
        stats.renderedCount++;
      }
    } else if (mapping.type === "check") {
      if (value) {
        page.drawLine({ start: { x: mapping.x, y: mapping.y + 4 }, end: { x: mapping.x + 3, y: mapping.y + 1 }, thickness: 1.5, color: rgb(0, 0, 0) });
        page.drawLine({ start: { x: mapping.x + 3, y: mapping.y + 1 }, end: { x: mapping.x + 8, y: mapping.y + 8 }, thickness: 1.5, color: rgb(0, 0, 0) });
        stats.renderedCount++;
      }
    }`;

if (content.includes(target)) {
  content = content.replace(target, replace);
  fs.writeFileSync(file, content, 'utf8');
  console.log("REPLACED SUCCESSFULLY");
} else {
  console.log("TARGET NOT FOUND");
}
