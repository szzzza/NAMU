import { parseTd3Mrz } from "./src/utils/mrzParser";
import { extractPassportIssueDate } from "./src/utils/passportIssueDateExtractor";
import * as fs from "fs";

// Chinese Passport
const chnMrz = "P<CHNWANG<<PING<<<<<<<<<<<<<<<<<<<<<<<<<<<<<\nEA00000008CHN8808088M2901170<<<<<<<<<<<<<<00";
const chnRes = parseTd3Mrz(chnMrz);
console.log("Chinese full name:", chnRes?.fullName);

const chnText = `
Name ZHENGJIAN YANGBEN
签发日期 2019-01-18
Date of issue
`;
const chnDate = extractPassportIssueDate(chnText, "2029-01-17");
console.log("Chinese issue date and confidence:", chnDate.value, chnDate.confidence);

const nepalText = `
Date of Issue 30 JUL 2015
`;
const nepalDate = extractPassportIssueDate(nepalText, "2025-07-29");
console.log("Nepal issue date and confidence:", nepalDate.value, nepalDate.confidence);

const mrzFile = fs.readFileSync("src/utils/mrzParser.ts", "utf-8");
if (mrzFile.includes("/<{2,}[<CILK10O|]*$/")) {
    console.log("MRZ trailing cleanup: still present");
} else if (mrzFile.includes("/([<KLI10|]{3,}|<+[<KLI10|]*)$/")) {
    console.log("MRZ trailing cleanup: reverted");
} else {
    console.log("MRZ trailing cleanup: unknown");
}
