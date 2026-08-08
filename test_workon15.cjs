const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/1e8sNH64TtOMGCZ');
    const $ = cheerio.load(res.data);
    const text = $('body').text().replace(/\s+/g, ' ');
    
    // address extraction logic
    let address = '';
    const addrMatch = text.match(/(?:지역|주소|근무지|근무지주소|사업장주소)[^\w가-힣]{0,10}([가-힣]+(?:도|시)\s+[가-힣]+(?:시|군|구)?(?:\s+[가-힣]+(?:구))?(?:\s+[가-힣\d]+(?:읍|면|동|리|로|길))?[^\s]*)/);
    if (addrMatch) {
        address = addrMatch[1];
    }
    console.log("Address:", address);
    
  } catch (e) {
    console.error(e);
  }
}
test();
