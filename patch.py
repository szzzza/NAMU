import os
import re

file_path = "src/components/document-ocr/ResidenceCardUploadModal.tsx"
with open(file_path, "r", encoding="utf-8") as f:
    content = f.read()

# 1. Imports
content = content.replace(
    'import { processAlienCardOcr } from "../../services/ocr/alienCardOcrService";\nimport * as pdfjsLib from "pdfjs-dist";',
    'import { processAlienCardOcr } from "../../services/ocr/alienCardOcrService";\nimport { correctResidenceCardPerspective } from "../../services/ocr/residenceCardPerspectiveCorrection";\nimport * as pdfjsLib from "pdfjs-dist";'
)

# 2. State types
content = content.replace(
    'useState<"idle" | "loading" | "success" | "fallback" | "failed">("idle");',
    'useState<"idle" | "loading" | "opencv" | "fallback_crop" | "failed">("idle");'
)

# 3. front processFile
front_old = """    const processFile = async (blob: Blob, baseName: string) => {
      setFrontCropStatus("loading");
      try {
        const { blob: croppedBlob, isCropped } = await detectAndCropCard(blob);
        if (!active) return;
        
        if (!isCropped) {
          setFrontCropStatus("failed");
          setFrontPdfError("등록증 영역을 정확히 분리하지 못했습니다. 다른 파일을 선택하거나 다시 시도해 주세요.");
          setFrontPreview(null);
          setFrontPreparedFile(null);
          return;
        }

        createdUrl = URL.createObjectURL(croppedBlob);
        setFrontPreview(createdUrl);
        setFrontPreparedFile(new File([croppedBlob], `${baseName}_cropped.jpg`, { type: "image/jpeg" }));
        setFrontCropStatus("success");
        setFrontPdfError(null);
      } catch (err) {
        console.error("Failed to process front image:", err);
        if (active) {
          setFrontCropStatus("failed");
          setFrontPdfError("등록증 영역을 정확히 분리하지 못했습니다. 다른 파일을 선택하거나 다시 시도해 주세요.");
          setFrontPreview(null);
          setFrontPreparedFile(null);
        }
      } finally {
        if (active) {
          setFrontPdfLoading(false);
        }
      }
    };"""

front_new = """    const processFile = async (blob: Blob, baseName: string) => {
      setFrontCropStatus("loading");
      try {
        const perspectiveResult = await correctResidenceCardPerspective(blob);
        if (!active) return;
        
        if (perspectiveResult.status === 'corrected' && perspectiveResult.rectifiedBlob) {
          createdUrl = URL.createObjectURL(perspectiveResult.rectifiedBlob);
          setFrontPreview(createdUrl);
          setFrontPreparedFile(new File([perspectiveResult.rectifiedBlob], `${baseName}_opencv.png`, { type: "image/png" }));
          setFrontCropStatus("opencv");
          setFrontPdfError(null);
          return;
        }

        const { blob: croppedBlob, isCropped } = await detectAndCropCard(blob);
        if (!active) return;
        
        if (!isCropped) {
          setFrontCropStatus("failed");
          setFrontPdfError("등록증 영역을 준비하지 못했습니다. 다른 파일을 선택하거나 다시 시도해 주세요.");
          setFrontPreview(null);
          setFrontPreparedFile(null);
          return;
        }

        createdUrl = URL.createObjectURL(croppedBlob);
        setFrontPreview(createdUrl);
        setFrontPreparedFile(new File([croppedBlob], `${baseName}_cropped.jpg`, { type: "image/jpeg" }));
        setFrontCropStatus("fallback_crop");
        setFrontPdfError(null);
      } catch (err) {
        console.error("Failed to process front image:", err);
        if (active) {
          setFrontCropStatus("failed");
          setFrontPdfError("등록증 영역을 준비하지 못했습니다. 다른 파일을 선택하거나 다시 시도해 주세요.");
          setFrontPreview(null);
          setFrontPreparedFile(null);
        }
      } finally {
        if (active) {
          setFrontPdfLoading(false);
        }
      }
    };"""
content = content.replace(front_old, front_new)

