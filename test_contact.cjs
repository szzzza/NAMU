const axios = require('axios');
async function test() {
  try {
     const url = 'https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K180212607100054&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet';
     const res = await axios.get('http://127.0.0.1:3000/api/job-contact?url=' + encodeURIComponent(url));
     console.log(res.data);
  } catch (e) { console.error(e); }
}
test();
