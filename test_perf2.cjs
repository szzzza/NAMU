const axios = require('axios');
async function test() {
   const start = Date.now();
   
   const p1 = axios.get('https://www.jobploy.kr/ko/recruit/list/visa?page=1', { headers: { "User-Agent": "Mozilla/5.0" } }).then(() => console.log('jobploy:', Date.now() - start));
   const p2 = axios.get('https://www.work24.go.kr/wk/a/b/1200/retriveDtlEmpSrchList.do?resultCnt=10&currentPageNo=1&keyword=%EC%99%B8%EA%B5%AD%EC%9D%B8&srcKeyword=%EC%99%B8%EA%B5%AD%EC%9D%B8&pageIndex=1', { headers: { "User-Agent": "Mozilla/5.0" } }).then(() => console.log('work24:', Date.now() - start));
   const p3 = axios.get('https://workon.net/ko/recruit/?page=1', { headers: { "User-Agent": "Mozilla/5.0" } }).then(() => console.log('workon:', Date.now() - start));
   const p4 = axios.get('https://komate.saramin.co.kr/recruits/list', { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" } }).then(() => console.log('komate:', Date.now() - start));

   await Promise.allSettled([p1, p2, p3, p4]);
   console.log('Total:', Date.now() - start);
}
test();
