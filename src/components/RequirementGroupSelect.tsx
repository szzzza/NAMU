import React, { useState, useRef, useEffect } from "react";
import { ChevronDown, Search } from "lucide-react";

export interface ReqOption {
  value: string;
  label: string;
  parent?: string;
}

interface RequirementGroupSelectProps {
  value: string;
  onChange: (val: string) => void;
  options: ReqOption[];
  placeholder?: string;
  className?: string;
  onEnter?: () => void;
}

export default function RequirementGroupSelect({
  value,
  onChange,
  options,
  placeholder = "조건 선택 또는 입력 (&, @, - 지원)",
  className = "",
  onEnter,
}: RequirementGroupSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState(value);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    setSearchTerm(value);
  }, [value]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const getSearchContext = (text: string) => {
    const separators = ["&", "@", "-"];
    let lastSeparatorIndex = -1;
    for (let i = text.length - 1; i >= 0; i--) {
      if (separators.includes(text[i])) {
        lastSeparatorIndex = i;
        break;
      }
    }
    if (lastSeparatorIndex !== -1) {
      return {
        prefix: text.slice(0, lastSeparatorIndex + 1),
        token: text.slice(lastSeparatorIndex + 1),
      };
    }
    return { prefix: "", token: text };
  };

  const { prefix, token } = getSearchContext(searchTerm);

  const existingTerms = prefix.split(/[&@-]/).filter(t => t.trim() !== "");

  const filteredOptions = options.filter(
    (opt) =>
      !existingTerms.includes(opt.value) &&
      (opt.label.toLowerCase().includes(token.toLowerCase()) ||
      opt.value.toLowerCase().includes(token.toLowerCase())),
  );

  const handleSelect = (selectedValue: string) => {
    const newValue = prefix + selectedValue;
    onChange(newValue);
    setSearchTerm(newValue);
    setIsOpen(false);
  };

  useEffect(() => {
    if (isOpen && highlightedIndex >= 0 && listRef.current) {
      const highlightedEl = listRef.current.children[
        highlightedIndex
      ] as HTMLElement;
      if (highlightedEl) {
        highlightedEl.scrollIntoView({ block: "nearest" });
      }
    }
  }, [highlightedIndex, isOpen]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isOpen) setIsOpen(true);
      else
        setHighlightedIndex((prev) =>
          prev < filteredOptions.length - 1 ? prev + 1 : prev,
        );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (isOpen) setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : prev));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (isOpen) {
        if (
          highlightedIndex >= 0 &&
          highlightedIndex < filteredOptions.length
        ) {
          handleSelect(filteredOptions[highlightedIndex].value);
        } else if (filteredOptions.length > 0 && token.length > 0) {
          handleSelect(filteredOptions[0].value);
        } else {
          // If typed something custom, use it
          onChange(searchTerm);
          setIsOpen(false);
        }
      } else {
        onChange(searchTerm);
        if (onEnter) onEnter();
      }
    } else if (e.key === "Escape") {
      setIsOpen(false);
      setSearchTerm(value);
    }
  };

  return (
    <div className={`relative ${className}`} ref={wrapperRef}>
      <div className="relative">
        <input
          type="text"
          className="w-full p-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-emerald-500 outline-none dark:text-white text-[12px] transition-all"
          placeholder={placeholder}
          value={searchTerm}
          onChange={(e) => {
            setSearchTerm(e.target.value);
            onChange(e.target.value);
            setIsOpen(true);
            setHighlightedIndex(-1);
          }}
          onFocus={() => setIsOpen(true)}
          onBlur={() => {
            setIsOpen(false);
            setSearchTerm(value);
          }}
          onKeyDown={handleKeyDown}
        />
        <div
          className="absolute inset-y-0 right-0 flex items-center pr-2 cursor-pointer"
          onClick={() => setIsOpen(!isOpen)}
        >
          <ChevronDown
            className={`w-4 h-4 text-neutral-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
          />
        </div>
      </div>

      {isOpen && (
        <div 
          className="absolute z-[100] w-full mt-1 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg overflow-hidden"
          onMouseDown={(e) => e.preventDefault()}
        >
          <ul ref={listRef} className="max-h-60 overflow-y-auto p-1">
            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt, index) => (
                <li
                  key={index}
                  className={`px-3 py-2 text-[12px] cursor-pointer rounded-lg flex flex-col gap-0.5
                    ${index === highlightedIndex ? "bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300" : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-700/50"}
                  `}
                  onClick={() => {
                    handleSelect(opt.value);
                  }}
                >
                  {opt.parent && (
                    <span className="text-[10px] text-neutral-400 dark:text-neutral-500">
                      {opt.parent}
                    </span>
                  )}
                  <span className="font-medium">{opt.label}</span>
                </li>
              ))
            ) : (
              <li className="px-3 py-3 text-center text-[12px] text-neutral-500">
                새로운 조건으로 입력됩니다
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
