const fs = require('fs');
const file = './src/components/AgencyConfirmationModal.tsx';
let content = fs.readFileSync(file, 'utf8');

content = content.replace(
  "import { formatPhoneNumber } from '../lib/utils';",
  "import { formatPhoneNumber } from '../lib/utils';\nimport { renderPdfMappings } from '../utils/renderPdfMappings';\nimport { agencyConfirmationMapping } from '../config/pdfMappings/agencyConfirmationMapping';"
);

const target = `      const pages = pdfDoc.getPages();
      if (pages.length === 0) throw new Error('PDF 템플릿 페이지가 존재하지 않습니다.');
      const firstPage = pages[0];

      const drawText = (text: string, x: number, y: number, size = 12) => {
        if (!text) return;
        firstPage.drawText(text, {
          x, y,
          size,
          font: customFont,
          color: rgb(0, 0, 0),
        });
      };

      drawText(formData.foreignerName, 50, 800);
      drawText(formData.foreignerBirthDate, 50, 780);
      drawText(formData.foreignerPassportNo, 50, 760);
      drawText(formData.foreignerAlienRegNo, 50, 740);
      drawText(formData.foreignerPhone, 50, 720);
      drawText(formData.foreignerVisaStatus, 50, 700);
      
      const tasksStr = formData.delegatedTasks.join(', ') + 
        (formData.delegatedTasks.includes('기타신고') && formData.otherTaskDetail ? \` (\${formData.otherTaskDetail})\` : '');
      drawText(tasksStr, 50, 680);

      const pdfBytes = await pdfDoc.save();`;

const replacement = `      const pages = pdfDoc.getPages();
      if (pages.length === 0) throw new Error('PDF 템플릿 페이지가 존재하지 않습니다.');

      const tasksStr = formData.delegatedTasks.join(', ') + 
        (formData.delegatedTasks.includes('기타신고') && formData.otherTaskDetail ? \` (\${formData.otherTaskDetail})\` : '');

      const fieldValues = {
        foreignerName: formData.foreignerName,
        foreignerBirthDate: formData.foreignerBirthDate,
        foreignerPassportNo: formData.foreignerPassportNo,
        foreignerAlienRegNo: formData.foreignerAlienRegNo,
        foreignerPhone: formData.foreignerPhone,
        foreignerVisaStatus: formData.foreignerVisaStatus,
        tasksStr: tasksStr
      };

      renderPdfMappings(pages, agencyConfirmationMapping.fields, fieldValues, customFont);

      const pdfBytes = await pdfDoc.save();`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync(file, content, 'utf8');
  console.log("REPLACED SUCCESSFULLY");
} else {
  console.log("TARGET NOT FOUND");
}
