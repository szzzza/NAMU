const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const detailRes = await axios.get("https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K180212607100054&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet", { headers: { 'User-Agent': 'Mozilla/5.0' }});
    const $d = cheerio.load(detailRes.data);
    
    // For 직무내용
    const jobDesc = $d("strong:contains('직무내용')").closest('div').text().replace(/직무내용/, '').replace(/\s+/g, ' ').trim();
    console.log("직무내용:", jobDesc);
    
    // Table based
    const extractThTd = (thText) => {
       return $d(`th:contains('${thText}')`).next('td').text().replace(/\s+/g, ' ').trim();
    };
    
    console.log("학력:", extractThTd("학력"));
    console.log("경력:", extractThTd("경력"));
    console.log("임금조건:", extractThTd("임금 조건") || extractThTd("임금조건"));
    console.log("고용형태:", extractThTd("고용 형태") || extractThTd("고용형태"));
    console.log("복리후생:", extractThTd("기타 복리후생") || $d("h4:contains('복리후생')").parent().text().replace(/\s+/g, ' ').trim());
    console.log("근무형태:", extractThTd("근무 형태") || extractThTd("근무형태"));
    console.log("상세 근무시간:", extractThTd("상세 근무시간") || extractThTd("근무시간"));
    console.log("우대조건:", extractThTd("우대조건"));
    console.log("기타 우대사항:", extractThTd("기타 우대사항"));
    console.log("접수 방법:", extractThTd("접수 방법"));
    console.log("제출 서류:", extractThTd("제출 서류"));

  } catch (e) {
    console.error(e);
  }
}
test();
