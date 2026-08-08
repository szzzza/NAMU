const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/1e8sNH64TtOMGCZ');
    const $ = cheerio.load(res.data);
    
    let address = "";
    $('div, li').each((i, el) => {
       const label = $(el).find('span, strong, p').first().text().trim();
       if (label.includes('지역') || label.includes('근무지') || $(el).text().includes('근무지')) {
         // console.log("Found:", $(el).text().replace(/\s+/g, ' '));
       }
    });

    // just print all label/value pairs if structured that way
    console.log($('.detail-info, .info-list, .recruit-detail').text().replace(/\s+/g, ' '));
    console.log("-------------------");
    // Print lines with 충청북도 청주시 청원구
    $('body').find('*').each((i, el) => {
       if($(el).children().length === 0 && $(el).text().includes('충청북도 청주시')) {
          console.log("Node text:", $(el).text().trim());
          console.log("Parent text:", $(el).parent().text().replace(/\s+/g, ' '));
       }
    });
  } catch (e) {
    console.error(e);
  }
}
test();