# 4. back processFile
back_old = """    const processFile = async (blob: Blob, baseName: string) => {
      setBackCropStatus("loading");
      try {
        const { blob: croppedBlob, isCropped } = await detectAndCropCard(blob, true);
        if (!active) return;
        
        if (!isCropped) {
          setBackCropStatus("failed");
          setBackPdfError("등록증 영역을 정확히 분리하지 못했습니다. 다른 파일을 선택하거나 다시 시도해 주세요.");
          setBackPreview(null);
          setBackPreparedFile(null);
          return;
        }

        createdUrl = URL.createObjectURL(croppedBlob);
        setBackPreview(createdUrl);
        setBackPreparedFile(new File([croppedBlob], `${baseName}_cropped.jpg`, { type: "image/jpeg" }));
        setBackCropStatus("success");
        setBackPdfError(null);
      } catch (err) {
        console.error("Failed to process back image:", err);
        if (active) {
          setBackCropStatus("failed");
          setBackPdfError("등록증 영역을 정확히 분리하지 못했습니다. 다른 파일을 선택하거나 다시 시도해 주세요.");
          setBackPreview(null);
          setBackPreparedFile(null);
        }
      } finally {
        if (active) {
          setBackPdfLoading(false);
        }
      }
    };"""

back_new = """    const processFile = async (blob: Blob, baseName: string) => {
      setBackCropStatus("loading");
      try {
        const perspectiveResult = await correctResidenceCardPerspective(blob);
        if (!active) return;
        
        if (perspectiveResult.status === 'corrected' && perspectiveResult.rectifiedBlob) {
          createdUrl = URL.createObjectURL(perspectiveResult.rectifiedBlob);
          setBackPreview(createdUrl);
          setBackPreparedFile(new File([perspectiveResult.rectifiedBlob], `${baseName}_opencv.png`, { type: "image/png" }));
          setBackCropStatus("opencv");
          setBackPdfError(null);
          return;
        }

        const { blob: croppedBlob, isCropped } = await detectAndCropCard(blob, true);
        if (!active) return;
        
        if (!isCropped) {
          setBackCropStatus("failed");
          setBackPdfError("등록증 영역을 준비하지 못했습니다. 다른 파일을 선택하거나 다시 시도해 주세요.");
          setBackPreview(null);
          setBackPreparedFile(null);
          return;
        }

        createdUrl = URL.createObjectURL(croppedBlob);
        setBackPreview(createdUrl);
        setBackPreparedFile(new File([croppedBlob], `${baseName}_cropped.jpg`, { type: "image/jpeg" }));
        setBackCropStatus("fallback_crop");
        setBackPdfError(null);
      } catch (err) {
        console.error("Failed to process back image:", err);
        if (active) {
          setBackCropStatus("failed");
          setBackPdfError("등록증 영역을 준비하지 못했습니다. 다른 파일을 선택하거나 다시 시도해 주세요.");
          setBackPreview(null);
          setBackPreparedFile(null);
        }
      } finally {
        if (active) {
          setBackPdfLoading(false);
        }
      }
    };"""
content = content.replace(back_old, back_new)

# 5. UI badges
ui_old = """                      {frontCropStatus === "success" && (
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-neutral-500">크롭 상태</span>
                          <span className="text-emerald-600">등록증 영역 자동 크롭 완료</span>
                        </div>
                      )}
                      {frontCropStatus === "fallback" && (
                        <div className="flex flex-col gap-1 mt-1">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-neutral-500">크롭 상태</span>
                            <span className="text-amber-600 font-medium flex items-center gap-1"><AlertCircle className="w-3 h-3"/>원본 이미지 사용 중</span>
                          </div>
                          <div className="text-[9px] text-amber-600/80 leading-tight bg-amber-50 dark:bg-amber-950/30 p-1.5 rounded">
                            등록증 영역을 정확히 찾지 못했습니다. 원본 이미지로 인식합니다.
                          </div>
                        </div>
                      )}"""
ui_new = """                      {frontCropStatus === "opencv" && (
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-neutral-500">크롭 상태</span>
                          <span className="text-emerald-600">원근 보정 완료</span>
                        </div>
                      )}
                      {frontCropStatus === "fallback_crop" && (
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-neutral-500">크롭 상태</span>
                          <span className="text-emerald-600">자동 크롭 완료</span>
                        </div>
                      )}
                      {frontCropStatus === "failed" && (
                        <div className="flex flex-col gap-1 mt-1">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-neutral-500">크롭 상태</span>
                            <span className="text-amber-600 font-medium flex items-center gap-1"><AlertCircle className="w-3 h-3"/>영역 인식 실패</span>
                          </div>
                        </div>
                      )}"""
