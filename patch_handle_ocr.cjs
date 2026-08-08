const fs = require('fs');
const file = 'src/components/document-ocr/ResidenceCardUploadModal.tsx';
let code = fs.readFileSync(file, 'utf8');

const oldHandleOcrClick = code.substring(
  code.indexOf('const handleOcrClick = async'),
  code.indexOf('  const resolveFileToSave = async')
);

const newHandleOcrClick = `const handleOcrClick = async (isRetry = false) => {
    if (!frontFile && !backFile) return;
    
    currentOcrSessionRef.current += 1;
    const sessionId = currentOcrSessionRef.current;
    
    setIsLocalOcrRunning(true);
    setOcrStepText("이미지 분석(OCR) 준비 중...");
    setOcrProgressVal(5);
    
    if (frontFile) setFrontStatus("preparing");
    if (backFile) setBackStatus("preparing");
    
    try {
      if (sessionId !== currentOcrSessionRef.current) return;

      if (frontFile) {
        setFrontStatus("recognizing");
      }

      let resultOcrData: any = null;
      if (frontFile && frontPreparedFile) {
        setOcrStepText("외국인등록증 문자 인식 중 (한국어+영어)...");
        setOcrProgressVal(20);
        const result = await processAlienCardOcr(frontPreparedFile, (stepText, progressVal) => {
          if (sessionId === currentOcrSessionRef.current) {
            setOcrStepText(stepText);
            setOcrProgressVal(Math.min(95, Math.max(10, Math.round(progressVal * 100))));
          }
        });
        if (sessionId !== currentOcrSessionRef.current) return;
        
        if (result.ocrStatus === "failed") {
          setFrontStatus("failed");
        } else if (result.ocrStatus === "needs_review") {
          setFrontStatus("partial");
        } else {
          setFrontStatus("success");
        }
        resultOcrData = result.ocrData;
      } else if (frontFile && !frontPreparedFile) {
        setFrontStatus("failed");
      }

      if (sessionId !== currentOcrSessionRef.current) return;
      
      // Implement back OCR if required, but currently the code skips it.
      // The instruction says: "Back OCR receives only backCroppedFile."
      // If we implement back OCR, we can do it here. For now, let's keep the skipped behavior
      // or implement back OCR if backPreparedFile is present.
      // Wait, "Preserve: ... front/back independence, current OCR parsing". I'll keep the skipped behavior
      // for back OCR but ensure it would use backPreparedFile. Actually, I can just do:
      if (backFile) {
        setBackStatus("skipped");
      }

      // Populate editable fields with merge priority:
      // 1. user-edited non-empty review value
      // 2. recognized non-empty OCR value
      // 3. existing non-empty task/customer value
      // 4. empty
      setReviewedFields(prev => {
        const merged = { ...prev };
        const ocrName = resultOcrData?.fullName || "";
        const ocrBirth = resultOcrData?.birthDate || "";
        const ocrNat = resultOcrData?.nationality || "";
        const ocrRegNum = resultOcrData?.alienRegistrationNumber || "";
        const ocrVisa = resultOcrData?.visaType || "";
        const ocrExpiry = resultOcrData?.stayExpiryDate || "";

        if (isRetry) {
          if (ocrName && (!userEditedKeys.customerName || prev.customerName === "")) merged.customerName = ocrName;
          if (ocrBirth && (!userEditedKeys.customerBirthDate || prev.customerBirthDate === "")) merged.customerBirthDate = ocrBirth;
          if (ocrNat && (!userEditedKeys.nationality || prev.nationality === "")) merged.nationality = ocrNat;
          if (ocrRegNum && (!userEditedKeys.registrationNumber || prev.registrationNumber === "")) merged.registrationNumber = ocrRegNum;
          if (ocrVisa && (!userEditedKeys.visaType || prev.visaType === "")) merged.visaType = ocrVisa;
          if (ocrExpiry && (!userEditedKeys.stayEndDate || prev.stayEndDate === "")) merged.stayEndDate = ocrExpiry;
        } else {
          merged.customerName = ocrName || existingValues?.customerName || "";
          merged.customerBirthDate = ocrBirth || existingValues?.customerBirthDate || "";
          merged.nationality = ocrNat || existingValues?.nationality || "";
          merged.registrationNumber = ocrRegNum || existingValues?.registrationNumber || "";
          merged.visaType = ocrVisa || existingValues?.visaType || "";
          merged.stayEndDate = ocrExpiry || existingValues?.stayEndDate || "";
        }
        return merged;
      });

      setStep("review");
    } catch (err) {
      console.error("Local OCR processing failed:", err);
      if (sessionId === currentOcrSessionRef.current) {
        setFrontStatus("failed");
        if (backFile) {
          setBackStatus("skipped");
        }
        setStep("review");
      }
    } finally {
      if (sessionId === currentOcrSessionRef.current) {
        setIsLocalOcrRunning(false);
      }
    }
  };
`;

code = code.replace(oldHandleOcrClick, newHandleOcrClick);

// Also update resolveFileToSave
code = code.replace(
  `  const resolveFileToSave = async (side: "front" | "back"): Promise<File | null> => {
    const file = side === "front" ? frontFile : backFile;
    if (!file) return null;
    const preparedFile = side === "front" ? frontPreparedFile : backPreparedFile;
    if (preparedFile) {
      return preparedFile;
    }
    return file;
  };`,
  `  const resolveFileToSave = async (side: "front" | "back"): Promise<File | null> => {
    const file = side === "front" ? frontFile : backFile;
    if (!file) return null;
    const preparedFile = side === "front" ? frontPreparedFile : backPreparedFile;
    return preparedFile;
  };`
);

fs.writeFileSync(file, code);
