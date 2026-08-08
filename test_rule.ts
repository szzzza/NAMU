function repairNameField(rawNameBlock: string) {
  let confidence: "high" | "medium" | "low" = "high";
  let str = rawNameBlock.replace(/[^A-Z0-9<]/g, "");

  // 1. Identify trailing filler
  // Anything at the end that is >= 3 chars of separator-like, OR contains <
  const trailingRegex = /([<KLI10|]{3,}|<+[<KLI10|]*)$/;
  const match = str.match(trailingRegex);
  if (match) {
    if (/[^<]/.test(match[0])) confidence = "medium";
    str = str.slice(0, str.length - match[0].length);
  }

  // 2. Find the primary surname/given name separator
  // We want to find something that represents `<<`.
  // If it already has `<<`, great.
  // If not, look for sequences of 2+ separator-like chars that CONTAIN `<`. e.g., `<K<K`, `<K`, `K<`
  // If we find one, we replace it with `<<`.
  
  if (!str.includes("<<")) {
    const sepCandidate = /([KLI10|]*<[KLI10|]*){2,}/; // contains at least two separator-like with at least one < ?
    // Actually, any sequence of 2+ separator-like that contains at least one <
    const candidateRegex = /[KLI10|]*<[KLI10|]*|<[KLI10|]+|[KLI10|]+</g;
    
    // Find all matches of 2+ chars containing <
    const matches = [];
    let m;
    const regex2 = /([<KLI10|]{2,})/g;
    while ((m = regex2.exec(str)) !== null) {
      if (m[0].includes("<")) {
        matches.push(m);
      }
    }
    
    if (matches.length > 0) {
      // Pick the first one as the main separator
      const best = matches[0];
      str = str.slice(0, best.index) + "<<" + str.slice(best.index + best[0].length);
      confidence = "medium";
    } else {
      // If no 2+ sequence with <, what if there's a sequence without < ? e.g. KK
      const noBrackets = str.match(/([KLI10|]{2,})/g);
      // Wait, LL in MILLER matches. KK in ZHENGJIANKKYANGBEN matches.
      // We only do this if there's NO < in the entire string!
      if (!str.includes("<") && noBrackets && noBrackets.length > 0) {
        const best = noBrackets[0]; // first one
        str = str.replace(best, "<<");
        confidence = "medium";
      }
    }
  }
  
  // 3. Now we should have `<<` or at least `<`.
  let surname = "";
  let givenNames = "";
  if (str.includes("<<")) {
    const parts = str.split("<<");
    surname = parts[0];
    givenNames = parts.slice(1).join("<"); // in case of multiple <<
  } else if (str.includes("<")) {
    const parts = str.split("<");
    surname = parts[0];
    givenNames = parts.slice(1).join("<");
  } else {
    surname = str;
  }
  
  // 4. Clean up isolated separator artifacts inside surname and given names
  // Any remaining sequence of 1+ separator-like containing < becomes a space.
  const cleanToken = (token: string) => {
    // replace any <, or <K, K< etc with space
    // Since we already extracted <<, any < here is a space.
    // If it's <K or K<, it's also a space.
    return token.replace(/[KLI10|]*<[KLI10|]*/g, " ")
      .trim()
      .replace(/\s+/g, " ");
  };

  surname = cleanToken(surname);
  givenNames = cleanToken(givenNames);

  if (!surname) confidence = "low";

  return {
    surname,
    givenNames,
    fullName: `${surname} ${givenNames}`.trim(),
    confidence
  };
}

console.log(repairNameField("ZHENGJIAN<K<KYANGBEN<<<<"));
console.log(repairNameField("SMITH<<JOHN<K<MIDDLE<<<<"));
console.log(repairNameField("BAEK<<GILDONG<<<<"));
console.log(repairNameField("ZHENGJIANKKYANGBENKKKKKK"));
console.log(repairNameField("MILLER<JOHN<<<<"));
console.log(repairNameField("MILLER<<JOHN<<<<"));
