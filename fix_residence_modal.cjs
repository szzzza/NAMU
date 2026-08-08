const fs = require('fs');
const file = './src/components/ResidenceProviderModal.tsx';
let content = fs.readFileSync(file, 'utf8');

if (!content.includes('import { renderPdfMappings }')) {
  content = content.replace(
    "import { PDFDocument, rgb } from 'pdf-lib';",
    "import { PDFDocument, rgb } from 'pdf-lib';\nimport { renderPdfMappings } from '../utils/renderPdfMappings';\nimport { residenceProviderMapping } from '../config/pdfMappings/residenceProviderMapping';"
  );
}

const targetStart = "      const drawOpts = { font: customFont, size: 11, color: rgb(0,0,0) };";
const targetEnd = "      const pdfBytes = await pdfDoc.save();";

const startIdx = content.indexOf(targetStart);
const endIdx = content.indexOf(targetEnd);

if (startIdx !== -1 && endIdx !== -1) {
  const replacement = `      const pages = pdfDoc.getPages();

      let relText = '';
      if (formData.relationship === 'relative') relText = '친척';
      else if (formData.relationship === 'employer') relText = '고용주';
      else if (formData.relationship === 'other') relText = formData.relationshipOther || '기타';
      
      const pDate = formData.providerDate ? formData.providerDate.split('-') : [];
      const bDate = formData.providerDate ? formData.providerDate.split('-') : [];

      const fieldValues = {
        foreignerName: formData.foreignerName || '',
        foreignerRegistrationNumber: formData.foreignerRegistrationNumber || '',
        name: formData.name || '',
        nationality: formData.nationality || '',
        contact: formData.contact || '',
        registrationNumber: formData.registrationNumber || '',
        
        gender_male: formData.gender === 'male',
        gender_female: formData.gender === 'female',

        relationshipText: relText,

        ownershipType_self: formData.ownershipType === 'self',
        ownershipType_rent: formData.ownershipType === 'rent',
        ownershipType_other: formData.ownershipType === 'other',
        ownershipTypeOtherText: formData.ownershipType === 'other' ? formData.ownershipTypeOther : '',

        housingType_house: formData.housingType === 'house',
        housingType_dormitory: formData.housingType === 'dormitory',
        housingType_lodging: formData.housingType === 'lodging',
        housingType_other: formData.housingType === 'other',
        housingTypeOtherText: formData.housingType === 'other' ? formData.housingTypeOther : '',

        pDate_year: pDate.length === 3 ? pDate[0] : '',
        pDate_month: pDate.length === 3 ? pDate[1] : '',
        pDate_day: pDate.length === 3 ? pDate[2] : '',

        bDate_year: bDate.length === 3 ? bDate[0] : '',
        bDate_month: bDate.length === 3 ? bDate[1] : '',
        bDate_day: bDate.length === 3 ? bDate[2] : '',

        signature_name: formData.name || '',
        confirmation_name: formData.name || ''
      };

      renderPdfMappings(pages, residenceProviderMapping.fields, fieldValues, customFont);
      
`;

  content = content.slice(0, startIdx) + replacement + content.slice(endIdx);
  fs.writeFileSync(file, content, 'utf8');
  console.log("REPLACED SUCCESSFULLY");
} else {
  console.log("TARGET NOT FOUND");
}
