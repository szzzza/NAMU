const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/?page=2');
    const $ = cheerio.load(res.data);
    
    console.log($('.pagination').html() || "No pagination found");
  } catch (e) {
    console.error(e);
  }
}
test();
