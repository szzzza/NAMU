import React, { useState, useRef, useEffect } from 'react';
import { Image as ImageIcon, Paperclip, Maximize2, Loader2, X, Bold, Italic, ArrowLeftRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { uploadMarkdownImageToDrive } from '../services/googleApiService';
import { escapeMarkdownLists } from '../lib/utils';
import Markdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import { motion, AnimatePresence } from 'motion/react';
import ImageViewerModal from './ImageViewerModal';

interface MarkdownInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onClick?: (e: React.MouseEvent<HTMLTextAreaElement>) => void;
  minHeight?: string;
  title?: string;
  previewTitle?: string;
  onImageAdd?: (file: File) => Promise<string>;
  hidePreview?: boolean;
  hideToolbar?: boolean;
  paths?: string[];
}

export default function MarkdownInput({ value, onChange, placeholder, className, inputClassName, onKeyDown, onClick, minHeight = '60px', title, previewTitle, onImageAdd, hidePreview = false, hideToolbar = false, paths }: MarkdownInputProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [leftPaneRatio, setLeftPaneRatio] = useState<number>(() => {
    const saved = localStorage.getItem('markdownInputLeftPaneRatio');
    return saved ? parseFloat(saved) : 50;
  });
  const [isDragging, setIsDragging] = useState(false);
  const [selectedImage, setSelectedImage] = useState<{src: string, index: number, images: string[]} | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const expandedTextareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    localStorage.setItem('markdownInputLeftPaneRatio', leftPaneRatio.toString());
  }, [leftPaneRatio]);

  const handleDragStart = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDrag = (e: MouseEvent) => {
    if (!isDragging) return;
    const px = e.clientX;
    const windowWidth = window.innerWidth;
    const ratio = (px / windowWidth) * 100;
    const clampedRatio = Math.max(10, Math.min(90, ratio));
    setLeftPaneRatio(clampedRatio);
  };

  const handleDragEnd = () => {
    setIsDragging(false);
  };

  useEffect(() => {
    if (isDragging) {
      window.addEventListener('mousemove', handleDrag);
      window.addEventListener('mouseup', handleDragEnd);
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'col-resize';
    } else {
      window.removeEventListener('mousemove', handleDrag);
      window.removeEventListener('mouseup', handleDragEnd);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    }
    return () => {
      window.removeEventListener('mousemove', handleDrag);
      window.removeEventListener('mouseup', handleDragEnd);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
  }, [isDragging]);

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      let url = '';
      if (onImageAdd) {
        url = await onImageAdd(file);
      } else {
        url = await uploadMarkdownImageToDrive(file, title, undefined, undefined, paths);
      }
      
      const isImage = file.type.startsWith('image/') || /\.(jpg|jpeg|png|gif|webp|svg)$/i.test(file.name);
      
      const targetRef = isExpanded ? expandedTextareaRef : textareaRef;
      if (targetRef.current) {
        const start = targetRef.current.selectionStart;
        const end = targetRef.current.selectionEnd;
        
        let prefix = '';
        let suffix = '';
        if (start > 0 && value[start - 1] !== '\n') prefix = '\n';
        if (end < value.length && value[end] !== '\n') suffix = '\n';
        
        const markdownInsert = isImage 
          ? `${prefix}![${file.name}](${url})${suffix}` 
          : `${prefix}[📎 ${file.name}](${url})${suffix}`;
        const newValue = value.substring(0, start) + markdownInsert + value.substring(end);
        onChange(newValue);
        
        // Restore cursor focus after state update
        setTimeout(() => {
          if (targetRef.current) {
            targetRef.current.selectionStart = targetRef.current.selectionEnd = start + markdownInsert.length;
            targetRef.current.focus();
          }
        }, 0);
      } else {
        const prefix = value.endsWith('\n') || value === '' ? '' : '\n';
        const markdownInsert = isImage 
          ? `${prefix}![${file.name}](${url})\n`
          : `${prefix}[📎 ${file.name}](${url})\n`;
        onChange(value + markdownInsert);
      }
    } catch (error) {
      console.error('Failed to upload file:', error);
      alert('파일 업로드에 실패했습니다.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    onChange(e.target.value);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      applyStyle('**');
      return;
    }
    
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      applyStyle('*');
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.nativeEvent.isComposing) {
      if (isExpanded) {
        e.preventDefault();
        
        const targetRef = expandedTextareaRef;
        if (targetRef.current) {
          const start = targetRef.current.selectionStart;
          const end = targetRef.current.selectionEnd;
          const newValue = value.substring(0, start) + '\n\n' + value.substring(end);
          onChange(newValue);
          
          setTimeout(() => {
            if (targetRef.current) {
              targetRef.current.selectionStart = targetRef.current.selectionEnd = start + 2;
              targetRef.current.focus();
            }
          }, 0);
        } else {
          onChange(value + '\n\n');
        }
        return;
      }
      // If not expanded, we let it fall through so parent's onKeyDown can handle it (e.g., save on Enter)
    }
    
    if (onKeyDown) {
      onKeyDown(e);
    }
  };

  const applyStyle = (prefix: string, suffix: string = prefix) => {
    const targetRef = isExpanded ? expandedTextareaRef : textareaRef;
    if (!targetRef.current) return;
    
    const start = targetRef.current.selectionStart;
    const end = targetRef.current.selectionEnd;
    const selectedText = value.substring(start, end);
    const textBefore = value.substring(0, start);
    const textAfter = value.substring(end);

    let newValue;
    let newStart;
    let newEnd;

    if (textBefore.endsWith(prefix) && textAfter.startsWith(suffix)) {
      // Unwrap from outside
      newValue = textBefore.slice(0, -prefix.length) + selectedText + textAfter.slice(suffix.length);
      newStart = start - prefix.length;
      newEnd = end - prefix.length;
    } else if (selectedText.startsWith(prefix) && selectedText.endsWith(suffix) && selectedText.length >= prefix.length + suffix.length) {
      // Unwrap from inside
      const innerText = selectedText.slice(prefix.length, -suffix.length);
      newValue = textBefore + innerText + textAfter;
      newStart = start;
      newEnd = start + innerText.length;
    } else {
      // Wrap
      newValue = textBefore + prefix + selectedText + suffix + textAfter;
      newStart = start + prefix.length;
      newEnd = end + prefix.length;
    }

    onChange(newValue);
    
    setTimeout(() => {
      if (targetRef.current) {
        targetRef.current.selectionStart = newStart;
        targetRef.current.selectionEnd = newEnd;
        targetRef.current.focus();
      }
    }, 0);
  };

  return (
    <>
      <div className={`relative flex flex-col group ${className}`}>
        <textarea
          ref={textareaRef}
          value={value}
          onChange={handleTextareaChange}
          onKeyDown={handleKeyDown}
          onClick={onClick}
          placeholder={placeholder}
          className={`w-full bg-transparent border-none outline-none resize-none dark:text-white h-full ${hideToolbar ? 'pr-[40px]' : 'pr-[100px]'} ${inputClassName || (hidePreview ? 'text-base p-4' : 'text-[11px] p-2 pb-10')}`}
          style={{ minHeight }}
        />
        <div className={`absolute right-2 ${hideToolbar ? 'top-1/2 -translate-y-1/2' : 'bottom-2'} flex items-center gap-1`}>
          {!hideToolbar && (
            <div className="flex items-center gap-1 bg-white dark:bg-neutral-800 rounded-lg shadow-sm p-1">
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); applyStyle('**'); }}
                className="p-1.5 bg-neutral-50 dark:bg-neutral-700 shadow-sm sm:shadow rounded-md hover:bg-neutral-100 dark:hover:bg-neutral-600 text-neutral-500 dark:text-neutral-300 transition-colors"
                title="굵게"
              >
                <Bold size={12} />
              </button>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); applyStyle('*'); }}
                className="p-1.5 bg-neutral-50 dark:bg-neutral-700 shadow-sm sm:shadow rounded-md hover:bg-neutral-100 dark:hover:bg-neutral-600 text-neutral-500 dark:text-neutral-300 transition-colors"
                title="기울임꼴"
              >
                <Italic size={12} />
              </button>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}
                disabled={isUploading}
                className="p-1.5 bg-neutral-50 dark:bg-neutral-700 shadow-sm sm:shadow rounded-md hover:bg-neutral-100 dark:hover:bg-neutral-600 text-neutral-500 dark:text-neutral-300 disabled:opacity-50 transition-colors"
                title="파일/사진 첨부"
              >
                {isUploading ? <Loader2 size={12} className="animate-spin" /> : <Paperclip size={12} />}
              </button>
            </div>
          )}
          {!hidePreview && (
            <div className="flex items-center gap-1 bg-white dark:bg-neutral-800 rounded-lg shadow-sm p-1">
              <button
                type="button"
                onClick={(e) => { 
                  e.stopPropagation(); 
                  setIsExpanded(true); 
                }}
                className="p-1.5 bg-neutral-50 dark:bg-neutral-700 shadow-sm sm:shadow rounded-md hover:bg-neutral-100 dark:hover:bg-neutral-600 text-neutral-500 dark:text-neutral-300 transition-colors"
                title="크게 보기 및 상세 편집"
              >
                <Maximize2 size={12} />
              </button>
            </div>
          )}
        </div>
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileUpload}
          accept="*/*"
          className="hidden"
        />
      </div>

      <AnimatePresence>
        {isExpanded && (
          <div className="fixed inset-0 z-[200] flex flex-col bg-neutral-100 dark:bg-neutral-900 overflow-hidden" onClick={e => e.stopPropagation()}>
            <motion.div 
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              className="flex-1 flex flex-col w-full h-full bg-white dark:bg-neutral-900"
            >
              <div className="flex h-14 items-center justify-between px-4 sm:px-6 border-b border-neutral-200 dark:border-neutral-800">
                <h2 className="text-lg font-bold text-neutral-900 dark:text-white flex items-center gap-2">
                  글쓰기
                  {isUploading && <Loader2 size={16} className="animate-spin text-blue-500" />}
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => applyStyle('**')}
                    className="p-1.5 bg-neutral-100 dark:bg-neutral-800 rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 transition-colors"
                    title="굵게"
                  >
                    <Bold size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyStyle('*')}
                    className="p-1.5 bg-neutral-100 dark:bg-neutral-800 rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 transition-colors"
                    title="기울임꼴"
                  >
                    <Italic size={16} />
                  </button>
                  <div className="w-px h-6 bg-neutral-300 dark:bg-neutral-700 mx-1"></div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading}
                    className="flex items-center gap-2 px-3 py-1.5 bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors text-sm font-bold disabled:opacity-50"
                  >
                    <Paperclip size={16} />
                    <span className="hidden sm:inline">파일/사진 첨부</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsExpanded(false)}
                    className="flex items-center gap-2 px-4 py-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm font-bold"
                  >
                    완료
                  </button>
                </div>
              </div>
              <div 
                className="flex-1 flex flex-col md:flex-row overflow-hidden"
                style={{ '--left-pane-ratio': `${leftPaneRatio}%` } as React.CSSProperties}
              >
                <div className="flex-1 md:flex-none md:basis-[var(--left-pane-ratio)] border-b md:border-b-0 md:border-r border-neutral-200 dark:border-neutral-800 flex flex-col h-1/2 md:h-auto">
                  <div className="px-4 py-2 bg-neutral-50 dark:bg-neutral-800/50 border-b border-neutral-200 dark:border-neutral-800 text-xs font-bold text-neutral-500 dark:text-neutral-400">
                    내용
                  </div>
                  <textarea
                    ref={expandedTextareaRef}
                    value={value}
                    onChange={handleTextareaChange}
                    onKeyDown={handleKeyDown}
                    className="flex-1 w-full p-4 bg-transparent border-none outline-none resize-none dark:text-white overflow-y-auto text-sm sm:text-base whitespace-pre-wrap"
                    placeholder="내용을 입력하세요."
                  />
                </div>

                {/* Drag Handle */}
                <div 
                  onMouseDown={handleDragStart}
                  className="hidden md:flex w-2 relative -ml-1 -mr-1 z-10 cursor-col-resize hover:bg-blue-500/50 justify-center items-center transition-colors group"
                >
                  <div className="w-1 h-8 bg-neutral-300 dark:bg-neutral-600 rounded-full group-hover:bg-blue-500 group-hover:scale-y-150 transition-all flex items-center justify-center">
                    <ArrowLeftRight size={10} className="text-white opacity-0 group-hover:opacity-100 transition-opacity absolute" />
                  </div>
                </div>

                <div className="flex-1 lg:flex-1 flex flex-col h-1/2 md:h-auto bg-neutral-100 dark:bg-neutral-950 min-w-0">
                  <div className="px-4 py-2 bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 text-xs font-bold text-neutral-500 dark:text-neutral-400 shrink-0">
                    미리보기
                  </div>
                  <div className="flex-1 p-6 overflow-auto custom-scrollbar flex justify-center items-start">
                    <div 
                      className="w-full bg-white dark:bg-neutral-900 rounded-2xl shadow-xl border border-neutral-200 dark:border-neutral-800 h-fit overflow-hidden flex flex-col transition-all duration-300"
                    >
                      {previewTitle && (
                        <div className="p-4 sm:p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between shrink-0">
                          <h3 className="text-lg font-bold text-neutral-900 dark:text-white break-all">
                            {previewTitle}
                          </h3>
                        </div>
                      )}
                      <div className="p-4 sm:p-6">
                        <div className="prose dark:prose-invert max-w-none prose-sm sm:prose-base prose-img:rounded-xl prose-img:border prose-img:border-neutral-200 dark:prose-img:border-neutral-800">
                          <Markdown 
                            remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkBreaks]}
                            components={{
                              img: ({node, ...props}) => props.src ? (
                                <img 
                                  {...props} 
                                  src={props.src} 
                                  referrerPolicy="no-referrer" 
                                  className="cursor-pointer hover:opacity-90 transition-opacity"
                                  onClick={(e) => {
                                    const markdownContainer = e.currentTarget.closest('.prose');
                                    const allImages = Array.from(markdownContainer?.querySelectorAll('img') || []).map(img => img.src);
                                    const src = props.src || '';
                                    const index = allImages.indexOf(src);
                                    setSelectedImage({
                                      src,
                                      index: Math.max(0, index),
                                      images: allImages.length > 0 ? allImages : [src]
                                    });
                                  }}
                                />
                              ) : null,
                              a: ({node, ...props}) => (
                                <a 
                                  {...props} 
                                  target="_blank" 
                                  rel="noopener noreferrer" 
                                  className="text-gray-500 dark:text-gray-400 font-bold no-underline hover:text-black dark:hover:text-white"
                                />
                              )
                            }}
                          >
                            {escapeMarkdownLists(value) || '*내용이 없습니다.*'}
                          </Markdown>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Target Image Modal */}
      <AnimatePresence>
        {selectedImage && (
          <ImageViewerModal
            selectedImage={selectedImage}
            onClose={() => setSelectedImage(null)}
            onNavigate={(newIndex) => {
              setSelectedImage(prev => prev ? {
                ...prev,
                index: newIndex,
                src: prev.images[newIndex]
              } : null);
            }}
          />
        )}
      </AnimatePresence>
    </>
  );
}

