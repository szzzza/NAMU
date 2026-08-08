const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const detailRes = await axios.get("https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K180212607100054&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet", { headers: { 'User-Agent': 'Mozilla/5.0' }});
    const $d = cheerio.load(detailRes.data);
    
    // search for the block containing 직무내용
    $d("div").each((i, el) => {
       const text = $d(el).text().replace(/\s+/g, ' ').trim();
       if (text.includes("직무내용") && text.length < 500) {
          console.log("DIV:", text);
       }
    });
  } catch (e) {
    console.error(e);
  }
}
test();
