import { parseTd3Mrz } from "./src/utils/mrzParser";

function calculateCheckDigit(str: string): number {
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str[i];
    let val = 0;
    if (char >= "0" && char <= "9") {
      val = parseInt(char, 10);
    } else if (char >= "A" && char <= "Z") {
      val = char.charCodeAt(0) - 65 + 10;
    } else if (char === "<") {
      val = 0;
    }
    sum += val * weights[i % 3];
  }
  return sum % 10;
}

const mrzLine2 = "EF12608921CHN8503208F2901178NGKELMPONBPJB978";
let passportNoRaw = mrzLine2.slice(0, 9);
let passportNoCheck = mrzLine2[9];
let birthDateRaw = mrzLine2.slice(13, 19);
let birthDateCheck = mrzLine2[19];
let expiryDateRaw = mrzLine2.slice(21, 27);
let expiryDateCheck = mrzLine2[27];
let personalNoRaw = mrzLine2.slice(28, 42);
let personalNoCheck = mrzLine2[42];
const compositeCheck = mrzLine2[43];

const compositePart = passportNoRaw + passportNoCheck + birthDateRaw + birthDateCheck + expiryDateRaw + expiryDateCheck + personalNoRaw + personalNoCheck;
console.log(compositePart);
console.log(calculateCheckDigit(compositePart));
console.log(compositeCheck);

