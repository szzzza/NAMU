import re

with open('/app/applet/src/components/document-ocr/ResidenceCardOcrRegionEditor.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

# Add import
if "cropResidenceCardFields" not in content:
    content = content.replace(
        'import { detectAndCropCard, renderPdfPageToBlob } from "./ResidenceCardUploadModal";',
        'import { detectAndCropCard, renderPdfPageToBlob } from "./ResidenceCardUploadModal";\nimport { cropResidenceCardFields } from "../../services/ocr/residenceCardFieldCropper";'
    )

# Add states
if "normalizedBlob" not in content:
    content = content.replace(
        'const [imageUrl, setImageUrl] = useState<string | null>(null);',
        'const [imageUrl, setImageUrl] = useState<string | null>(null);\n  const [normalizedBlob, setNormalizedBlob] = useState<Blob | null>(null);\n  const [diagnosticCrops, setDiagnosticCrops] = useState<{ fieldName: string; url: string; rect: { x: number, y: number, width: number, height: number } }[]>([]);'
    )

# Clear normalizedBlob in handleFileChange or when image is null
old_idle = """    } else {
      setImageUrl(null);
      setProcessingStatus("idle");
    }"""
new_idle = """    } else {
      setImageUrl(null);
      setNormalizedBlob(null);
      setProcessingStatus("idle");
    }"""
content = content.replace(old_idle, new_idle)

# Set normalizedBlob in processImage
old_url = """          finalBlob = await normalizeResidenceCardDimensions(finalBlob, side);
          if (!active) return;

          const url = URL.createObjectURL(finalBlob);
          setImageUrl(url);"""
new_url = """          finalBlob = await normalizeResidenceCardDimensions(finalBlob, side);
          if (!active) return;

          setNormalizedBlob(finalBlob);
          const url = URL.createObjectURL(finalBlob);
          setImageUrl(url);"""
content = content.replace(old_url, new_url)

# Add effect
effect_code = """  useEffect(() => {
    let active = true;
    if (!normalizedBlob) {
      setDiagnosticCrops([]);
      return;
    }
    const run = async () => {
      try {
        const regions = Object.values(draft);
        const results = await cropResidenceCardFields(normalizedBlob, docType, side, regions);
        if (!active) return;
        const crops = results.map(r => ({
          fieldName: r.fieldName,
          url: URL.createObjectURL(r.blob),
          rect: r.rect
        }));
        setDiagnosticCrops(prev => {
          prev.forEach(p => URL.revokeObjectURL(p.url));
          return crops;
        });
      } catch (e) {
        console.error("Diagnostic crop failed", e);
      }
    };
    run();
    return () => {
      active = false;
      setDiagnosticCrops(prev => {
        prev.forEach(p => URL.revokeObjectURL(p.url));
        return [];
      });
    };
  }, [normalizedBlob, draft, docType, side]);"""

if "Diagnostic crop failed" not in content:
    content = content.replace(
        '  const [showConfirmClose, setShowConfirmClose] = useState<boolean>(false);',
        '  const [showConfirmClose, setShowConfirmClose] = useState<boolean>(false);\n\n' + effect_code
    )

# Add UI
ui_code = """            <div className="flex-1 min-h-0">
              <CropPreview imageUrl={imageUrl} rect={activeRect} intrinsicDimensions={imageDimensions} />
            </div>
            
            {imageUrl && (
            <div className="h-56 overflow-y-auto space-y-3 p-4 bg-neutral-50 dark:bg-neutral-800/30 rounded-2xl border border-neutral-100 dark:border-neutral-800/60">
               <h4 className="text-xs font-bold text-neutral-700 dark:text-neutral-300">영역 인식 진단 미리보기</h4>
               {diagnosticCrops.length === 0 && (
                 <p className="text-[10px] text-neutral-500">테스트용 이미지를 등록하면 추출 결과가 이곳에 표시됩니다.</p>
               )}
               <div className="grid grid-cols-2 gap-2">
                 {diagnosticCrops.map(c => (
                   <div key={c.fieldName} className="border border-neutral-200 dark:border-neutral-700 rounded-lg p-2 bg-white dark:bg-neutral-900 flex flex-col justify-between">
                     <p className="text-[9px] font-bold text-neutral-500 mb-1">{REGION_LABELS[c.fieldName] || c.fieldName}</p>
                     {c.rect.width < 10 || c.rect.height < 10 ? (
                        <p className="text-[9px] text-rose-500 font-bold bg-rose-50 dark:bg-rose-900/30 p-1.5 rounded">영역이 너무 작거나 비어있습니다.</p>
                     ) : (
                        <div className="bg-neutral-100 dark:bg-neutral-800 rounded flex-1 flex items-center justify-center overflow-hidden border border-neutral-200 dark:border-neutral-700 p-1">
                           <img src={c.url} alt={c.fieldName} className="max-w-full max-h-16 object-contain" />
                        </div>
                     )}
                     <p className="text-[8px] font-mono text-neutral-400 mt-1.5 text-right">
                       {c.rect.width}x{c.rect.height}px
                     </p>
                   </div>
                 ))}
               </div>
            </div>
            )}"""

content = content.replace(
    """            <div className="flex-1 min-h-0">
              <CropPreview imageUrl={imageUrl} rect={activeRect} intrinsicDimensions={imageDimensions} />
            </div>""",
    ui_code
)

with open('/app/applet/src/components/document-ocr/ResidenceCardOcrRegionEditor.tsx', 'w', encoding='utf-8') as f:
    f.write(content)
print("Done patch_editor4.")
