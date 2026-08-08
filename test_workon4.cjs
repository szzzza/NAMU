const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/');
    const $ = cheerio.load(res.data);
    let count = 0;
    $('a[href^="/ko/recruit/"]').each((i, el) => {
       const text = $(el).text().trim();
       if (text.includes('채용공고 확인')) {
           console.log("Found button. Parent HTML:", $(el).parent().parent().html().substring(0, 500));
           count++;
       }
    });
  } catch (e) {
    console.error(e);
  }
}
test();
