import sys

def main():
    file_path = "src/services/ocr/passportOcrService.ts"
    with open(file_path, "r", encoding="utf-8") as f:
        content = f.read()

    target = '''    diagnostics.primaryParsedResult = {
      value: globalRes.value,
      confidence: globalRes.confidence,
      method: globalRes.method
    };'''

    replacement = '''    diagnostics.primaryParsedResult = globalRes;'''

    if target in content:
        content = content.replace(target, replacement)
        print("Replaced target")
    else:
        print("Target not found")
        
    with open(file_path, "w", encoding="utf-8") as f:
        f.write(content)

if __name__ == "__main__":
    main()
