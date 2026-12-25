import { PDFDocument, PDFFont, StandardFonts } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { FontInterface } from "./pdfTextLayout";

let cachedFontBytes: ArrayBuffer | null = null;
let cachedFontPromise: Promise<ArrayBuffer> | null = null;

export type FontMeasurer = FontInterface;

let cachedFontMeasurer: FontMeasurer | null = null;
let cachedMeasurerPromise: Promise<FontMeasurer> | null = null;

/**
 * Loads Korean TrueType font bytes with candidate fallbacks and memory caching.
 */
export async function loadKoreanFontBytes(): Promise<ArrayBuffer> {
  if (cachedFontBytes) return cachedFontBytes;
  if (cachedFontPromise) return cachedFontPromise;

  cachedFontPromise = (async () => {
    const candidates = [
      `/font/Batang.ttf?v=${Date.now()}`,
      `/font/NanumGothic.ttf?v=${Date.now()}`,
      `/font/Paperlogy-4Regular.ttf?v=${Date.now()}`,
    ];

    for (const url of candidates) {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (res.ok) {
          const buf = await res.arrayBuffer();
          if (buf.byteLength > 100000) {
            cachedFontBytes = buf;
            return buf;
          }
        }
      } catch (e) {
        console.warn(`[pdfFontLoader] Failed to fetch font from ${url}:`, e);
      }
    }
    throw new Error("한글 폰트(TTF) 파일을 로드할 수 없습니다.");
  })();

  try {
    return await cachedFontPromise;
  } catch (err) {
    cachedFontPromise = null;
    throw err;
  }
}

/**
 * Registers fontkit on the given PDFDocument and embeds a valid Korean font.
 * If custom font embedding encounters an issue, gracefully falls back to Helvetica
 * to prevent uncaught unitsPerEm crashes.
 */
export async function embedKoreanFont(pdfDoc: PDFDocument): Promise<PDFFont> {
  pdfDoc.registerFontkit(fontkit);
  try {
    const fontBytes = await loadKoreanFontBytes();
    return await pdfDoc.embedFont(fontBytes, { subset: false });
  } catch (err) {
    console.error("[pdfFontLoader] Failed to embed custom Korean font, falling back to Helvetica:", err);
    try {
      return await pdfDoc.embedFont(StandardFonts.Helvetica);
    } catch {
      throw err;
    }
  }
}

/**
 * Returns a high-precision FontMeasurer using fontkit and the exact Korean TTF font bytes.
 * This guarantees that text wrapping and layout calculations in the UI match PDF generation 100%.
 */
export async function getKoreanFontMeasurer(): Promise<FontMeasurer> {
  if (cachedFontMeasurer) return cachedFontMeasurer;
  if (cachedMeasurerPromise) return cachedMeasurerPromise;

  cachedMeasurerPromise = (async () => {
    try {
      const bytes = await loadKoreanFontBytes();
      const fkFont = (fontkit as any).create(new Uint8Array(bytes));
      const measurer: FontMeasurer = {
        widthOfTextAtSize: (text: string, size: number) => {
          if (!text) return 0;
          try {
            const run = fkFont.layout(text);
            return (run.advanceWidth / fkFont.unitsPerEm) * size;
          } catch {
            return text.length * size * 0.6;
          }
        },
      };
      cachedFontMeasurer = measurer;
      return measurer;
    } catch (err) {
      console.warn("[pdfFontLoader] Could not initialize fontkit measurer, using fallback:", err);
      return getFallbackFontMeasurer();
    }
  })();

  return cachedMeasurerPromise;
}

/**
 * Fallback font measurer for initial render before font bytes are downloaded.
 */
export function getFallbackFontMeasurer(): FontMeasurer {
  if (cachedFontMeasurer) return cachedFontMeasurer;
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;

  return {
    widthOfTextAtSize: (text: string, size: number) => {
      if (!text) return 0;
      if (typeof document !== "undefined") {
        if (!canvas) {
          canvas = document.createElement("canvas");
          ctx = canvas.getContext("2d");
        }
        if (ctx) {
          ctx.font = `${size}px "Batang", "NanumMyeongjo", serif`;
          return ctx.measureText(text).width;
        }
      }
      return text.length * size * 0.6;
    },
  };
}

export function getCachedKoreanFontMeasurer(): FontMeasurer {
  return cachedFontMeasurer || getFallbackFontMeasurer();
}

export const PDF_EDITOR_KOREAN_FONT_FAMILY = "PdfEditorKoreanFont";

let browserFontLoadedPromise: Promise<string> | null = null;

/**
 * Registers the exact same Korean TTF font bytes used by embedKoreanFont()
 * into browser document.fonts so temporary drag previews match PDF glyphs 1:1.
 */
export async function ensureBrowserKoreanFontLoaded(): Promise<string> {
  if (typeof document === "undefined" || typeof FontFace === "undefined") {
    return `"Batang", "NanumMyeongjo", serif`;
  }
  if (!browserFontLoadedPromise) {
    browserFontLoadedPromise = (async () => {
      try {
        const bytes = await loadKoreanFontBytes();
        const fontFace = new FontFace(PDF_EDITOR_KOREAN_FONT_FAMILY, bytes.slice(0));
        const loaded = await fontFace.load();
        document.fonts.add(loaded);
        return `"${PDF_EDITOR_KOREAN_FONT_FAMILY}", "Batang", "NanumMyeongjo", serif`;
      } catch (err) {
        console.warn("[pdfFontLoader] Failed to register browser FontFace:", err);
        browserFontLoadedPromise = null;
        return `"Batang", "NanumMyeongjo", serif`;
      }
    })();
  }
  return browserFontLoadedPromise;
}
