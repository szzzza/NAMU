const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const res = await axios.get('https://workon.net/ko/recruit/?page=1');
    const $ = cheerio.load(res.data);
    const jobs = [];
    $('.job-list-item').each((i, el) => {
       const link = $(el).find('a.job-list-link').attr('href');
       const fullLink = link ? (link.startsWith('http') ? link : `https://workon.net${link}`) : '';
       
       const company = $(el).find('.company-name-ko').text().trim();
       const title = $(el).find('.company-sub-info').text().trim();
       
       let imageUrl = $(el).find('.logo-image').attr('src');
       if (imageUrl && !imageUrl.startsWith('http')) imageUrl = `https://workon.net${imageUrl}`;
       
       const tags = [];
       $(el).find('.job-tag').each((_, t) => {
         tags.push($(t).text().trim());
       });
       if (company && title) {
          jobs.push({ link: fullLink, company, title, imageUrl: imageUrl || '', tags, source: 'workon' });
       }
    });
    console.log(jobs.slice(0, 1));
  } catch (e) {
    console.error(e);
  }
}
test();
