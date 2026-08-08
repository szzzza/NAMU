import sys

def main():
    file_path = "src/utils/mrzParser.ts"
    with open(file_path, "r", encoding="utf-8") as f:
        content = f.read()

    target = '''  const trailingRegex = /([<KLI10|]{3,}|<+[<KLI10|]*)$/;
  const match = str.match(trailingRegex);
  if (match) {
    if (/[^<]/.test(match[0])) confidence = "medium";
    str = str.slice(0, str.length - match[0].length);
  }'''

    replacement = '''  const trailingRegex = /<{2,}[<CILK10O|]*$/;
  const match = str.match(trailingRegex);
  if (match) {
    if (/[^<]/.test(match[0])) confidence = "medium";
    str = str.slice(0, str.length - match[0].length);
  }'''

    if target in content:
        content = content.replace(target, replacement)
        print("Replaced trailingRegex")
    else:
        print("trailingRegex Target not found")
        
    target2 = '''  const cleanToken = (token: string) => {
    let repaired = false;
    const res = token.replace(/[KLI10|]*<[KLI10|]*/g, (m) => {
      if (m !== "<") repaired = true;
      return " ";
    }).trim().replace(/\s+/g, " ");
    return { res, repaired };
  };'''

    replacement2 = '''  const cleanToken = (token: string) => {
    let repaired = false;
    const res = token.replace(/<+/g, (m) => {
      if (m !== "<") repaired = true;
      return " ";
    }).trim().replace(/\s+/g, " ");
    return { res, repaired };
  };'''

    if target2 in content:
        content = content.replace(target2, replacement2)
        print("Replaced cleanToken")
    else:
        print("cleanToken Target not found")

    with open(file_path, "w", encoding="utf-8") as f:
        f.write(content)

if __name__ == "__main__":
    main()
