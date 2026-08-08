const fs = require('fs');
const file = 'src/components/AdminSettings.tsx';
let content = fs.readFileSync(file, 'utf8');

const replacement = `      const seenMrzCodes = new Set(importMode === "append" ? nationalities.map(n => n.mrzCode).filter(Boolean) : []);
      for (const row of importData) {`;

content = content.replace('      for (const row of importData) {', replacement);

const innerReplacement = `        } else if (importTarget === "nationalities") {
          const name = String(row[columnMapping.name] || "").trim();
          const englishName = columnMapping.englishName
            ? String(row[columnMapping.englishName] || "").trim()
            : "";
          const rawMrzCode = columnMapping.mrzCode
            ? String(row[columnMapping.mrzCode] || "").trim()
            : "";
          
          let mrzCode = "";
          
          if (rawMrzCode) {
            mrzCode = rawMrzCode.replace(/[^a-zA-Z]/g, "").toUpperCase();
            if (mrzCode.length !== 3) mrzCode = "";
          }
          
          if (name) {
            // Check for duplicate MRZ code
            if (mrzCode) {
              if (seenMrzCodes.has(mrzCode)) {
                console.warn("Duplicate MRZ Code found during import, clearing MRZ Code for:", name);
                mrzCode = "";
              } else {
                seenMrzCodes.add(mrzCode);
              }
            }

            await addDoc(collection(db, "nationalities"), {
              name,
              englishName,
              mrzCode,
              createdAt: new Date().toISOString(),
            });
          }
        } else if (importTarget === "taskChecklists") {`;

content = content.replace(
`        } else if (importTarget === "nationalities") {
          const name = String(row[columnMapping.name] || "").trim();
          const englishName = columnMapping.englishName
            ? String(row[columnMapping.englishName] || "").trim()
            : "";
          const rawMrzCode = columnMapping.mrzCode
            ? String(row[columnMapping.mrzCode] || "").trim()
            : "";
          
          let mrzCode = "";
          let skipRecord = false;
          
          if (rawMrzCode) {
            mrzCode = rawMrzCode.replace(/[^a-zA-Z]/g, "").toUpperCase();
            if (mrzCode.length !== 3) mrzCode = "";
          }
          
          if (name) {
            // Check for duplicate MRZ code if provided
            if (mrzCode) {
              const q = query(collection(db, "nationalities"), where("mrzCode", "==", mrzCode));
              const snap = await getDocs(q);
              if (!snap.empty) {
                // If it already exists, skip it or clear it. We will clear it for import safety to avoid overwrite or failure
                mrzCode = "";
                console.warn("Duplicate MRZ Code found during import, clearing MRZ Code for:", name);
              }
            }

            await addDoc(collection(db, "nationalities"), {
              name,
              englishName,
              mrzCode,
              createdAt: new Date().toISOString(),
            });
          }
        } else if (importTarget === "taskChecklists") {`,
  innerReplacement
);

fs.writeFileSync(file, content);
console.log("Updated importData duplicate check in AdminSettings.tsx");
