const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/');
    const $ = cheerio.load(res.data);
    
    let html = "";
    $('form').each((i, el) => {
       const action = $(el).attr('action');
       if (!action || !action.includes('login')) {
          html += $(el).html() + "\n";
       }
    });
    console.log(html);
  } catch (e) {
    console.error(e);
  }
}
test();
