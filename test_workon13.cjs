const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/1e8sNH64TtOMGCZ');
    const $ = cheerio.load(res.data);
    const text = $('body').text().replace(/\s+/g, ' ');
    
    // new regex
    const addrMatch = text.match(/(?:지역|주소|근무지|근무지주소|사업장주소)[^\w가-힣]{0,10}([가-힣]+(?:도|시|군|구)[^\w가-힣]{1,3}[가-힣]+(?:시|군|구)?(?:[^\w가-힣]{1,3}[가-힣]+(?:동|로|길|리))?[^<]{0,20})/);
    console.log(addrMatch ? addrMatch[1] : null);

  } catch (e) {
    console.error(e);
  }
}
test();
