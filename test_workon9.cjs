const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/1e8sNH64TtOMGCZ');
    const $ = cheerio.load(res.data);
    
    // address and contact?
    // console.log($('body').text().replace(/\s+/g, ' ').substring(0, 500));
    const text = $('body').text().replace(/\s+/g, ' ');
    const addrMatch = text.match(/(?:주소|근무지|근무지주소|사업장주소)[^\w가-힣]{0,10}([가-힣]+(?:도|시|군|구)[^<]{5,30}(?:동|로|길|리)\b[^<]{0,20})/);
    const phoneMatches = text.match(/(0(?:2|3[1-3]|4[1-4]|5[1-5]|6[1-4]|10|11|16|17|18|19|50\d))-\d{3,4}-\d{4}/g);

    console.log({ addrMatch: addrMatch ? addrMatch[1] : null, phoneMatches });

    // Look for specific elements
    const workonAddress = $('.job-detail-info-value').filter((i, el) => $(el).prev('.job-detail-info-label').text().includes('근무지')).text().trim() ||
                        $('td:contains("근무지")').next().text().trim() ||
                        $('dt:contains("근무지")').next().text().trim();
    console.log("Workon Address:", workonAddress);
  } catch (e) {
    console.error(e);
  }
}
test();
