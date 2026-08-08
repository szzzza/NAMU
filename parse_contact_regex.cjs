const cheerio = require('cheerio');
const fs = require('fs');
const $ = cheerio.load(fs.readFileSync('detail.html'));
const text = $('body').text().replace(/\s+/g, ' ');

let contact = '';
let address = '';

const phoneMatches = text.match(/(0(?:2|3[1-3]|4[1-4]|5[1-5]|6[1-4]|10|11|16|17|18|19))-(\d{3,4})-(\d{4})/g);
if (phoneMatches) {
   contact = [...new Set(phoneMatches)].join(', ');
} else {
   const cMatch = text.match(/(?:전화번호|연락처|채용담당자|전화|문의|H\.P)[^\d]{0,10}((?:0(?:2|3[1-3]|4[1-4]|5[1-5]|6[1-4]|10))-?\d{3,4}-?\d{4})/);
   if (cMatch) contact = cMatch[1];
}

const addrMatch = text.match(/(?:주소|근무지|근무지주소|사업장주소)[^\w가-힣]{0,10}([가-힣]+(?:도|시|군|구)[^<]{5,30}(?:동|로|길|리)\b[^<]{0,20})/);
if (addrMatch) address = addrMatch[1].trim();

console.log({ contact, address });
