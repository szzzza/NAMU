import re

with open('src/components/WarrantModal.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

# We need to replace from:
# `const drawOpts = { font: customFont, size: 11, color: rgb(0,0,0) };`
# to just before `const pdfBytes = await pdfDoc.save();`

# We will look for: `const page1 = pages[0];` and `const pdfBytes = await pdfDoc.save();`

start_marker = "const page1 = pages[0];"
end_marker = "const pdfBytes = await pdfDoc.save();"

start_idx = content.find(start_marker)
end_idx = content.find(end_marker)

if start_idx == -1 or end_idx == -1:
    print("Markers not found")
    exit(1)

new_logic = """const page1 = pages[0];
            
            if (page1) {
              const fieldValues: Record<string, any> = {};

              if (isImmigration) {
                if (formData.delegatorName) {
                  fieldValues['imm_delegatorName1'] = formData.delegatorName;
                  fieldValues['imm_delegatorName2'] = formData.delegatorName;
                  fieldValues['imm_delegatorName_bottom'] = formData.delegatorName;
                }
                if (formData.alienRegNumber) fieldValues['imm_alienRegNumber'] = formData.alienRegNumber;
                if (formData.delegatorPhone) fieldValues['imm_delegatorPhone'] = formData.delegatorPhone;
                if (formData.delegatorAddress) fieldValues['imm_delegatorAddress'] = formData.delegatorAddress;
                
                if (formData.delegateeName) {
                  fieldValues['imm_delegateeName1'] = formData.delegateeName;
                  fieldValues['imm_delegateeName2'] = formData.delegateeName;
                }
                const delBirth = formData.delegateeBirthYear && formData.delegateeBirthMonth && formData.delegateeBirthDay
                  ? `${formData.delegateeBirthYear}.${formData.delegateeBirthMonth}.${formData.delegateeBirthDay}` : '';
                if (delBirth) fieldValues['imm_delegateeBirthDate'] = delBirth;
                if (formData.delegateePhone) fieldValues['imm_delegateePhone'] = formData.delegateePhone;
                if (formData.delegateeAddress) fieldValues['imm_delegateeAddress'] = formData.delegateeAddress;
                if (formData.relationToDelegator) fieldValues['imm_relationToDelegator'] = formData.relationToDelegator;

                if (formData.immigrationMatters && formData.immigrationMatters.length > 0) {
                  fieldValues['imm_immigrationMatters'] = formData.immigrationMatters.map(m => `[ V ] ${m}`);
                }

                if (formData.warrantDate) {
                  fieldValues['imm_warrantYear'] = formData.warrantDate.getFullYear().toString();
                  fieldValues['imm_warrantMonth'] = (formData.warrantDate.getMonth() + 1).toString().padStart(2, '0');
                  fieldValues['imm_warrantDay'] = formData.warrantDate.getDate().toString().padStart(2, '0');
                }
              } else {
                if (formData.delegatorName) {
                  fieldValues['std_delegatorName'] = formData.delegatorName;
                  fieldValues['std_delegatorName_bottom'] = formData.delegatorName;
                }
                
                if (formData.delegatorBirthYear) {
                  fieldValues['std_delegatorBirthDate'] = `${formData.delegatorBirthYear || '    '}. ${formData.delegatorBirthMonth || '  '}. ${formData.delegatorBirthDay || '  '}.`;
                }

                if (formData.delegatorAddress) {
                  const words = formData.delegatorAddress.split(' ');
                  let firstLine = '';
                  let secondLine = '';
                  for (const word of words) {
                    if (!secondLine && (firstLine === '' || firstLine.length + 1 + word.length <= 22)) {
                      firstLine += (firstLine ? ' ' : '') + word;
                    } else {
                      secondLine += (secondLine ? ' ' : '') + word;
                    }
                  }
                  if (secondLine) {
                    fieldValues['std_delegatorAddress_multi'] = [firstLine, secondLine];
                  } else {
                    fieldValues['std_delegatorAddress_single'] = firstLine;
                  }
                }
                if (formData.delegatorPhone) fieldValues['std_delegatorPhone'] = formData.delegatorPhone;

                if (formData.delegateeName) fieldValues['std_delegateeName'] = formData.delegateeName;
                if (formData.delegateeBirthYear) {
                  fieldValues['std_delegateeBirthDate'] = `${formData.delegateeBirthYear || '    '}. ${formData.delegateeBirthMonth || '  '}. ${formData.delegateeBirthDay || '  '}.`;
                }
                if (formData.relationToDelegator) fieldValues['std_relationToDelegator'] = formData.relationToDelegator;

                if (formData.delegateeAddress) {
                  const words = formData.delegateeAddress.split(' ');
                  let firstLine = '';
                  let secondLine = '';
                  for (const word of words) {
                    if (!secondLine && (firstLine === '' || firstLine.length + 1 + word.length <= 46)) {
                      firstLine += (firstLine ? ' ' : '') + word;
                    } else {
                      secondLine += (secondLine ? ' ' : '') + word;
                    }
                  }
                  if (secondLine) {
                    fieldValues['std_delegateeAddress_multi'] = [firstLine, secondLine];
                  } else {
                    fieldValues['std_delegateeAddress_single'] = firstLine;
                  }
                }
                if (formData.delegateePhone) fieldValues['std_delegateePhone'] = formData.delegateePhone;

                if (formData.delegatedMatters && formData.delegatedMatters.length > 0) {
                  fieldValues['std_delegatedMatters'] = formData.delegatedMatters.map((m, idx) => ({
                    index: `${idx + 1}.`,
                    title: m.title || '',
                    quantity: m.quantity ? m.quantity + ' 통' : '',
                    usage: m.usage || ''
                  }));
                }

                if (formData.warrantYear) fieldValues['std_warrantYear'] = formData.warrantYear;
                if (formData.warrantMonth) fieldValues['std_warrantMonth'] = formData.warrantMonth;
                if (formData.warrantDay) fieldValues['std_warrantDay'] = formData.warrantDay;
              }

              renderPdfMappings(pages, warrantMapping.fields, fieldValues, customFont);
            }

      """

new_content = content[:start_idx] + new_logic + content[end_idx:]

with open('src/components/WarrantModal.tsx', 'w', encoding='utf-8') as f:
    f.write(new_content)
    
print("Patched successfully")
