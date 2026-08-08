const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/1e8sNH64TtOMGCZ');
    const $ = cheerio.load(res.data);
    
    console.log($('.company-info').text().replace(/\s+/g, ' '));
    console.log($('.recruitment-info').text().replace(/\s+/g, ' '));
    // Let's just output the main container
    console.log($('main').text().replace(/\s+/g, ' ').substring(0, 500));
  } catch (e) {
    console.error(e);
  }
}
test();
