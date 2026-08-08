import re

with open('/app/applet/src/services/ocr/residenceCardPerspectiveCorrection.ts', 'r', encoding='utf-8') as f:
    content = f.read()

# Fix the function we just added
content = re.sub(
    r'else if \(side === "front" && img\.height > img\.width\) \{\s*// Just in case, though front should be landscape\s*targetW = 756;\s*targetH = 1200;\s*\}',
    '',
    content
)

with open('/app/applet/src/services/ocr/residenceCardPerspectiveCorrection.ts', 'w', encoding='utf-8') as f:
    f.write(content)
