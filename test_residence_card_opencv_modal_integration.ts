import fs from 'fs';
import path from 'path';

function runTest() {
    const filePath = path.join(process.cwd(), 'src/components/document-ocr/ResidenceCardUploadModal.tsx');
    const content = fs.readFileSync(filePath, 'utf-8');

    // 1. imports correctResidenceCardPerspective
    if (!content.includes('import { correctResidenceCardPerspective }')) {
        throw new Error('Missing import for correctResidenceCardPerspective');
    }

    // 2. frontCropStatus string literal type includes "opencv"
    if (!content.includes('useState<"idle" | "loading" | "opencv" | "fallback_crop" | "failed">')) {
        throw new Error('frontCropStatus type does not include "opencv" and "fallback_crop"');
    }

    // 3. isCropped is still used
    if (!content.includes('isCropped')) {
        throw new Error('isCropped fallback variable was removed');
    }

    // 4. PDF library still imported
    if (!content.includes('import * as pdfjsLib from "pdfjs-dist";')) {
        throw new Error('PDF import was removed');
    }

    console.log("All integration checks passed!");
}

try {
    runTest();
} catch (e) {
    console.error("Test failed: ", e);
    process.exit(1);
}
