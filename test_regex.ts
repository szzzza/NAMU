const cleanToken = (token: string) => {
    let repaired = false;
    const res = token.replace(/<+/g, " ").trim().replace(/\s+/g, " ");
    return { res, repaired };
};

console.log(cleanToken("COLLINS<LUCIA"));
console.log(cleanToken("MANOJ<<<<<<<<<<CC<<<LLCLLLLLLLLC"));
