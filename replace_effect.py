import sys

with open("src/components/document-ocr/ResidenceCardOcrRegionEditor.tsx", "r") as f:
    content = f.read()

target = """  useEffect(() => {
    if (selectedImage) {
      const url = URL.createObjectURL(selectedImage);
      setImageUrl(url);
      return () => URL.revokeObjectURL(url);
    } else {
      setImageUrl(null);
    }
  }, [selectedImage]);"""

replacement = """  useEffect(() => {
    let active = true;
    if (selectedImage) {
      setProcessingStatus("processing");
      setImageUrl(null);
      setImageDimensions(null);

      const processImage = async () => {
        try {
          const perspectiveResult = await correctResidenceCardPerspective(selectedImage);
          if (!active) return;
          
          let finalBlob: Blob = selectedImage;
          let isCropped = false;
          let isFallback = false;

          if (perspectiveResult.status === 'corrected' && perspectiveResult.rectifiedBlob) {
            finalBlob = perspectiveResult.rectifiedBlob;
            isCropped = true;
          } else {
            isFallback = true;
            const detectResult = await detectAndCropCard(selectedImage, side === "back");
            if (!active) return;
            finalBlob = detectResult.blob;
            isCropped = detectResult.isCropped;
          }

          if (!isCropped) {
            setProcessingStatus("failed");
            return;
          }

          const url = URL.createObjectURL(finalBlob);
          setImageUrl(url);
          setProcessingStatus(isFallback ? "fallback" : "corrected");
        } catch (e) {
          if (active) setProcessingStatus("failed");
        }
      };
      
      processImage();
      
      return () => {
        active = false;
      };
    } else {
      setImageUrl(null);
      setProcessingStatus("idle");
    }
  }, [selectedImage, side]);"""

if target in content:
    content = content.replace(target, replacement)
    with open("src/components/document-ocr/ResidenceCardOcrRegionEditor.tsx", "w") as f:
        f.write(content)
    print("Replaced!")
else:
    print("Target not found.")
