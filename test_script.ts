import { isValidRealDate } from "./src/utils/passportIssueDateExtractor";

function correct(s: string) {
  return s.replace(/[Oo]/g, "0").replace(/[IiLl]/g, "1");
}
function parse(m1: string, m2: string, m3: string, format: number) {
  if (format === 1) {
    const d = parseInt(correct(m1), 10);
    const m = {jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,sept:9,oct:10,nov:11,dec:12}[m2.toLowerCase()]!;
    const y = parseInt(correct(m3), 10);
    return {y,m,d};
  } else if (format === 2) {
    const d = parseInt(correct(m1), 10);
    const m = parseInt(correct(m2), 10);
    const y = parseInt(correct(m3), 10);
    return {y,m,d};
  } else {
    const y = parseInt(correct(m1), 10);
    const m = parseInt(correct(m2), 10);
    const d = parseInt(correct(m3), 10);
    return {y,m,d};
  }
}

const lines = ["Date of Issue 30 JUL 2015", "Issue Date 30/07/2015", "Date Issued 2015-07-30"];

const r1 = /(?:^|[^\dOoIilL])([0-9OoIilL]{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\s+([0-9OoIilL]{4})(?=[^\dOoIilL]|$)/gi;
const r2 = /(?:^|[^\dOoIilL])([0-9OoIilL]{1,2})\/([0-9OoIilL]{1,2})\/([0-9OoIilL]{4})(?=[^\dOoIilL]|$)/gi;
const r3 = /(?:^|[^\dOoIilL])([0-9OoIilL]{4})-([0-9OoIilL]{1,2})-([0-9OoIilL]{1,2})(?=[^\dOoIilL]|$)/gi;

for (const line of lines) {
  for (const match of Array.from(line.matchAll(r1))) {
    console.log("R1", match[1], match[2], match[3]);
  }
  for (const match of Array.from(line.matchAll(r2))) {
    console.log("R2", match[1], match[2], match[3]);
  }
  for (const match of Array.from(line.matchAll(r3))) {
    console.log("R3", match[1], match[2], match[3]);
  }
}
