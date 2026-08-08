const axios = require('axios');
const cheerio = require('cheerio');
async function test() {
  try {
     const url = 'https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K180212607100054&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet';
     const response = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }, timeout: 8000 });
     const $ = cheerio.load(response.data);
     
     let contact = '';
     let address = '';

     const text = $('body').text().replace(/\s+/g, ' ');

     // Extract address
     const addrMatch = text.match(/(?:주소|근무지|근무지주소|사업장주소)[^\w가-힣]{0,10}([가-힣]+(?:도|시|군|구)[^<]{5,30}(?:동|로|길|리)\b[^<]{0,20})/);
     if (addrMatch) address = addrMatch[1].trim();

     const result = { contact: contact || '상세 링크 참조', address: address || '상세 링크 참조' };
     
     if (url.includes('work24.go.kr')) {
        const extractThTd = (thText) => {
           let res = "";
           $('th').each((i, el) => {
             if ($(el).text().replace(/\s+/g, '').includes(thText.replace(/\s+/g, ''))) {
                res = $(el).next('td').text().replace(/\s+/g, ' ').trim();
             }
           });
           return res;
        };
        
        const jobDesc = $("strong:contains('직무내용')").closest('div').text().replace(/직무내용/, '').replace(/\s+/g, ' ').trim();
        const hw = extractThTd("학력");
        const kw = extractThTd("경력");
        
        result.details = { jobDesc, hw, kw };
     }
     console.log(result);
  } catch (e) { console.error(e.message); }
}
test();
