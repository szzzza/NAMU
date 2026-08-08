const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/');
    const $ = cheerio.load(res.data);
    console.log($('body').html().substring(10000, 12000));
  } catch (e) {
    console.error(e);
  }
}
test();
