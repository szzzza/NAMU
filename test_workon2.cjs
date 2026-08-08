const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/');
    const $ = cheerio.load(res.data);
    
    // figure out the job cards
    $('.grid.grid-cols-1.gap-6 > div, .card, .flex-col').each((i, el) => {
       const text = $(el).text().trim();
       if (text.includes('채용공고 확인')) {
         console.log('--- item ---');
         console.log($(el).html().substring(0, 500));
       }
    });
  } catch (e) {
    console.error(e);
  }
}
test();
