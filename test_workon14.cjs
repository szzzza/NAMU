const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/1e8sNH64TtOMGCZ');
    const $ = cheerio.load(res.data);
    const text = $('body').text().replace(/\s+/g, ' ');
    
    // address extraction logic
    let address = '';
    const addrMatch = text.match(/(?:지역|주소|근무지|근무지주소|사업장주소)[^\w가-힣]{0,10}([가-힣]+(?:도|시)\s+[가-힣]+(?:시|군|구)?(?:\s+[가-힣\d]+(?:읍|면|동|리|로|길))?[^\s]*)/);
    if (addrMatch) {
        address = addrMatch[1];
    }
    console.log("Address:", address);
    
    // Contact extraction
    let contact = '';
    const cMatch = text.match(/(?:전화번호|연락처|채용담당자|전화|문의|H\.P|휴대번호|담당자)[^\d]{0,10}((?:0(?:2|3[1-3]|4[1-4]|5[1-5]|6[1-4]|10))-?\d{3,4}-?\d{4})/);
    if (cMatch) contact = cMatch[1];
    console.log("Contact:", contact);

  } catch (e) {
    console.error(e);
  }
}
test();
