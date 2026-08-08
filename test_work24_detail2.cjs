const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const detailRes = await axios.get("https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K180212607100054&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet", { headers: { 'User-Agent': 'Mozilla/5.0' }});
    const $d = cheerio.load(detailRes.data);
    
    // Attempt to extract the requested fields
    console.log("모집요강", $d("h4:contains('모집요강')").parent().text().replace(/\s+/g, ' ').substring(0, 500));
    console.log("근무조건", $d("h4:contains('근무조건')").parent().text().replace(/\s+/g, ' ').substring(0, 500));
    console.log("우대사항", $d("h4:contains('우대사항')").parent().text().replace(/\s+/g, ' ').substring(0, 500));
    console.log("기타사항", $d("h4:contains('기타사항')").parent().text().replace(/\s+/g, ' ').substring(0, 500));
    console.log("전형방법", $d("h4:contains('전형방법')").parent().text().replace(/\s+/g, ' ').substring(0, 500));
  } catch (e) {
    console.error(e);
  }
}
test();
