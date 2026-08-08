import { extractGlobalEnglishIssueDate } from "./src/utils/passportIssueDateExtractor";

const text = "签发日期 / Date of issue\n18 JAN 2019";
console.log(extractGlobalEnglishIssueDate(text));
