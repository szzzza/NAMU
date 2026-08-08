const fs = require('fs');
const file = 'src/components/document-ocr/ResidenceCardUploadModal.tsx';
let content = fs.readFileSync(file, 'utf8');

// replace FRONT_REGIONS and BACK_REGIONS definitions
const oldRegions = `const FRONT_REGIONS = [
  { id: "alienRegistrationNumber", label: "외국인등록번호", x: 0.08, y: 0.20, width: 0.55, height: 0.08 },
  { id: "fullName", label: "성명", x: 0.08, y: 0.32, width: 0.55, height: 0.08 },
  { id: "nationality", label: "국적", x: 0.08, y: 0.45, width: 0.3, height: 0.08 },
  { id: "gender", label: "성별", x: 0.45, y: 0.45, width: 0.15, height: 0.08 },
  { id: "statusOfStay", label: "체류자격", x: 0.08, y: 0.55, width: 0.3, height: 0.08 },
  { id: "issueDate", label: "발급일자", x: 0.08, y: 0.85, width: 0.4, height: 0.08 },
];

const BACK_REGIONS = [
  { id: "stayPeriodTable", label: "체류기간", x: 0.05, y: 0.15, width: 0.9, height: 0.35 },
  { id: "addressHistoryTable", label: "체류지", x: 0.05, y: 0.55, width: 0.9, height: 0.4 },
];`;

content = content.replace(oldRegions, `import { getResidenceRegions } from "../../config/residenceCardOcrRegions";

const REGION_LABELS: Record<string, string> = {
  alienRegistrationNumber: "외국인등록번호",
  fullName: "성명",
  nationality: "국적",
  gender: "성별",
  statusOfStay: "체류자격",
  issueDate: "발급일자",
  stayPeriodTable: "체류기간",
  addressHistoryTable: "체류지",
};`);

// replace regions usage inside render
// {showOcrOverlay && (zoomedImage.side === "front" ? FRONT_REGIONS : BACK_REGIONS).map((region) => (
//   <div key={region.id} ... >
//     ... {region.label} ...

content = content.replace(
  /{showOcrOverlay && \(zoomedImage\.side === "front" \? FRONT_REGIONS : BACK_REGIONS\)\.map\(\(region\) => \(/g,
  `{showOcrOverlay && getResidenceRegions("registration", zoomedImage.side).map((region) => (`
);

content = content.replace(/key=\{region\.id\}/g, `key={region.field}`);
content = content.replace(/\{region\.label\}/g, `{REGION_LABELS[region.field] || region.field}`);

fs.writeFileSync(file, content, 'utf8');
console.log('Modal patched');
