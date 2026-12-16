import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown } from 'lucide-react';
import { stripMarkdown } from '../lib/utils';
import {
  SearchableOption as Option,
  filterAndSortSearchableOptions,
  resolveEnterAction,
} from '../utils/searchableSelectUtils';

interface SearchableSelectProps {
  options: Option[];
  value: string;
  onChange: (value: string, selectedOption?: Option) => void;
  onEnter?: () => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  prioritizeMatches?: boolean;
  commitOnSelect?: boolean;
}

export default function SearchableSelect({
  options,
  value,
  onChange,
  onEnter,
  placeholder = '검색 또는 선택',
  disabled = false,
  className = '',
  inputClassName = 'p-3 pr-10 bg-white dark:bg-neutral-800 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 shadow-sm disabled:opacity-70',
  prioritizeMatches = false,
  commitOnSelect = false,
}: SearchableSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const isComposingRef = useRef(false);

  // Helper to determine if a string is a raw document ID or random hash
  const isDocId = (val: unknown): boolean => {
    return typeof val === 'string' && /^[a-zA-Z0-9_-]{16,}$/.test(val.trim());
  };

  const getCommittedDisplayLabel = (val: string) => {
    const selectedOption = options.find(opt => opt.value === val);
    if (selectedOption) return selectedOption.label;
    if (!val) return '';
    return isDocId(val) ? '' : val;
  };

  const cancelSearch = () => {
    setIsOpen(false);
    setHighlightedIndex(-1);
    setSearchTerm(getCommittedDisplayLabel(value));
  };

  const commitOptionSelection = (option: Option) => {
    setIsOpen(false);
    setHighlightedIndex(-1);
    setSearchTerm(option.label);
    if (commitOnSelect && option.value === value) {
      return;
    }
    onChange(option.value, option);
  };

  const commitCustomValue = (rawValue: string) => {
    const trimmed = rawValue.trim();
    setIsOpen(false);
    setHighlightedIndex(-1);
    if (!trimmed) {
      setSearchTerm(getCommittedDisplayLabel(value));
      return;
    }
    setSearchTerm(trimmed);
    if (commitOnSelect && trimmed === value) {
      return;
    }
    onChange(trimmed);
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Sync search term with value when closed
  useEffect(() => {
    if (!isOpen) {
      setSearchTerm(getCommittedDisplayLabel(value));
    } else {
      setHighlightedIndex(-1);
    }
  }, [isOpen, value, options]);

  useEffect(() => {
    if (isOpen) {
      setHighlightedIndex(-1);
    }
  }, [searchTerm, isOpen]);

  const filteredOptions = useMemo(
    () => filterAndSortSearchableOptions(options, searchTerm, prioritizeMatches),
    [options, searchTerm, prioritizeMatches],
  );

  useEffect(() => {
    if (isOpen && highlightedIndex >= 0 && listRef.current) {
      const highlightedEl = listRef.current.children[highlightedIndex] as HTMLElement;
      if (highlightedEl) {
        highlightedEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [highlightedIndex, isOpen]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isComposingRef.current || e.nativeEvent.isComposing || e.keyCode === 229) {
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setSearchTerm('');
        setIsOpen(true);
      } else if (filteredOptions.length > 0) {
        setHighlightedIndex(prev => (prev < filteredOptions.length - 1 ? prev + 1 : prev));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (isOpen && filteredOptions.length > 0) {
        setHighlightedIndex(prev => (prev > 0 ? prev - 1 : prev));
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (isOpen) {
        const action = resolveEnterAction(
          filteredOptions,
          highlightedIndex,
          searchTerm,
          commitOnSelect,
        );
        if (action.type === 'select') {
          commitOptionSelection(action.option);
        } else if (action.type === 'custom') {
          commitCustomValue(action.value);
        } else {
          cancelSearch();
        }
      } else {
        if (onEnter) onEnter();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelSearch();
    }
  };

  const committedDisplayValue = getCommittedDisplayLabel(value);
  const trimmedSearch = searchTerm.trim();

  return (
    <div className={`relative ${className}`} ref={wrapperRef}>
      <div className="relative">
        <input
          type="text"
          className={`w-full outline-none transition-all dark:text-white truncate ${inputClassName}`}
          placeholder={placeholder}
          title={isOpen ? searchTerm : committedDisplayValue}
          value={isOpen ? searchTerm : committedDisplayValue}
          onChange={(e) => {
            setSearchTerm(e.target.value);
            if (!commitOnSelect) {
              onChange(e.target.value); // Allow immediate custom input for default mode
            }
            setIsOpen(true);
          }}
          onCompositionStart={() => {
            isComposingRef.current = true;
          }}
          onCompositionEnd={() => {
            isComposingRef.current = false;
          }}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (!isOpen) setSearchTerm('');
            setIsOpen(true);
          }}
          onBlur={() => cancelSearch()}
          onClick={() => {
            if (!isOpen) setSearchTerm('');
            setIsOpen(true);
          }}
          disabled={disabled}
        />
        <div 
          className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-neutral-400"
          onClick={() => {
            if (!disabled) {
              if (!isOpen) {
                setSearchTerm('');
                setIsOpen(true);
              } else {
                cancelSearch();
              }
            }
          }}
        >
          <ChevronDown size={18} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </div>
      </div>

      {isOpen && (
        <div 
          className="absolute z-50 w-full mt-1 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg max-h-60 overflow-y-auto"
          onMouseDown={(e) => e.preventDefault()}
        >
          {filteredOptions.length > 0 ? (
            <ul className="py-1" ref={listRef}>
              {filteredOptions.map((option, idx) => (
                <li
                  key={`opt-${idx}-${option.value}`}
                  className={`px-4 py-2 cursor-pointer transition-colors ${
                    highlightedIndex === idx
                      ? 'bg-amber-100 dark:bg-amber-900/50'
                      : 'hover:bg-amber-50 dark:hover:bg-amber-900/30'
                  } ${
                    value === option.value ? 'text-amber-600 dark:text-amber-400 font-medium' : 'text-neutral-700 dark:text-neutral-300'
                  }`}
                  onClick={() => commitOptionSelection(option)}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                >
                  <div className="flex flex-col" title={option.label}>
                    <span className="truncate">{option.label}</span>
                    {option.description && (
                      <span className="text-[10px] text-neutral-500 dark:text-neutral-400 mt-0.5 line-clamp-1">
                        {stripMarkdown(option.description)}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-4 py-3 text-sm text-neutral-500 dark:text-neutral-400 text-center space-y-2">
              <div>검색결과가 없습니다.</div>
              {commitOnSelect && trimmedSearch && (
                <button
                  type="button"
                  onClick={() => commitCustomValue(trimmedSearch)}
                  className="w-full px-3 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/30 hover:bg-amber-100 dark:hover:bg-amber-900/50 rounded-lg transition-colors cursor-pointer"
                >
                  &ldquo;{trimmedSearch}&rdquo; 직접 입력으로 적용 (Enter)
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

