const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/1e8sNH64TtOMGCZ');
    const $ = cheerio.load(res.data);
    
    $('script, style').remove();
    console.log($('body').text().replace(/\s+/g, ' ').substring(0, 500));
  } catch (e) {
    console.error(e);
  }
}
test();
