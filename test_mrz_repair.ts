export function repairName(rawName: string) {
  let confidence: "high" | "medium" | "low" = "high";
  
  // Clean rawName just in case (though it should already be A-Z0-9<)
  let nameStr = rawName.replace(/[^A-Z0-9<]/g, "");
  
  // 1. Replace obvious numeric/symbol confusions with '<'
  const preClean = nameStr.replace(/[01|]/g, "<");
  if (preClean !== nameStr) {
    confidence = "medium";
  }
  nameStr = preClean;

  // 2. Identify trailing filler.
  // Trailing filler is a sequence of separator-like characters at the end.
  // separator-like: <, K, L, I
  const trailingRegex = /([<KLI]+)$/;
  const match = nameStr.match(trailingRegex);
  let trailingFiller = "";
  let coreName = nameStr;
  
  if (match) {
    // Only strip if it contains '<' OR is >= 3 chars long, to avoid stripping genuine trailing 'K' or 'LI'
    if (match[0].includes("<") || match[0].length >= 3) {
      trailingFiller = match[0];
      coreName = nameStr.slice(0, nameStr.length - trailingFiller.length);
      // If trailing filler has non-'<', it's a repair
      if (/[^<]/.test(trailingFiller)) {
        confidence = "medium";
      }
    }
  }

  // 3. Find the << separator
  // We look for sequences of 2 or more separator-like characters: [<KLI]{2,}
  // If there are multiple, we pick the best one.
  const sepRegex = /([<KLI]{2,})/g;
  let bestSep = "";
  let bestIndex = -1;
  let bestScore = -1;

  let m;
  while ((m = sepRegex.exec(coreName)) !== null) {
    const candidate = m[0];
    const index = m.index;
    
    // Score candidate:
    // +10 if it contains '<'
    // +length
    // -5 if it's purely letters and could be part of a name (like 'LL')
    let score = candidate.length;
    if (candidate.includes("<")) score += 10;
    else score -= 5;
    
    if (score > bestScore) {
      bestScore = score;
      bestSep = candidate;
      bestIndex = index;
    }
  }

  let surname = coreName;
  let givenNames = "";

  if (bestIndex !== -1 && bestScore > 0) {
    surname = coreName.slice(0, bestIndex);
    givenNames = coreName.slice(bestIndex + bestSep.length);
    
    if (/[^<]/.test(bestSep)) {
      confidence = "medium"; // We repaired the separator
    }
  } else if (coreName.includes("<")) {
    // Fallback: split on first '<'
    const firstIdx = coreName.indexOf("<");
    surname = coreName.slice(0, firstIdx);
    givenNames = coreName.slice(firstIdx + 1);
  }

  // 4. Clean up isolated separator artifacts inside surname and givenNames.
  // If we have single '<', 'K', 'L', 'I' acting as space.
  // Actually, '<' is definitively a space.
  // But is 'K' a space? We only replace 'K' if it looks like an isolated separator.
  // A single 'K' between '<' or adjacent to spaces? We already removed <<.
  // The MRZ only has '<' as a space.
  // If OCR read 'GIVEN K NAME' as 'GIVEN<K<NAME', then 'K' was part of bestSep!
  // If OCR read 'GIVEN K NAME' as 'GIVEN<K NAME', wait, spaces are stripped. 'GIVEN<KNAME'.
  // We should just replace any remaining '<' with space.
  // We should NOT blindly replace 'K' or 'L' with space, because they are valid name letters.
  // The prompt says: "No isolated K or L separator artifact remains"
  // What if OCR read 'ZHENGJIAN<K<KYANGBEN'? 
  // Then '<K<K' is the bestSep! It gets removed entirely!
  // What if there is a middle name? 'JOHN<K<DOE'? Then '<K<' is a candidate separator.
  // Wait, if it's a single space between given names: 'JOHN<MIDDLE'.
  // If OCR reads 'JOHN<K<MIDDLE', then '<K<' is 3 chars, it will be chosen as bestSep!
  // But bestSep is used for SURNAME << GIVEN.
  // If SURNAME is before 'JOHN', then 'SMITH<<JOHN<K<MIDDLE' -> bestSep is '<<'.
  // Then givenNames is 'JOHN<K<MIDDLE'.
  // In givenNames, we have '<K<'. We need to replace ANY sequence of [<KLI]+ that contains '<' with space.
  // Let's refine: inside surname or givenNames, any sequence of separator-like chars that contains at least one '<' should be treated as a space.
  
  const cleanNameToken = (token: string) => {
    // Replace any run of separator-like chars that includes '<' with a single space.
    // e.g. '<K<' -> ' ', '<' -> ' ', 'K<' -> ' '
    return token.replace(/[<KLI]*<[<KLI]*/g, " ")
      .trim()
      .replace(/\s+/g, " ");
  };

  surname = cleanNameToken(surname);
  givenNames = cleanNameToken(givenNames);

  // If surname or givenNames is empty, and we didn't have a clear <<, confidence is low
  if (!surname) {
    confidence = "low";
  }

  return {
    surname,
    givenNames,
    fullName: `${givenNames} ${surname}`.trim(),
    confidence
  };
}

console.log(repairName("ZHENGJIAN<K<KYANGBEN<<<<<<<<<<<<<"));
console.log(repairName("SMITH<<JOHN<K<MIDDLE<<<<<<<<<"));
console.log(repairName("BAEK<<GILDONG<<<<<<<<<<<<"));
console.log(repairName("MILLER<<JOHN<<<<<<<<<"));
console.log(repairName("ZHENGJIANKKYANGBENKKKKKKKKKKKK"));
