const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/?search_word=생산');
    const $ = cheerio.load(res.data);
    
    console.log($('.job-list-item').first().html().substring(0, 300));
    console.log("Found:", $('.job-list-item').length);
  } catch (e) {
    console.error(e);
  }
}
test();
