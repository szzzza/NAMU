const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const detailRes = await axios.get("https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K180212607100054&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet", { headers: { 'User-Agent': 'Mozilla/5.0' }});
    const $d = cheerio.load(detailRes.data);
    
    $d('th').each((i, el) => {
       console.log("TH:", $d(el).text().replace(/\s+/g, ' ').trim(), "-> TD:", $d(el).next('td').text().replace(/\s+/g, ' ').trim().substring(0, 50));
    });
    
    console.log("DT/DD");
    $d('dt').each((i, el) => {
       console.log("DT:", $d(el).text().replace(/\s+/g, ' ').trim(), "-> DD:", $d(el).next('dd').text().replace(/\s+/g, ' ').trim().substring(0, 50));
    });
  } catch (e) {
    console.error(e);
  }
}
test();
