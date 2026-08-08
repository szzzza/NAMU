const axios = require('axios');
async function test() {
  const start1 = Date.now();
  await axios.get('https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K180212607100054&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet', { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }, timeout: 15000 }).catch(e => console.log('Long UA error:', e.message));
  console.log('Long UA took:', Date.now() - start1);

  const start2 = Date.now();
  await axios.get('https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=K180212607100054&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet', { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 15000 }).catch(e => console.log('Short UA error:', e.message));
  console.log('Short UA took:', Date.now() - start2);
}
test();
