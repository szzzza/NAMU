const fs = require('fs');
let code = fs.readFileSync('./src/components/IntegratedApplicationModal.tsx', 'utf8');

const importStatement = `import { renderPdfMappings } from '../utils/renderPdfMappings';\nimport { integratedApplicationMapping } from '../config/pdfMappings/integratedApplicationMapping';`;

if (!code.includes('renderPdfMappings')) {
  code = code.replace(
    "import { PDFDocument, rgb } from 'pdf-lib';",
    "import { PDFDocument, rgb } from 'pdf-lib';\n" + importStatement
  );
}

const generatePdfStart = code.indexOf('const generatePdf = async () => {');
const setPdfUrlStr = 'const url = URL.createObjectURL(blob);';
const setPdfUrlIndex = code.indexOf(setPdfUrlStr, generatePdfStart);
const blobStrIndex = code.lastIndexOf('const blob = new Blob', setPdfUrlIndex);

const newLogic = `
      // Extract data into field values
      const fieldValues: Record<string, string | boolean | string[]> = {};
      
      fieldValues.surname = formData.surname || '';
      fieldValues.givenNames = formData.givenNames || '';
      fieldValues.birthYear = formData.birthYear || '';
      fieldValues.birthMonth = formData.birthMonth || '';
      fieldValues.birthDay = formData.birthDay || '';
      
      const appDate = \`\${formData.applicationYear || '    '}. \${formData.applicationMonth || '  '}. \${formData.applicationDay || '  '}\`;
      fieldValues.appDate = appDate;
      
      if (formData.gender === 'male') fieldValues.gender_male = true;
      if (formData.gender === 'female') fieldValues.gender_female = true;

      if (formData.nationality) {
          const nat = formData.nationality;
          if (nat.length > 4) {
            const lines = [];
            for (let i = 0; i < nat.length; i += 4) {
              lines.push(nat.substring(i, i + 4));
            }
            fieldValues.nationality_multiline = lines;
          } else {
            fieldValues.nationality = nat;
          }
      }

      if (formData.alienRegistrationNumber) {
          const digits = formData.alienRegistrationNumber.replace(/\\D/g, '');
          for (let i = 0; i < Math.min(digits.length, 13); i++) {
            fieldValues[\`alienReg_\${i}\`] = digits[i];
          }
      }

      fieldValues.passportNumber = formData.passportNumber || '';
      if (formData.passportIssueDate) fieldValues.passportIssueDate = formData.passportIssueDate.replace(/-/g, '.');
      if (formData.passportExpiryDate) fieldValues.passportExpiryDate = formData.passportExpiryDate.replace(/-/g, '.');

      // Manual wrap logic for address to strictly preserve baseline
      if (formData.address) {
          try {
            const maxWidth = 420;
            const words = formData.address.split(' ');
            let line1 = '';
            let line2 = '';
            for (const word of words) {
              if (!line2) {
                const testLine = line1 ? \`\${line1} \${word}\` : word;
                const width = customFont.widthOfTextAtSize(testLine, 10);
                if (width <= maxWidth) {
                  line1 = testLine;
                } else {
                  line2 = word;
                }
              } else {
                line2 = line2 ? \`\${line2} \${word}\` : word;
              }
            }
            if (line2) {
              fieldValues.address_multiline = [line1, line2];
            } else {
              fieldValues.address = line1;
            }
          } catch (e) {
            fieldValues.address_fallback = formData.address;
          }
      }

      fieldValues.mobilePhoneNumber = formData.mobilePhoneNumber || '';
      fieldValues.phoneNumber = formData.phoneNumber || '';

      if (formData.homeCountryAddress) {
          try {
            const maxWidth = customFont.widthOfTextAtSize('Defence Road, Shahabpura, Sialkot, 51310', 10);
            const words = formData.homeCountryAddress.split(' ');
            let line1 = '';
            let line2 = '';
            for (const word of words) {
              if (!line2) {
                const testLine = line1 ? \`\${line1} \${word}\` : word;
                const width = customFont.widthOfTextAtSize(testLine, 10);
                if (width <= maxWidth) {
                  line1 = testLine;
                } else {
                  line2 = word;
                }
              } else {
                line2 = line2 ? \`\${line2} \${word}\` : word;
              }
            }
            if (line2) {
              fieldValues.homeCountryAddress_multiline = [line1, line2];
            } else {
              fieldValues.homeCountryAddress = line1;
            }
          } catch (e) {
            fieldValues.homeCountryAddress_fallback = formData.homeCountryAddress;
          }
      }

      if (formData.homeCountryPhoneNumber) {
          const parts = formData.homeCountryPhoneNumber.split('-');
          if (parts.length >= 3) {
            const line1 = parts.slice(0, 2).join('-');
            const line2 = parts.slice(2).join('-');
            fieldValues.homeCountryPhone_multiline = [line1 + '-', line2];
          } else {
            fieldValues.homeCountryPhone = formData.homeCountryPhoneNumber;
          }
      }

      if (formData.annualIncome) {
          fieldValues.annualIncome = Number(formData.annualIncome.replace(/[^\\d]/g, '')).toLocaleString();
      }

      fieldValues.job = formData.job || '';
      
      if (formData.reentryDate) {
          fieldValues.reentryDate = formData.reentryDate.replace(/-/g, '.');
      }
      
      fieldValues.email = formData.email || '';

      if (formData.bankName || formData.accountNumber) {
          const bankName = formData.bankName ? \`(\${formData.bankName})\` : '';
          const accountNumber = formData.accountNumber || '';
          fieldValues.bankAccountStr = \`\${bankName} \${accountNumber}\`.trim();
      }

      if (formData.surname || formData.givenNames) {
          fieldValues.fullName = \`\${formData.surname || ''} \${formData.givenNames || ''}\`.trim();
          
          const surname = formData.surname || '';
          const givenNames = formData.givenNames || '';
          const fullName = \`\${surname} \${givenNames}\`.trim();
          if (fullName.length > 8) {
            fieldValues.adminSurname = surname;
            fieldValues.adminGivenNames = givenNames;
          } else {
            fieldValues.adminFullName = fullName;
          }
      }

      if (formData.schoolStatus && formData.schoolStatus !== 'none') {
          if (formData.schoolStatus === 'preschool') fieldValues.preschool = true;
          if (formData.schoolStatus === 'elementary') fieldValues.elementary = true;
          if (formData.schoolStatus === 'middle') fieldValues.middle = true;
          if (formData.schoolStatus === 'high') fieldValues.high = true;
      }
      
      if (formData.schoolType) {
          if (formData.schoolType === '인가') fieldValues.schoolType_in = true;
          if (formData.schoolType === '비인가') fieldValues.schoolType_out = true;
      }

      if (formData.schoolName) {
          const name = formData.schoolName.trim();
          if (name.length >= 6 && /(초등학교|중학교|고등학교|학교)$/.test(name)) {
            const match = name.match(/(.*?)\\s*(초등학교|중학교|고등학교|학교)$/);
            if (match && match[1]) {
              fieldValues.schoolName_l1 = match[1];
              fieldValues.schoolName_l2 = match[2];
            } else {
              fieldValues.schoolName_1line = name;
            }
          } else {
            fieldValues.schoolName_1line = name;
          }
      }

      if (formData.schoolPhoneNumber) {
          const phone = formData.schoolPhoneNumber.trim();
          const hyphens = phone.match(/-/g);
          if (hyphens && hyphens.length >= 2) {
            const index = phone.indexOf('-');
            fieldValues.schoolPhone_l1 = phone.substring(0, index + 1);
            fieldValues.schoolPhone_l2 = phone.substring(index + 1);
          } else {
            fieldValues.schoolPhone_1line = phone;
          }
      }

      const getWrappedWorkplaceName = (name) => {
          if (name.length > 7) {
            return { l1: name.substring(0, 7), l2: name.substring(7) };
          } else {
            return { line1: name };
          }
      };

      const getWrappedRegNum = (regNum) => {
          const parts = regNum.split('-');
          if (parts.length >= 3) {
            return { l1: parts[0] + '-' + parts[1] + '-', l2: parts.slice(2).join('-') };
          } else {
            return { line1: regNum };
          }
      };

      const getWrappedPhone = (phone) => {
          const hyphens = phone.match(/-/g);
          if (hyphens && hyphens.length >= 2) {
            const firstHyphenIndex = phone.indexOf('-');
            return { l1: phone.substring(0, firstHyphenIndex + 1), l2: phone.substring(firstHyphenIndex + 1) };
          } else {
            return { line1: phone };
          }
      };

      if (formData.currentWorkplaceName) {
          const res = getWrappedWorkplaceName(formData.currentWorkplaceName);
          if (res.l1) { fieldValues.currentWorkplaceName_l1 = res.l1; fieldValues.currentWorkplaceName_l2 = res.l2; }
          else { fieldValues.currentWorkplaceName_1line = res.line1; }
      }
      if (formData.currentWorkplaceRegNum) {
          const res = getWrappedRegNum(formData.currentWorkplaceRegNum);
          if (res.l1) { fieldValues.currentWorkplaceRegNum_l1 = res.l1; fieldValues.currentWorkplaceRegNum_l2 = res.l2; }
          else { fieldValues.currentWorkplaceRegNum_1line = res.line1; }
      }
      if (formData.currentWorkplacePhone) {
          const res = getWrappedPhone(formData.currentWorkplacePhone);
          if (res.l1) { fieldValues.currentWorkplacePhone_l1 = res.l1; fieldValues.currentWorkplacePhone_l2 = res.l2; }
          else { fieldValues.currentWorkplacePhone_1line = res.line1; }
      }

      if (formData.plannedWorkplaceName) {
          const res = getWrappedWorkplaceName(formData.plannedWorkplaceName);
          if (res.l1) { fieldValues.plannedWorkplaceName_l1 = res.l1; fieldValues.plannedWorkplaceName_l2 = res.l2; }
          else { fieldValues.plannedWorkplaceName_1line = res.line1; }
      }
      if (formData.plannedWorkplaceRegNum) {
          const res = getWrappedRegNum(formData.plannedWorkplaceRegNum);
          if (res.l1) { fieldValues.plannedWorkplaceRegNum_l1 = res.l1; fieldValues.plannedWorkplaceRegNum_l2 = res.l2; }
          else { fieldValues.plannedWorkplaceRegNum_1line = res.line1; }
      }
      if (formData.plannedWorkplacePhone) {
          const res = getWrappedPhone(formData.plannedWorkplacePhone);
          if (res.l1) { fieldValues.plannedWorkplacePhone_l1 = res.l1; fieldValues.plannedWorkplacePhone_l2 = res.l2; }
          else { fieldValues.plannedWorkplacePhone_1line = res.line1; }
      }

      if (formData.applicationType) {
          const typeStr = formData.applicationType;
          if (typeStr.includes('외국인 등록')) fieldValues.appType_1 = true;
          else if (typeStr.includes('등록증 재발급')) fieldValues.appType_2 = true;
          else if (typeStr.includes('체류기간 연장')) fieldValues.appType_3 = true;
          else if (typeStr.includes('체류자격 변경')) { fieldValues.appType_4 = true; fieldValues.targetVisaType_4_1 = formData.targetVisaType || ''; fieldValues.targetVisaType_4_2 = formData.targetVisaType || ''; }
          else if (typeStr.includes('체류자격 부여')) { fieldValues.appType_5 = true; fieldValues.targetVisaType_5_1 = formData.targetVisaType || ''; fieldValues.targetVisaType_5_2 = formData.targetVisaType || ''; }
          else if (typeStr.includes('체류자격 외 활동허가')) { fieldValues.appType_6 = true; fieldValues.targetVisaType_6_1 = formData.targetVisaType || ''; fieldValues.targetVisaType_6_2 = formData.targetVisaType || ''; }
          else if (typeStr.includes('근무처') && (typeStr.includes('변경') || typeStr.includes('추가'))) fieldValues.appType_7 = true;
          else if (typeStr.includes('재입국')) fieldValues.appType_8 = true;
          else if (typeStr.includes('체류지 변경')) fieldValues.appType_9 = true;
          else if (typeStr.includes('등록사항 변경')) fieldValues.appType_10 = true;
      }

      renderPdfMappings(pdfDoc, integratedApplicationMapping, fieldValues, customFont);

`;

const before = code.substring(0, code.indexOf('const drawOpts = { font: customFont, size: 10, color: rgb(0,0,0) };'));
const after = code.substring(blobStrIndex);

fs.writeFileSync('./src/components/IntegratedApplicationModal.tsx', before + newLogic + after, 'utf8');
