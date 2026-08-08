const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const detailRes = await axios.get("https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K180212607100054&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet", { headers: { 'User-Agent': 'Mozilla/5.0' }});
    const $d = cheerio.load(detailRes.data);
    
    $d("strong:contains('접수 방법')").each((i, el) => {
       console.log("Parent:", $d(el).parent().html());
       console.log("Parent's next:", $d(el).parent().next().html());
    });
    
    $d("div:contains('접수 방법')").each((i, el) => {
       if ($d(el).children().length === 0) {
         console.log("DIV:", $d(el).html());
       }
    });
    
    $d(".info_list li").each((i, el) => {
       console.log("LI:", $d(el).text().replace(/\s+/g, ' ').trim());
    });
  } catch (e) {
    console.error(e);
  }
}
test();
