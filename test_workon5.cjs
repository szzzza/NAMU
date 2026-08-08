const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/');
    const $ = cheerio.load(res.data);
    
    $('.job-list-item').each((i, el) => {
       const link = $(el).find('a.job-list-link').attr('href');
       const fullLink = link ? (link.startsWith('http') ? link : `https://workon.net${link}`) : '';
       
       const company = $(el).find('.job-list-company-name').text().trim() || $(el).find('h3, .company').text().trim();
       const title = $(el).find('.job-list-company-description').text().trim() || $(el).find('.title').text().trim();
       
       let imageUrl = $(el).find('.logo-image').attr('src');
       if (imageUrl && !imageUrl.startsWith('http')) imageUrl = `https://workon.net${imageUrl}`;
       
       const tags = [];
       $(el).find('.job-list-qualification').each((_, t) => {
         tags.push($(t).text().trim());
       });
       $(el).find('.job-list-detail-item').each((_, t) => {
         tags.push($(t).text().trim());
       });
       
       console.log({ fullLink, company, title, imageUrl, tags });
    });
  } catch (e) {
    console.error(e);
  }
}
test();
