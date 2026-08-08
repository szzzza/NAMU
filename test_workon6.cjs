const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/');
    const $ = cheerio.load(res.data);
    
    console.log($('.job-list-item').first().html());
  } catch (e) {
    console.error(e);
  }
}
test();
