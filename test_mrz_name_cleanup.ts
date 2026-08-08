import { parseTd3Mrz } from "./src/utils/mrzParser";

console.log("=== NEPAL EXPECTED RESULT ===");
const nepalMrz = "P<NPLSHAHI<<MANOJ<<<<<<<<<<CC<<<LLCLLLLLLLLC\n09037149<5NPL7806201<25072934546130<<<<<<<50";
console.log(parseTd3Mrz(nepalMrz)?.fullName);

console.log("\n=== STANDARD CLEAN MRZ ===");
const cleanMrz = "P<NPLSHAHI<<MANOJ<<<<<<<<<<<<<<<<<<<<<<<<<<<\n09037149<5NPL7806201<25072934546130<<<<<<<50";
console.log(parseTd3Mrz(cleanMrz)?.fullName);

console.log("\n=== LEGITIMATE NAMES ===");
const clarkMrz = "P<USACLARK<<COLLINS<LUCIA<<<<<<<<<<<<<<<<<<<\n09037149<5USA7806201<25072934546130<<<<<<<50";
console.log(parseTd3Mrz(clarkMrz)?.fullName);

const chnMrz = "P<CHNWANG<<PING<<<<<<<<<<<<<<<<<<<<<<<<<<<<<\nEA00000008CHN8808088M2901170<<<<<<<<<<<<<<00";
console.log(parseTd3Mrz(chnMrz)?.fullName);
