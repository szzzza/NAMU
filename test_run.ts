import { parseDateString, parseHybridMatch } from "./src/utils/passportIssueDateExtractor";

function extractStrictChnRecoveryCandidate(text: string, birthDateStr?: string, expiryDateStr?: string): string | null {
  const candidates = new Set<string>();
  const lines = text.split(/\r?\n/);

  const regexC_generalized = /\b([0-9OoilL]{1,2})[\s/|\\.-]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\.?[\s/|\\.-]+([0-9OoilL]{4})\b/gi;
  const regexHybrid = /\b([0-9OoilL]{1,2})[\s/|\\.-]+([0-9OoilL]{1,2}[A-Za-z]?)\s*[월月]?[\s/|\\.-]*(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\.?[\s/|\\.-]+([0-9OoilL]{4})\b/gi;
  const regexA = /([0-9OoilL]{4})[-./년年\s]+([0-9OoilL]{1,2})[-./월月\s]+([0-9OoilL]{1,2})(?:일日)?/gi;
  const regexB = /\b([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{4})\b/gi;

  lines.forEach(line => {
    let match;
    
    let remaining = line;
    regexHybrid.lastIndex = 0;
    while ((match = regexHybrid.exec(remaining)) !== null) {
      const parsed = parseHybridMatch(match[1], match[2], match[3], match[4]);
      if (parsed) {
        candidates.add(parsed.formatted);
        remaining = remaining.substring(0, match.index) + " ".repeat(match[0].length) + remaining.substring(match.index + match[0].length);
      }
    }
    
    regexC_generalized.lastIndex = 0;
    while ((match = regexC_generalized.exec(remaining)) !== null) {
      const parsed = parseDateString(match[0]);
      if (parsed) {
        candidates.add(parsed.formatted);
        remaining = remaining.substring(0, match.index) + " ".repeat(match[0].length) + remaining.substring(match.index + match[0].length);
      }
    }

    regexA.lastIndex = 0;
    while ((match = regexA.exec(remaining)) !== null) {
      const parsed = parseDateString(match[0]);
      if (parsed) {
        candidates.add(parsed.formatted);
        remaining = remaining.substring(0, match.index) + " ".repeat(match[0].length) + remaining.substring(match.index + match[0].length);
      }
    }

    regexB.lastIndex = 0;
    while ((match = regexB.exec(remaining)) !== null) {
      const parsed = parseDateString(match[0]);
      if (parsed) {
        candidates.add(parsed.formatted);
        remaining = remaining.substring(0, match.index) + " ".repeat(match[0].length) + remaining.substring(match.index + match[0].length);
      }
    }
  });

  const bDate = birthDateStr ? new Date(birthDateStr) : null;
  const eDate = expiryDateStr ? new Date(expiryDateStr) : null;
  const now = new Date("2026-07-13T12:00:00");

  const valid = Array.from(candidates).filter(cand => {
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
}

console.log(extractStrictChnRecoveryCandidate("DATE OF ISSUE 18 17/JAN 201", "1985-03-20", "2029-01-17"));
console.log(extractStrictChnRecoveryCandidate("DATE OF ISSUE 10 om 20190", "1985-03-20", "2029-01-17"));
