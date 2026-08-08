import { parseTd3Mrz } from "./src/utils/mrzParser";

const cleanSample = `
P<CHNZHENGJIAN<<YANGBEN<<<<<<<<<<<<<<<<<<<<<
EF12608921CHN8503208F2901178NGKELMPONBPJB978
  `;

console.log(parseTd3Mrz(cleanSample)?.validationErrors);
