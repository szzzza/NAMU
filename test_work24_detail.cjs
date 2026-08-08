const axios = require('axios');
const cheerio = require('cheerio');

async function test() {
  try {
    const listUrl = "https://www.work24.go.kr/wk/a/b/1200/retriveDtlEmpSrchList.do?resultCnt=10&currentPageNo=1&keyword=%EC%99%B8%EA%B5%AD%EC%9D%B8&srcKeyword=%EC%99%B8%EA%B5%AD%EC%9D%B8&pageIndex=1";
    const res = await axios.get(listUrl, { headers: { 'User-Agent': 'Mozilla/5.0' }});
    const $ = cheerio.load(res.data);
    let href = '';
    $('tbody tr').each((i, el) => {
       const td = $(el).find('td.al_left');
       if (td.length > 0) {
         const a = td.find('a[data-emp-detail]');
         if (a.attr('href')) href = a.attr('href');
       }
    });
    if (!href) { console.log('no href'); return; }
    const url = href.startsWith('http') ? href : "https://www.work24.go.kr" + href;
    console.log("Fetching detail from:", url);
    const detailRes = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' }});
    const $d = cheerio.load(detailRes.data);
    
    // Attempt to extract the requested fields
    console.log("직무내용:", $d("th:contains('직무내용')").next('td').text().trim() || $d(".job_desc").text().trim());
    console.log("임금조건:", $d("th:contains('임금조건')").next('td').text().trim());
    console.log("고용형태:", $d("th:contains('고용형태')").next('td').text().trim() || $d("th:contains('고용 형태')").next('td').text().trim());
    // ... we need to see the actual HTML structure
    console.log("HTML length:", detailRes.data.length);
  } catch (e) {
    console.error(e);
  }
}
test();