content = content.replace(ui_old, ui_new)

ui_back_old = """                      {backCropStatus === "success" && (
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-neutral-500">크롭 상태</span>
                          <span className="text-emerald-600">등록증 영역 자동 크롭 완료</span>
                        </div>
                      )}
                      {backCropStatus === "fallback" && (
                        <div className="flex flex-col gap-1 mt-1">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-neutral-500">크롭 상태</span>
                            <span className="text-amber-600 font-medium flex items-center gap-1"><AlertCircle className="w-3 h-3"/>원본 이미지 사용 중</span>
                          </div>
                          <div className="text-[9px] text-amber-600/80 leading-tight bg-amber-50 dark:bg-amber-950/30 p-1.5 rounded">
                            등록증 영역을 정확히 찾지 못했습니다. 원본 이미지로 인식합니다.
                          </div>
                        </div>
                      )}"""
ui_back_new = """                      {backCropStatus === "opencv" && (
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-neutral-500">크롭 상태</span>
                          <span className="text-emerald-600">원근 보정 완료</span>
                        </div>
                      )}
                      {backCropStatus === "fallback_crop" && (
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-neutral-500">크롭 상태</span>
                          <span className="text-emerald-600">자동 크롭 완료</span>
                        </div>
                      )}
                      {backCropStatus === "failed" && (
                        <div className="flex flex-col gap-1 mt-1">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-neutral-500">크롭 상태</span>
                            <span className="text-amber-600 font-medium flex items-center gap-1"><AlertCircle className="w-3 h-3"/>영역 인식 실패</span>
                          </div>
                        </div>
                      )}"""
content = content.replace(ui_back_old, ui_back_new)

# 6. Buttons
buttons_old = """                <button
                  type="button"
                  onClick={() => handleOcrClick(false)}
                  disabled={(!frontFile && !backFile) || isSubmitting || frontStatus === "uploading" || backStatus === "uploading" || frontStatus === "recognizing" || frontStatus === "preparing" || frontPdfLoading || backPdfLoading}"""
buttons_new = """                <button
                  type="button"
                  onClick={() => handleOcrClick(false)}
                  disabled={(!frontFile && !backFile) || isSubmitting || frontStatus === "uploading" || backStatus === "uploading" || frontStatus === "recognizing" || frontStatus === "preparing" || frontPdfLoading || backPdfLoading || (!!frontFile && !frontPreparedFile) || (!!backFile && !backPreparedFile)}"""
content = content.replace(buttons_old, buttons_new)

buttons_save_old = """                <button
                  type="button"
                  onClick={handleSelectionSave}
                  disabled={(!frontFile && !backFile) || isSubmitting || frontStatus === "uploading" || backStatus === "uploading" || frontStatus === "recognizing" || frontStatus === "preparing" || frontPdfLoading || backPdfLoading}"""
buttons_save_new = """                <button
                  type="button"
                  onClick={handleSelectionSave}
                  disabled={(!frontFile && !backFile) || isSubmitting || frontStatus === "uploading" || backStatus === "uploading" || frontStatus === "recognizing" || frontStatus === "preparing" || frontPdfLoading || backPdfLoading || (!!frontFile && !frontPreparedFile) || (!!backFile && !backPreparedFile)}"""
content = content.replace(buttons_save_old, buttons_save_new)

buttons_retry_old = """                <button
                  type="button"
                  onClick={() => handleOcrClick(true)}
                  disabled={isSubmitting}"""
buttons_retry_new = """                <button
                  type="button"
                  onClick={() => handleOcrClick(true)}
                  disabled={isSubmitting || (!!frontFile && !frontPreparedFile) || (!!backFile && !backPreparedFile)}"""
content = content.replace(buttons_retry_old, buttons_retry_new)

with open(file_path, "w", encoding="utf-8") as f:
    f.write(content)

print("Patch applied successfully.")
