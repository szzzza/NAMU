const cheerio = require('cheerio');
const fs = require('fs');
const $ = cheerio.load(fs.readFileSync('detail.html'));
$('div').each((i, el) => {
  const text = $(el).text().replace(/\s+/g, ' ');
  if (text.includes('담당자') || text.includes('전화번호') || text.includes('연락처')) {
    // console.log($(el).attr('class'), text.substring(0, 100));
  }
});
console.log("Full text around 전화번호:");
console.log($('body').text().replace(/\s+/g, ' ').match(/.{0,50}전화번호.{0,50}/g));
console.log($('body').text().replace(/\s+/g, ' ').match(/.{0,50}채용 담당자.{0,50}/g));
