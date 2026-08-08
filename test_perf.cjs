const axios = require('axios');
async function test() {
   const start = Date.now();
   await axios.get('https://www.jobploy.kr/ko/recruit/list/visa?page=1');
   console.log('jobploy:', Date.now() - start);
   
   const start2 = Date.now();
   await axios.get('https://www.work24.go.kr/wk/a/b/1200/retriveDtlEmpSrchList.do?resultCnt=10&currentPageNo=1&keyword=%EC%99%B8%EA%B5%AD%EC%9D%B8&srcKeyword=%EC%99%B8%EA%B5%AD%EC%9D%B8&pageIndex=1');
   console.log('work24:', Date.now() - start2);

   const start3 = Date.now();
   await axios.get('https://workon.net/ko/recruit/?page=1');
   console.log('workon:', Date.now() - start3);
   
   const start4 = Date.now();
   await axios.get('https://komate.saramin.co.kr/recruits/list');
   console.log('komate:', Date.now() - start4);
}
test();
