const fs = require('fs');
const file = 'src/components/document-ocr/ResidenceCardOcrRegionSettings.tsx';
let content = fs.readFileSync(file, 'utf8');
content = content.replace(
  '외국인등록증, 거소신고증, 영주증의 앞/뒷면 OCR 인식 영역을 설정합니다.',
  '외국인등록증, 거소증, 영주증의 앞/뒷면 OCR 인식 영역을 설정합니다.'
);
fs.writeFileSync(file, content, 'utf8');
