const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const detailRes = await axios.get("https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K180212607100054&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet", { headers: { 'User-Agent': 'Mozilla/5.0' }});
    const $d = cheerio.load(detailRes.data);
    
    // Find th and td
    $d("table tbody tr").each((i, el) => {
       const text = $d(el).text().replace(/\s+/g, ' ').trim();
       if (text.includes("직무내용") || text.includes("고용형태") || text.includes("임금") || text.includes("복리후생") || text.includes("우대")) {
          console.log("TR:", text.substring(0, 200));
       }
    });
  } catch (e) {
    console.error(e);
  }
}
test();
