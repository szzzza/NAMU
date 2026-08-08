const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const detailRes = await axios.get("https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K180212607100054&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet", { headers: { 'User-Agent': 'Mozilla/5.0' }});
    const $d = cheerio.load(detailRes.data);
    
    // search for exact element text "직무내용"
    $d("*").each((i, el) => {
       if ($d(el).children().length === 0 && $d(el).text().trim() === "직무내용") {
          console.log("Found 직무내용:", el.tagName);
          console.log("Parent block text:", $d(el).parent().parent().text().replace(/\s+/g, ' ').trim().substring(0, 500));
       }
    });
  } catch (e) {
    console.error(e);
  }
}
test();
