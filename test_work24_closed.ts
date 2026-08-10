import axios from 'axios';
async function test() {
  const url = "https://www.work24.go.kr/wk/a/b/1200/retriveDtlEmpSrch.do?wantedAuthNo=A11111111111";
  try {
    const res = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    console.log("Status:", res.status);
    console.log("Length:", res.data.length);
    if (res.data.includes("마감") || res.data.includes("종료") || res.data.includes("존재하지")) {
      console.log("Looks closed.");
    }
    // console.log("HTML:", res.data.substring(0, 500));
  } catch (e) {
    console.error("Error:", e.message);
  }
}
test();
