const fs = require('fs');

const file = 'src/components/document-ocr/ResidenceCardOcrRegionSettings.tsx';
let content = fs.readFileSync(file, 'utf8');

// 1. Fix imports
content = content.replace(
  /import \{ Settings, Info, RotateCw \} from "lucide-react";/,
  `import { Settings, Info, RotateCw, ChevronDown, Check } from "lucide-react";`
);
content = content.replace(
  /import React, \{ useState \} from "react";/,
  `import React, { useState, useRef, useEffect } from "react";`
);

// 2. Add CustomSelect
const customSelectCode = `
function CustomSelect({
  value,
  options,
  onChange
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (val: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const selectedOption = options.find((o) => o.value === value);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={\`flex items-center justify-between w-full min-w-[150px] bg-white dark:bg-neutral-900 border \${isOpen ? "border-blue-500 ring-2 ring-blue-500/20" : "border-neutral-200 dark:border-neutral-800"} text-neutral-700 dark:text-neutral-200 text-sm font-semibold rounded-xl px-4 py-2.5 focus:outline-none transition-all cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800\`}
      >
        <span>{selectedOption?.label}</span>
        <ChevronDown className={\`w-4 h-4 ml-2 text-neutral-400 transition-transform duration-200 \${isOpen ? "rotate-180" : ""}\`} />
      </button>

      {isOpen && (
        <div className="absolute z-10 w-full mt-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-xl overflow-hidden py-1.5 animate-in fade-in zoom-in-95 duration-100">
          {options.map((option) => {
            const isSelected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  onChange(option.value);
                  setIsOpen(false);
                }}
                className={\`flex items-center justify-between w-full text-left px-4 py-2.5 text-sm font-semibold transition-colors \${
                  isSelected
                    ? "bg-blue-50/80 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400"
                    : "text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                }\`}
              >
                <span>{option.label}</span>
                {isSelected && <Check className="w-4 h-4 text-blue-600 dark:text-blue-400" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

`;

content = content.replace(
  `export function ResidenceCardOcrRegionSettings() {`,
  customSelectCode + `export function ResidenceCardOcrRegionSettings() {`
);

// 3. Replace the div containing the selects
const startIdx = content.indexOf('<div className="flex gap-3">');
const endIdx = content.indexOf('{isEditorOpen && (');
if (startIdx !== -1 && endIdx !== -1) {
  content = content.slice(0, startIdx) + `<div className="flex gap-3 mb-2">
        <CustomSelect
          value={docType}
          onChange={(val) => setDocType(val as ResidenceDocumentType)}
          options={[
            { value: "registration", label: "외국인등록증" },
            { value: "residence", label: "거소신고증" },
            { value: "permanent", label: "영주증" },
          ]}
        />
        <CustomSelect
          value={side}
          onChange={(val) => setSide(val as ResidenceDocumentSide)}
          options={[
            { value: "front", label: "앞면" },
            { value: "back", label: "뒷면" },
          ]}
        />
      </div>

      ` + content.slice(endIdx);
}

// 4. Ensure no space-y-6 mt-12 is left over just in case
content = content.replace(/className="space-y-6 mt-12"/g, 'className="space-y-6"');

fs.writeFileSync(file, content, 'utf8');
console.log('Dropdown updated');
