const fs = require('fs');
let content = fs.readFileSync('src/services/ocr/passportOcrService.ts', 'utf8');

const targetFunctionRegex = /export function extractStrictChnRecoveryCandidate[\s\S]*?if \(valid\.length === 1\) \{\s*return valid\[0\];\s*\}\s*return null;\s*\}/;

const newFunction = `type CandidateMatch = {
  raw: string;
  startIndex: number;
  endIndex: number;
  type: string;
  value: string;
};

export function extractStrictChnRecoveryCandidate(text: string, birthDateStr?: string, expiryDateStr?: string): string | null {
  const matches: CandidateMatch[] = [];
  const lines = text.split(/\\r?\\n/);

  // We enforce word boundaries around the 4 characters to avoid partial matches on longer strings.
  // We will also manually validate the extracted year string.
  const regexC_generalized = /(?:^|[^0-9A-Za-z])([0-9OoilL]{1,2})[\\s/|\\\\.-]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\\.?[\\s/|\\\\.-]+([0-9OoilL]{4})(?=$|[^0-9A-Za-z])/gi;
  const regexHybrid = /(?:^|[^0-9A-Za-z])([0-9OoilL]{1,2})[\\s/|\\\\.-]+([0-9OoilL]{1,2}[A-Za-z]?)\\s*[월月]?[\\s/|\\\\.-]*(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\\.?[\\s/|\\\\.-]+([0-9OoilL]{4})(?=$|[^0-9A-Za-z])/gi;
  const regexA = /(?:^|[^0-9A-Za-z])([0-9OoilL]{4})[-./년年\\s]+([0-9OoilL]{1,2})[-./월月\\s]+([0-9OoilL]{1,2})(?:일日)?(?=$|[^0-9A-Za-z])/gi;
  const regexB = /(?:^|[^0-9A-Za-z])([0-9OoilL]{1,2})[-./\\s]+([0-9OoilL]{1,2})[-./\\s]+([0-9OoilL]{4})(?=$|[^0-9A-Za-z])/gi;

  function validateYearToken(yearStr: string): boolean {
    return yearStr.length === 4;
  }

  let lineOffset = 0;
  lines.forEach(line => {
    let match;
    
    regexHybrid.lastIndex = 0;
    while ((match = regexHybrid.exec(line)) !== null) {
      if (validateYearToken(match[4])) {
        const parsed = parseHybridMatch(match[1], match[2], match[3], match[4]);
        if (parsed) {
          matches.push({
            raw: match[0],
            startIndex: lineOffset + match.index,
            endIndex: lineOffset + match.index + match[0].length,
            type: 'hybrid',
            value: parsed.formatted
          });
        }
      }
      // To allow overlapping searches from different regexes, we don't mutate the string.
      // But we must move lastIndex manually if match[0] is empty, though here it's not.
    }
    
    regexC_generalized.lastIndex = 0;
    while ((match = regexC_generalized.exec(line)) !== null) {
      if (validateYearToken(match[3])) {
        // match[0] includes the lookbehind-like non-alphanumeric character if it's not start of string.
        // We can just parse the extracted groups to be safe, but parseDateString expects the whole text.
        // Let's re-construct the core match.
        const coreMatch = match[1] + " " + match[2] + " " + match[3];
        const parsed = parseDateString(coreMatch);
        if (parsed) {
          matches.push({
            raw: match[0],
            startIndex: lineOffset + match.index,
            endIndex: lineOffset + match.index + match[0].length,
            type: 'c_gen',
            value: parsed.formatted
          });
        }
      }
    }

    regexA.lastIndex = 0;
    while ((match = regexA.exec(line)) !== null) {
      if (validateYearToken(match[1])) {
        const coreMatch = match[1] + "-" + match[2] + "-" + match[3];
        const parsed = parseDateString(coreMatch);
        if (parsed) {
          matches.push({
            raw: match[0],
            startIndex: lineOffset + match.index,
            endIndex: lineOffset + match.index + match[0].length,
            type: 'a',
            value: parsed.formatted
          });
        }
      }
    }

    regexB.lastIndex = 0;
    while ((match = regexB.exec(line)) !== null) {
      if (validateYearToken(match[3])) {
        const coreMatch = match[1] + "-" + match[2] + "-" + match[3];
        const parsed = parseDateString(coreMatch);
        if (parsed) {
          matches.push({
            raw: match[0],
            startIndex: lineOffset + match.index,
            endIndex: lineOffset + match.index + match[0].length,
            type: 'b',
            value: parsed.formatted
          });
        }
      }
    }
    
    lineOffset += line.length + 1; // +1 for newline
  });

  // Filter overlapping spans: Prefer hybrid, then longest match.
  // A match is rejected if its span is completely contained inside another stronger match.
  const validMatches: CandidateMatch[] = [];
  
  for (const m of matches) {
    let isSubsumed = false;
    for (const other of matches) {
      if (m === other) continue;
      
      const isOverlap = (m.startIndex >= other.startIndex && m.startIndex < other.endIndex) ||
                        (m.endIndex > other.startIndex && m.endIndex <= other.endIndex);
                        
      if (isOverlap) {
        // If other is hybrid and m is not, other wins.
        if (other.type === 'hybrid' && m.type !== 'hybrid') {
          isSubsumed = true;
          break;
        }
        // If same type or neither is hybrid, longest wins.
        if (other.raw.length > m.raw.length) {
          isSubsumed = true;
          break;
        }
        // Tie-breaker: other started first
        if (other.raw.length === m.raw.length && other.startIndex < m.startIndex) {
          isSubsumed = true;
          break;
        }
      }
    }
    if (!isSubsumed) {
      validMatches.push(m);
    }
  }

  // Deduplicate by source span AND normalized value
  const uniqueCandidates = new Map<string, CandidateMatch>();
  for (const m of validMatches) {
    const key = \`\${m.startIndex}-\${m.endIndex}-\${m.value}\`;
    if (!uniqueCandidates.has(key)) {
      uniqueCandidates.set(key, m);
    }
  }

  const bDate = birthDateStr ? new Date(birthDateStr) : null;
  const eDate = expiryDateStr ? new Date(expiryDateStr) : null;
  const now = new Date("2026-07-13T12:00:00");

  const finalValues = Array.from(uniqueCandidates.values()).map(m => m.value);
  // Remove duplicate values 
  const distinctValues = Array.from(new Set(finalValues));

  const valid = distinctValues.filter(cand => {
    if (cand === birthDateStr || cand === expiryDateStr) return false;
    
    const parts = cand.split("-").map(p => parseInt(p, 10));
    if (parts.length !== 3) return false;
    if (parts[0] < 1900 || parts[0] > 2100) return false;
    
    const cDate = new Date(parts[0], parts[1] - 1, parts[2]);
    if (isNaN(cDate.getTime())) return false;
    
    if (cDate > now) return false;
    if (bDate && cDate <= bDate) return false;
    if (eDate && cDate >= eDate) return false;

    return true;
  });

  if (valid.length === 1) {
    return valid[0];
  }
  return null;
}`;

content = content.replace(targetFunctionRegex, newFunction);
fs.writeFileSync('src/services/ocr/passportOcrService.ts', content);
console.log("Updated function in passportOcrService.ts");
