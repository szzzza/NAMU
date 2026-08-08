import sys

def main():
    file_path = "src/services/ocr/passportOcrService.ts"
    with open(file_path, "r", encoding="utf-8") as f:
        content = f.read()

    target = '''      // Generic bounded issue-date fallback
      const regexC = /\\b([0-9OoilL]{1,2})[\\s/|\\\\.-]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\\.?[\\s/|\\\\.-]+([0-9OoilL]{4})\\b/gi;
      const regexA = /\\b([0-9OoilL]{4})[-./년年\\s]+([0-9OoilL]{1,2})[-./월月\\s]+([0-9OoilL]{1,2})(?:일日)?\\b/gi;
      const regexB = /\\b([0-9OoilL]{1,2})[-./\\s]+([0-9OoilL]{1,2})[-./\\s]+([0-9OoilL]{4})\\b/gi;

      const rawCands: string[] = [];
      let m;
      while ((m = regexC.exec(visualZoneText)) !== null) rawCands.push(m[0]);
      while ((m = regexA.exec(visualZoneText)) !== null) rawCands.push(m[0]);
      while ((m = regexB.exec(visualZoneText)) !== null) rawCands.push(m[0]);

      const validCands = new Set<string>();
      
      for (const candText of rawCands) {
        const parsedDate = parseDateString(candText);
        if (parsedDate) {
          const parts = parsedDate.formatted.split("-").map(Number);
          const [y, month, d] = parts;
          
          if (!isFutureDate(y, month, d)) {
            const candDateObj = new Date(y, month - 1, d);
            let skip = false;
            
            if (parsed.birthDate) {
              const bParts = parsed.birthDate.split("-").map(Number);
              const bDate = new Date(bParts[0], bParts[1] - 1, bParts[2]);
              if (candDateObj <= bDate) skip = true;
            }
            if (parsed.passportExpiryDate) {
              const eParts = parsed.passportExpiryDate.split("-").map(Number);
              const eDate = new Date(eParts[0], eParts[1] - 1, eParts[2]);
              if (candDateObj >= eDate) skip = true;
            }
            
            if (!skip) {
              validCands.add(parsedDate.formatted);
            }
          }
        }
      }

      if (validCands.size === 1) {
        issueDateResult.value = Array.from(validCands)[0];
        issueDateResult.confidence = "medium";
        issueDateResult.warnings.push("여권 시각영역에서 발급일 후보를 복구했습니다.");
        diagnostics.genericFallbackExecuted = true;
        diagnostics.primaryValue = issueDateResult.value;
        diagnostics.primaryConfidence = issueDateResult.confidence;
      } else {
        diagnostics.genericFallbackExecuted = true;
      }'''

    replacement = '''      const isChn = parsed.nationality === "CHN" || parsed.mrzRaw.includes("CHN");
      
      if (!isChn) {
        // Generic bounded issue-date fallback
        const regexC = /\\b([0-9OoilL]{1,2})[\\s/|\\\\.-]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\\.?[\\s/|\\\\.-]+([0-9OoilL]{4})\\b/gi;
        const regexA = /\\b([0-9OoilL]{4})[-./년年\\s]+([0-9OoilL]{1,2})[-./월月\\s]+([0-9OoilL]{1,2})(?:일日)?\\b/gi;
        const regexB = /\\b([0-9OoilL]{1,2})[-./\\s]+([0-9OoilL]{1,2})[-./\\s]+([0-9OoilL]{4})\\b/gi;

        const rawCands: string[] = [];
        let m;
        while ((m = regexC.exec(visualZoneText)) !== null) rawCands.push(m[0]);
        while ((m = regexA.exec(visualZoneText)) !== null) rawCands.push(m[0]);
        while ((m = regexB.exec(visualZoneText)) !== null) rawCands.push(m[0]);

        const validCands = new Set<string>();
        
        for (const candText of rawCands) {
          const parsedDate = parseDateString(candText);
          if (parsedDate) {
            const parts = parsedDate.formatted.split("-").map(Number);
            const [y, month, d] = parts;
            
            if (!isFutureDate(y, month, d)) {
              const candDateObj = new Date(y, month - 1, d);
              let skip = false;
              
              if (parsed.birthDate) {
                const bParts = parsed.birthDate.split("-").map(Number);
                const bDate = new Date(bParts[0], bParts[1] - 1, bParts[2]);
                if (candDateObj <= bDate) skip = true;
              }
              if (parsed.passportExpiryDate) {
                const eParts = parsed.passportExpiryDate.split("-").map(Number);
                const eDate = new Date(eParts[0], eParts[1] - 1, eParts[2]);
                if (candDateObj >= eDate) skip = true;
              }
              
              if (!skip) {
                validCands.add(parsedDate.formatted);
              }
            }
          }
        }

        if (validCands.size === 1) {
          issueDateResult.value = Array.from(validCands)[0];
          issueDateResult.confidence = "medium";
          issueDateResult.warnings.push("여권 시각영역에서 발급일 후보를 복구했습니다.");
          diagnostics.genericFallbackExecuted = true;
          diagnostics.primaryValue = issueDateResult.value;
          diagnostics.primaryConfidence = issueDateResult.confidence;
        } else {
          diagnostics.genericFallbackExecuted = true;
        }
      } else {
        diagnostics.genericFallbackExecuted = false;
      }'''

    if target in content:
        content = content.replace(target, replacement)
        print("Replaced target")
    else:
        print("Target not found")
        
    with open(file_path, "w", encoding="utf-8") as f:
        f.write(content)

if __name__ == "__main__":
    main()
