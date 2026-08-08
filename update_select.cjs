const fs = require('fs');

const file = 'src/components/document-ocr/ResidenceCardOcrRegionSettings.tsx';
let content = fs.readFileSync(file, 'utf8');

// Remove Check import
content = content.replace(
  /import \{ Settings, Info, RotateCw, ChevronDown, Check \} from "lucide-react";/,
  'import { Settings, Info, RotateCw, ChevronDown } from "lucide-react";'
);

// Remove Check component usage
content = content.replace(
  /\{isSelected && <Check className="w-4 h-4 text-blue-600 dark:text-blue-400" \/>\}/g,
  ''
);

// Update label
content = content.replace(
  /\{ value: "residence", label: "거소신고증" \}/g,
  '{ value: "residence", label: "거소증" }'
);

fs.writeFileSync(file, content, 'utf8');
console.log('Updated');
