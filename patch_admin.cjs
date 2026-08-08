const fs = require('fs');
const file = 'src/components/AdminSettings.tsx';
let content = fs.readFileSync(file, 'utf8');

const importStatement = `import { PassportOcrRegionSettings } from "./document-ocr/PassportOcrRegionSettings";\nimport { ResidenceCardOcrRegionSettings } from "./document-ocr/ResidenceCardOcrRegionSettings";`;
content = content.replace(/import \{ PassportOcrRegionSettings \} from "\.\/document-ocr\/PassportOcrRegionSettings";/, importStatement);

const renderStatement = `{activeTab === "ocr" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-neutral-900 p-8 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm">
            <PassportOcrRegionSettings />
          </div>
          <div className="bg-white dark:bg-neutral-900 p-8 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm">
            <ResidenceCardOcrRegionSettings />
          </div>
        </div>
      )}`;

content = content.replace(/\{activeTab === "ocr" && \(\s*<div className="bg-white dark:bg-neutral-900 p-8 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm">\s*<PassportOcrRegionSettings \/>\s*<\/div>\s*\)\}/, renderStatement);

fs.writeFileSync(file, content, 'utf8');
console.log('AdminSettings patched');
