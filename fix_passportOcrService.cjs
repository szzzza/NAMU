const fs = require("fs");
const path = require("path");

const file = path.join(__dirname, "src/services/ocr/passportOcrService.ts");
let content = fs.readFileSync(file, "utf8");

content = content.replace(
  /import \{ extractPassportIssueDate, IssueDateExtractionResult \} from "\.\.\/\.\.\/utils\/passportIssueDateExtractor";/g,
  'import { extractPassportIssueDate } from "../../utils/passportIssueDateExtractor";\ntype IssueDateExtractionResult = ReturnType<typeof extractPassportIssueDate>;'
);

content = content.replace(
  /\(!issueDateResult\.value \|\| issueDateResult\.confidence === "low" \|\| issueDateResult\.confidence === "none"\)/g,
  '(!issueDateResult.value || issueDateResult.confidence === "low")'
);

fs.writeFileSync(file, content);
