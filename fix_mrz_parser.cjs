const fs = require('fs');
const file = 'src/utils/mrzParser.ts';
let content = fs.readFileSync(file, 'utf8');

// 1. Add repairNameField function
const repairCode = `
export function repairNameField(rawNameBlock: string): { surname: string; givenNames: string; fullName: string; confidence: "high" | "medium" | "low" } {
  let confidence: "high" | "medium" | "low" = "high";
  let str = rawNameBlock.replace(/[^A-Z0-9<]/g, "");

  const trailingRegex = /([<KLI10|]{3,}|<+[<KLI10|]*)$/;
  const match = str.match(trailingRegex);
  if (match) {
    if (/[^<]/.test(match[0])) confidence = "medium";
    str = str.slice(0, str.length - match[0].length);
  }
  
  if (!str.includes("<<")) {
    const candidateRegex = /[KLI10|]*<[KLI10|]*|<[KLI10|]+|[KLI10|]+</g;
    const matches = [];
    const regex2 = /([<KLI10|]{2,})/g;
    let m;
    while ((m = regex2.exec(str)) !== null) {
      if (m[0].includes("<")) {
        matches.push(m);
      }
    }
    
    if (matches.length > 0) {
      const best = matches[0];
      str = str.slice(0, best.index) + "<<" + str.slice(best.index + best[0].length);
      confidence = "medium";
    } else {
      const noBrackets = str.match(/([KLI10|]{2,})/g);
      if (!str.includes("<") && noBrackets && noBrackets.length > 0) {
        const best = noBrackets[0];
        str = str.replace(best, "<<");
        confidence = "medium";
      }
    }
  }
  
  let surname = "";
  let givenNames = "";
  if (str.includes("<<")) {
    const parts = str.split("<<");
    surname = parts[0];
    givenNames = parts.slice(1).join("<");
  } else if (str.includes("<")) {
    const parts = str.split("<");
    surname = parts[0];
    givenNames = parts.slice(1).join("<");
  } else {
    surname = str;
  }
  
  const cleanToken = (token: string) => {
    let repaired = false;
    const res = token.replace(/[KLI10|]*<[KLI10|]*/g, (m) => {
      if (m !== "<") repaired = true;
      return " ";
    }).trim().replace(/\\s+/g, " ");
    return { res, repaired };
  };

  const sur = cleanToken(surname);
  const giv = cleanToken(givenNames);
  if (sur.repaired || giv.repaired) confidence = "medium";
  surname = sur.res;
  givenNames = giv.res;

  if (!surname) confidence = "low";

  return {
    surname,
    givenNames,
    fullName: \`\${surname} \${givenNames}\`.trim(),
    confidence
  };
}
`;

// Insert the new function
content = content.replace('/**\n * Clean and parse name block', repairCode + '\n/**\n * Clean and parse name block');

// Update parseTd3Mrz
const parseReplacement = `
  if (!mrzLine1 || !mrzLine2 || mrzLine1.length !== 44 || mrzLine2.length !== 44) {
    return null;
  }

  if (mrzLine1[0] === "P") {
    const c = mrzLine1[1];
    if (c === "0" || !/^[A-Z<]$/.test(c)) {
      mrzLine1 = "P<" + mrzLine1.slice(2);
    }
  }

  const mrzRaw = \`\${mrzLine1}\\n\${mrzLine2}\`;
`;

content = content.replace(
  '  if (!mrzLine1 || !mrzLine2 || mrzLine1.length !== 44 || mrzLine2.length !== 44) {\n    return null;\n  }\n  \n  const mrzRaw = `${mrzLine1}\\n${mrzLine2}`;',
  parseReplacement
);

// Call repairNameField instead of parseMrzName
content = content.replace(
  '  const { surname, givenNames, fullName } = parseMrzName(rawNameBlock);',
  '  const { surname, givenNames, fullName, confidence: nameConfidence } = repairNameField(rawNameBlock);'
);

// Add fieldValidation for name and nationality
content = content.replace(
  '    composite: true,\n  };',
  '    composite: true,\n    name: nameConfidence === "high",\n    nationality: /^[A-Z]{3}$/.test(mrzLine2.slice(10, 13)),\n  };'
);

// Let's pass the confidences back
// Wait, fieldValidation holds booleans. But we want confidence string.
// Let's add fieldConfidence object to the return type!
content = content.replace(
  '    fieldValidation,\n  };',
  '    fieldValidation,\n    fieldConfidence: {\n      name: nameConfidence,\n      nationality: /^[A-Z]{3}$/.test(nationality) ? "high" : "low",\n    }\n  };'
);

fs.writeFileSync(file, content);
console.log("Updated mrzParser.ts");
