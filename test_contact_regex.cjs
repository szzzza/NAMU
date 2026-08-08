const text = "전화번호 051-727-5556 | 팩스 0504-280-1381 | 휴대번호 로그인 | 이메일 로그인";
const faxRegex = /팩스\s*([\d-]+)/g;
const phoneRegex = /(?:전화번호|연락처|휴대번호|채용담당자|문의)\s*([\d-]+)/g;

let matches;
let numbers = [];
while ((matches = phoneRegex.exec(text)) !== null) {
  if (matches[1].match(/^\d{2,3}-\d{3,4}-\d{4}$/)) {
     numbers.push(matches[1]);
  }
}
console.log("Extracted:", numbers);
