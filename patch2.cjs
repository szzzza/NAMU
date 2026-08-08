const fs = require('fs');
const content = fs.readFileSync('src/services/ocr/passportOcrService.ts', 'utf8');

const target = `            const result = extractPassportIssueDate(text, parsed?.passportExpiryDate);
            passDiag.parsedResult = result;

            if (result.value) {
              result.warnings = result.warnings || [];
              result.warnings.push('중국 여권 발급일 위치 기반 복구 인식을 사용했습니다.');
              (result as any)._internalSource = sourceMeta;
            }`;

const replacement = `            const result = extractPassportIssueDate(text, parsed?.passportExpiryDate);
            
            if (!result.value && parsed?.birthDate && parsed?.passportExpiryDate) {
               const strictCand = extractStrictChnRecoveryCandidate(text, parsed.birthDate, parsed.passportExpiryDate);
               if (strictCand) {
                  result.value = strictCand;
                  result.confidence = "medium";
                  result.warnings = [];
                  delete result.multipleCandidatesFound;
               }
            }

            passDiag.parsedResult = result;

            if (result.value) {
              result.warnings = result.warnings || [];
              if (!result.warnings.some(w => w.includes('중국 여권 발급일 영역에서 날짜를 복구했습니다.')) && !result.warnings.some(w => w.includes('중국 여권 발급일 위치 기반 복구 인식을 사용했습니다.'))) {
                 result.warnings.push('중국 여권 발급일 영역에서 날짜를 복구했습니다.');
              }
              (result as any)._internalSource = sourceMeta;
            }`;

const newContent = content.replace(target, replacement);
fs.writeFileSync('src/services/ocr/passportOcrService.ts', newContent);
console.log("Replacement applied!");
