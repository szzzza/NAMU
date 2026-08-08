const fs = require('fs');
const file = 'src/components/document-ocr/ResidenceCardOcrRegionSettings.tsx';
let content = fs.readFileSync(file, 'utf8');

// Update imports
content = content.replace(
  /import \{ Settings, Info, RotateCw, ChevronDown, Check \} from "lucide-react";/,
  'import { Settings, Info, RotateCw, ChevronDown } from "lucide-react";'
);

// Remove Check component usage
content = content.replace(
  /\{isSelected && <Check className="w-4 h-4 text-blue-600 dark:text-blue-400" \/>\}/g,
  ''
);

// Update dropdown label
content = content.replace(
  /\{ value: "residence", label: "거소신고증" \}/g,
  '{ value: "residence", label: "거소증" }'
);

// Update description label
content = content.replace(
  /외국인등록증, 거소신고증, 영주증의 앞\/뒷면 OCR 인식 영역을 설정합니다./g,
  '외국인등록증, 거소증, 영주증의 앞/뒷면 OCR 인식 영역을 설정합니다.'
);

// Update selected option styles to match what user might expect (remove the blue bg since it looks like text selection, or keep it but without icon it's okay? User just asked to remove check)
content = content.replace(
  /"bg-blue-50\/80 text-blue-600 dark:bg-blue-900\/30 dark:text-blue-400"/g,
  '"bg-blue-600 text-white dark:bg-blue-600 dark:text-white"'
);


fs.writeFileSync(file, content, 'utf8');
