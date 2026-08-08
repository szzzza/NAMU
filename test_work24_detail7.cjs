const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const detailRes = await axios.get("https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K180212607100054&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet", { headers: { 'User-Agent': 'Mozilla/5.0' }});
    const $d = cheerio.load(detailRes.data);
    
    const sections = ["지원자격", "고용형태", "복리후생", "직무내용", "상세 근무시간", "우대사항", "전형방법"];
    
    sections.forEach(section => {
       let val = "";
       $d("strong").each((i, el) => {
          if ($d(el).text().trim() === section) {
             // Find next sibling or parent's sibling
             const parentText = $d(el).parent().text().replace($d(el).text(), '').trim();
             if (parentText) val = parentText;
             else {
               let curr = $d(el).parent().next();
               while (curr.length > 0) {
                 val += curr.text().replace(/\s+/g, ' ').trim() + " ";
                 curr = curr.next();
               }
             }
             
             // If still empty, maybe it's in a table or dl?
             if (!val.trim()) {
                val = $d(el).closest('th, dt').next('td, dd').text().replace(/\s+/g, ' ').trim();
             }
             
             // Or maybe parent's parent?
             if (!val.trim()) {
                val = $d(el).parent().parent().text().replace($d(el).text(), '').replace(/\s+/g, ' ').trim();
             }
          }
       });
       console.log(`[${section}]`, val.trim().substring(0, 100));
    });
  } catch (e) {
    console.error(e);
  }
}
test();
