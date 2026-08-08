const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const detailRes = await axios.get("https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K180212607100054&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet", { headers: { 'User-Agent': 'Mozilla/5.0' }});
    const $d = cheerio.load(detailRes.data);
    
    const extractThTdMatch = (thText) => {
       let res = "";
       $d('th').each((i, el) => {
         if ($d(el).text().replace(/\s+/g, '').includes(thText.replace(/\s+/g, ''))) {
            res = $d(el).next('td').text().replace(/\s+/g, ' ').trim();
         }
       });
       return res;
    };
    
    console.log("상세근무시간:", extractThTdMatch("상세근무시간"));
    console.log("접수방법:", extractThTdMatch("접수방법"));
    console.log("제출서류:", extractThTdMatch("제출서류"));
  } catch (e) {
    console.error(e);
  }
}
test();
