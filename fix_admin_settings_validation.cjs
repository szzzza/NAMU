const fs = require('fs');
const file = 'src/components/AdminSettings.tsx';
let content = fs.readFileSync(file, 'utf8');

const validationCode = `    if (nationalityFormData.mrzCode) {
      if (nationalityFormData.mrzCode.length !== 3) {
        setToast({ message: "MRZ 코드는 3자리 알파벳이어야 합니다.", type: "error" });
        return;
      }
      const duplicate = nationalities.find(
        (n) => n.mrzCode === nationalityFormData.mrzCode && n.id !== selectedNationality?.id
      );
      if (duplicate) {
        setToast({ message: "이미 사용 중인 MRZ 코드입니다.", type: "error" });
        return;
      }
    }

    setIsSaving(true);`;

content = content.replace('    setIsSaving(true);', validationCode);

fs.writeFileSync(file, content);
console.log("Updated validation in AdminSettings.tsx");
