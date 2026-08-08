export interface FontInterface {
  widthOfTextAtSize(text: string, size: number): number;
}

/**
 * Wraps a single line of text (without newlines) based on a maximum width in points.
 * Prioritizes word-based wrapping on spaces, falling back to character-based wrapping for oversized words.
 */
export function wrapSingleLine(
  line: string,
  maxWidth: number,
  fontSize: number,
  font: FontInterface
): string[] {
  if (!line) return [""];
  if (maxWidth <= 0) return [line];

  const result: string[] = [];
  // Split by whitespace to get tokens, preserving the spaces themselves
  const tokens = line.split(/(\s+)/);
  let currentLine = "";

  for (const token of tokens) {
    if (!token) continue;

    // Check if adding the whole token fits in the current line
    const testLine = currentLine ? currentLine + token : token;
    const testWidth = font.widthOfTextAtSize(testLine, fontSize);

    if (testWidth <= maxWidth) {
      currentLine = testLine;
    } else {
      // If the token is whitespace and doesn't fit, wrap by starting a new line
      if (/^\s+$/.test(token)) {
        if (currentLine) {
          result.push(currentLine);
          currentLine = "";
        }
        continue;
      }

      // If it's a word token and doesn't fit
      if (!currentLine) {
        // The word itself exceeds the maxWidth on an empty line, split by character
        const chars = Array.from(token);
        let activeWord = "";
        for (const char of chars) {
          const testWord = activeWord + char;
          const w = font.widthOfTextAtSize(testWord, fontSize);
          if (w <= maxWidth) {
            activeWord = testWord;
          } else {
            if (activeWord) {
              result.push(activeWord);
            }
            activeWord = char;
            // Guard: if a single character is wider than maxWidth, push it anyway to prevent infinite loops
            if (font.widthOfTextAtSize(char, fontSize) > maxWidth) {
              result.push(char);
              activeWord = "";
            }
          }
        }
        if (activeWord) {
          currentLine = activeWord;
        }
      } else {
        // Push current line and start a new line for this token
        result.push(currentLine);
        currentLine = "";

        // See if the token fits on the new empty line
        const w = font.widthOfTextAtSize(token, fontSize);
        if (w <= maxWidth) {
          currentLine = token;
        } else {
          // Still doesn't fit on an empty line, split it by character
          const chars = Array.from(token);
          let activeWord = "";
          for (const char of chars) {
            const testWord = activeWord + char;
            const cw = font.widthOfTextAtSize(testWord, fontSize);
            if (cw <= maxWidth) {
              activeWord = testWord;
            } else {
              if (activeWord) {
                result.push(activeWord);
              }
              activeWord = char;
              // Guard: single oversized character
              if (font.widthOfTextAtSize(char, fontSize) > maxWidth) {
                result.push(char);
                activeWord = "";
              }
            }
          }
          if (activeWord) {
            currentLine = activeWord;
          }
        }
      }
    }
  }

  if (currentLine) {
    result.push(currentLine);
  }

  return result.length > 0 ? result : [""];
}

/**
 * Wraps a multi-line string containing explicit newlines (\n) to fit a maxWidth.
 */
export function wrapText(
  text: string,
  maxWidth: number | undefined,
  fontSize: number,
  font: FontInterface
): string[] {
  if (!text) return [""];
  if (maxWidth === undefined || maxWidth <= 0) {
    return text.split(/\r?\n/);
  }

  const lines = text.split(/\r?\n/);
  const allWrappedLines: string[] = [];

  for (const line of lines) {
    if (line === "") {
      allWrappedLines.push("");
    } else {
      const wrapped = wrapSingleLine(line, maxWidth, fontSize, font);
      allWrappedLines.push(...wrapped);
    }
  }

  return allWrappedLines;
}
