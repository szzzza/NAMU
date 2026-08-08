const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/');
    const $ = cheerio.load(res.data);
    let count = 0;
    $('a').each((i, el) => {
       const href = $(el).attr('href');
       if (href && href.includes('recruit')) {
         console.log($(el).text().trim(), href);
         count++;
       }
    });
    console.log("Total a with recruit:", count);
  } catch (e) {
    console.error(e);
  }
}
test();
