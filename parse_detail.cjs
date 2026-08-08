const cheerio = require('cheerio');
const fs = require('fs');
const $ = cheerio.load(fs.readFileSync('detail.html'));
console.log($('body').text().replace(/\s+/g, ' ').substring(0, 500));
console.log($('body').html().substring(0, 100));
