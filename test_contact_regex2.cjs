const text = "전화번호 051-727-5556 | 팩스 0504-280-1381 | 휴대번호 010-1234-5678";
let cleanedText = text.replace(/팩스\s*:?\s*[\d-]+/g, '').replace(/fax\s*:?\s*[\d-]+/gi, '');
const phoneMatches = cleanedText.match(/(0(?:2|3[1-3]|4[1-4]|5[1-5]|6[1-4]|10|11|16|17|18|19|50\d))-\d{3,4}-\d{4}/g);
console.log(phoneMatches);
