const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const detailRes = await axios.get("https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K180212607100054&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet", { headers: { 'User-Agent': 'Mozilla/5.0' }});
    const $d = cheerio.load(detailRes.data);
    
    console.log("All strong tags:");
    $d("strong").each((i, el) => {
       console.log($d(el).text().trim());
    });
  } catch (e) {
    console.error(e);
  }
}
test();
