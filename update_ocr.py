import sys

def main():
    file_path = "src/services/ocr/passportOcrService.ts"
    with open(file_path, "r", encoding="utf-8") as f:
        content = f.read()

    target = '''    diagnostics.primaryAttempted = true;
    let globalRes = extractGlobalEnglishIssueDate(visualZoneText, parsed.birthDate, parsed.passportExpiryDate);
    let issueDateResult: IssueDateExtractionResult = { value: "", confidence: "low", warnings: [] };
    
    if (globalRes.value) {
      issueDateResult.value = globalRes.value;
      issueDateResult.confidence = globalRes.confidence as any;
      diagnostics.primarySucceeded = true;
      diagnostics.primaryValue = globalRes.value;
    } else {
      diagnostics.primarySucceeded = false;
    }'''

    replacement = '''    diagnostics.primaryAttempted = true;
    diagnostics.primaryRawFragment = visualZoneText.substring(0, 1000);
    
    let globalRes = extractGlobalEnglishIssueDate(visualZoneText, parsed.birthDate, parsed.passportExpiryDate);
    
    diagnostics.primaryParsedResult = {
      value: globalRes.value,
      confidence: globalRes.confidence,
      method: globalRes.method
    };

    let issueDateResult: IssueDateExtractionResult = { value: "", confidence: "low", warnings: [] };
    
    if (globalRes.value) {
      issueDateResult.value = globalRes.value;
      issueDateResult.confidence = globalRes.confidence as any;
      diagnostics.primarySucceeded = true;
      diagnostics.primaryValue = globalRes.value;
      diagnostics.primaryConfidence = globalRes.confidence;
    } else {
      diagnostics.primarySucceeded = false;
      diagnostics.primaryValue = null;
      diagnostics.primaryConfidence = null;
    }'''

    if target in content:
        content = content.replace(target, replacement)
        print("Replaced target")
    else:
        print("Target not found")
        
    with open(file_path, "w", encoding="utf-8") as f:
        f.write(content)

if __name__ == "__main__":
    main()
