import React, { useRef, useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Printer, Loader2, Minus, Plus, MousePointerClick, Columns, Rows, RotateCcw, GripVertical, CheckSquare, Square, ChevronRight } from 'lucide-react';
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Task, UserProfile } from '../types';
import { format } from 'date-fns';
import { formatPhoneNumber } from '../lib/utils';
import { getTaskContentLabel, isOtherTaskContent } from '../utils/taskContentUtils';
import { useData } from '../contexts/DataContext';
import { getTestAccountUids, canSeeTestRecord, isTestRecord } from '../utils/testAccount';

interface AgencyReceiptLedgerModalProps {
  isOpen: boolean;
  onClose: () => void;
  tasks: Task[];
  profile: UserProfile;
  initialSelectedTaskId?: string;
}

const SortableTaskCard = ({ task, onRemove }: { task: Task, onRemove: () => void }) => {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: task.id as string });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  return (
    <div ref={setNodeRef} style={style} className="flex items-center gap-3 bg-white dark:bg-neutral-800 p-3 rounded-xl border border-neutral-200 dark:border-neutral-700 shadow-sm relative z-50">
      <div {...attributes} {...listeners} className="cursor-grab p-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200">
        <GripVertical size={16} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-bold text-sm text-neutral-900 dark:text-white truncate">{task.customerName}</p>
        <p className="text-xs text-neutral-500 truncate">{getTaskContentLabel(task.taskContent, task.customTaskContent)}</p>
      </div>
      <button onClick={onRemove} className="p-1.5 text-neutral-400 hover:text-red-500 transition-colors">
        <X size={16} />
      </button>
    </div>
  );
};

export default function AgencyReceiptLedgerModal({ isOpen, onClose, tasks, profile, initialSelectedTaskId }: AgencyReceiptLedgerModalProps) {
  const { allUsers } = useData();
  const testAccountUids = useMemo(() => getTestAccountUids(allUsers), [allUsers]);
  const tableRef = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [fontSize, setFontSize] = useState<number>(12);
  
  // Resizing states
  const [colWidths, setColWidths] = useState<number[]>([
    4.5,   // 일련번호 (0)
    8.5,   // 연월일 (1)
    9.5,   // 외국인 성명 (2)
    9.5,   // 외국인 생년월일 (3)
    15.0,  // 외국인 주소 (4)
    11.0,  // 외국인 전화번호 (5)
    8.0,   // 대행기관 성명 (6)
    8.0,   // 대행기관 생년월일 (7)
    11.0,  // 대행업무 내용 (8)
    7.0,   // 수수료 (9)
    8.0,   // 처리결과 (10)
  ]);
  const [rowHeights, setRowHeights] = useState<number[]>([]);
  const [paddingLeft, setPaddingLeft] = useState<number>(15); // in mm
  const [paddingRight, setPaddingRight] = useState<number>(15); // in mm
  const [isBottomFixed, setIsBottomFixed] = useState<boolean>(false);
  const [selectMode, setSelectMode] = useState<boolean>(false);
  const [selection, setSelection] = useState<{ startRow: number; startCol: number; endRow: number; endCol: number } | null>(null);
  const [isSelecting, setIsSelecting] = useState<boolean>(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const availableTasks = useMemo(
    () =>
      tasks.filter(
        t =>
          !t.isDeleted &&
          ['contract', 'preparation', 'submission', 'supplement', 'completion'].includes(t.status || 'consultation') &&
          canSeeTestRecord(t as any, testAccountUids, profile)
      ),
    [tasks, testAccountUids, profile]
  );
  const selectedTasks = selectedTaskIds.map(id => availableTasks.find(t => t.id === id)).filter(Boolean) as Task[];
  const exportableSelectedTasks = selectedTasks.filter(t => !isTestRecord(t as any, testAccountUids));

  const handleNext = () => {
    const initializedRows = exportableSelectedTasks.map((t, idx) => ({
      serialNo: String(idx + 1).padStart(2, '0'),
      date: format(new Date(), 'yyyy. MM. dd.'),
      foreignerName: t.customerName || '',
      foreignerBirthDate: t.customerBirthDate || '',
      foreignerAddress: t.customerAddress || t.personalDetails?.address || '',
      foreignerPhone: formatPhoneNumber(t.customerContact || ''),
      agencyName: profile.displayName || '',
      agencyBirthDate: profile.birthDate || '',
      taskContent: isOtherTaskContent(t.taskContent)
        ? (t.customTaskContent || '').trim()
        : (t.taskContent ? t.taskContent.replace(/\([^)]*\)/g, '').replace(/\[[^\]]*\]/g, '').replace(/[^가-힣\s]/g, '').replace(/\s+/g, ' ').trim() : ''),
      fee: '',
      result: ''
    }));
    
    const emptySlots = 10 - initializedRows.length;
    const emptyRows = Array(Math.max(0, emptySlots)).fill(null).map(() => ({
      serialNo: '', date: '', foreignerName: '', foreignerBirthDate: '', foreignerAddress: '', foreignerPhone: '', agencyName: '', agencyBirthDate: '', taskContent: '', fee: '', result: ''
    }));
    
    const initialRows = [...initializedRows, ...emptyRows];
    setRows(initialRows);
    setRowHeights(initialRows.map(() => 40));
    setPaddingLeft(15);
    setPaddingRight(15);
    setIsBottomFixed(false);
    setSelectMode(false);
    setSelection(null);
    setIsSelecting(false);
    setStep(2);
  };

  useEffect(() => {
    if (isOpen) {
      if (initialSelectedTaskId && availableTasks.some(t => t.id === initialSelectedTaskId)) {
        setSelectedTaskIds([initialSelectedTaskId]);
      } else {
        setSelectedTaskIds([]);
      }
      setStep(1);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    const handleGlobalMouseUp = () => {
      setIsSelecting(false);
    };
    window.addEventListener('mouseup', handleGlobalMouseUp);
    return () => {
      window.removeEventListener('mouseup', handleGlobalMouseUp);
    };
  }, []);

  const equalizeSelectedWidths = () => {
    if (!selection) return;
    const minCol = Math.min(selection.startCol, selection.endCol);
    const maxCol = Math.max(selection.startCol, selection.endCol);
    const numCols = maxCol - minCol + 1;
    if (numCols <= 1) return;

    let totalWidth = 0;
    for (let c = minCol; c <= maxCol; c++) {
      totalWidth += colWidths[c];
    }

    const equalWidth = totalWidth / numCols;

    setColWidths(prev => {
      const updated = [...prev];
      for (let c = minCol; c <= maxCol; c++) {
        updated[c] = parseFloat(equalWidth.toFixed(2));
      }
      return updated;
    });
  };

  const equalizeSelectedHeights = () => {
    if (!selection) return;
    const minRow = Math.min(selection.startRow, selection.endRow);
    const maxRow = Math.max(selection.startRow, selection.endRow);
    const numRows = maxRow - minRow + 1;
    if (numRows <= 1) return;

    let totalHeight = 0;
    for (let r = minRow; r <= maxRow; r++) {
      totalHeight += rowHeights[r] || 40;
    }

    const equalHeight = totalHeight / numRows;

    setRowHeights(prev => {
      const updated = [...prev];
      for (let r = minRow; r <= maxRow; r++) {
        updated[r] = Math.max(25, Math.round(equalHeight));
      }
      return updated;
    });
  };

  const resetColWidths = () => {
    setColWidths([
      4.5,   // 일련번호 (0)
      8.5,   // 연월일 (1)
      9.5,   // 외국인 성명 (2)
      9.5,   // 외국인 생년월일 (3)
      15.0,  // 외국인 주소 (4)
      11.0,  // 외국인 전화번호 (5)
      8.0,   // 대행기관 성명 (6)
      8.0,   // 대행기관 생년월일 (7)
      11.0,  // 대행업무 내용 (8)
      7.0,   // 수수료 (9)
      8.0,   // 처리결과 (10)
    ]);
  };

  const resetRowHeight = (idx: number) => {
    setRowHeights(prev => {
      const updated = [...prev];
      updated[idx] = 40;
      return updated;
    });
  };

  const resetPaddings = () => {
    setPaddingLeft(15);
    setPaddingRight(15);
  };

  const resetAllSizes = () => {
    resetColWidths();
    if (rows.length > 0) {
      setRowHeights(rows.map(() => 40));
    }
    resetPaddings();
  };

  const isCellSelected = (rIdx: number, cIdx: number) => {
    if (!selection) return false;
    const minRow = Math.min(selection.startRow, selection.endRow);
    const maxRow = Math.max(selection.startRow, selection.endRow);
    const minCol = Math.min(selection.startCol, selection.endCol);
    const maxCol = Math.max(selection.startCol, selection.endCol);
    return rIdx >= minRow && rIdx <= maxRow && cIdx >= minCol && cIdx <= maxCol;
  };

  const handleCellMouseDown = (e: React.MouseEvent, rIdx: number, cIdx: number) => {
    setIsSelecting(true);
    setSelection({
      startRow: rIdx,
      startCol: cIdx,
      endRow: rIdx,
      endCol: cIdx
    });
  };

  const handleCellMouseEnter = (rIdx: number, cIdx: number) => {
    if (isSelecting && selection) {
      setSelection(prev => prev ? {
        ...prev,
        endRow: rIdx,
        endCol: cIdx
      } : null);
    }
  };

  const handleMouseDownCol = (e: React.MouseEvent, index: number) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidthLeft = colWidths[index];
    const startWidthRight = colWidths[index + 1];

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!tableRef.current) return;
      const tableEl = tableRef.current.querySelector('table');
      const tableWidth = tableEl ? tableEl.getBoundingClientRect().width : 1000;
      const deltaX = moveEvent.clientX - startX;
      const deltaPercent = (deltaX / tableWidth) * 100;

      if (startWidthLeft + deltaPercent > 2 && startWidthRight - deltaPercent > 2) {
        setColWidths(prev => {
          const newWidths = [...prev];
          newWidths[index] = startWidthLeft + deltaPercent;
          newWidths[index + 1] = startWidthRight - deltaPercent;
          return newWidths;
        });
      }
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const handleMouseDownLeftOuter = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startPadding = paddingLeft;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!tableRef.current) return;
      const rect = tableRef.current.getBoundingClientRect();
      const wrapperWidthPx = rect.width;
      const pxToMm = 297 / wrapperWidthPx;
      const deltaX = moveEvent.clientX - startX;
      const deltaMm = deltaX * pxToMm;

      const newPaddingValue = Math.max(5, Math.min(100, startPadding + deltaMm));
      const maxPaddingValue = (297 - 50) / 2; // 최소 너비 50mm 확보
      if (newPaddingValue < maxPaddingValue) {
        setPaddingLeft(newPaddingValue);
        setPaddingRight(newPaddingValue);
      }
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const handleMouseDownRightOuter = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startPadding = paddingRight;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!tableRef.current) return;
      const rect = tableRef.current.getBoundingClientRect();
      const wrapperWidthPx = rect.width;
      const pxToMm = 297 / wrapperWidthPx;
      const deltaX = moveEvent.clientX - startX;
      const deltaMm = deltaX * pxToMm;

      const newPaddingValue = Math.max(5, Math.min(100, startPadding - deltaMm));
      const maxPaddingValue = (297 - 50) / 2; // 최소 너비 50mm 확보
      if (newPaddingValue < maxPaddingValue) {
        setPaddingLeft(newPaddingValue);
        setPaddingRight(newPaddingValue);
      }
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const handleMouseDownRow = (e: React.MouseEvent, index: number) => {
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const startHeight = rowHeights[index] || 40;
    
    const lastRowIndex = rowHeights.length - 1;
    const startLastRowHeight = rowHeights[lastRowIndex] || 40;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaY = moveEvent.clientY - startY;
      setRowHeights(prev => {
        const newHeights = [...prev];
        if (isBottomFixed && index < lastRowIndex) {
          const potentialNewHeight = Math.max(25, startHeight + deltaY);
          const actualDeltaY = potentialNewHeight - startHeight;
          const potentialLastRowHeight = Math.max(25, startLastRowHeight - actualDeltaY);
          const finalActualDeltaY = startLastRowHeight - potentialLastRowHeight;
          
          newHeights[index] = startHeight + finalActualDeltaY;
          newHeights[lastRowIndex] = potentialLastRowHeight;
        } else {
          newHeights[index] = Math.max(25, startHeight + deltaY);
        }
        return newHeights;
      });
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const handleMouseDownBottomOuter = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const lastRowIndex = rows.length - 1;
    const startHeight = rowHeights[lastRowIndex] || 40;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaY = moveEvent.clientY - startY;
      setRowHeights(prev => {
        const newHeights = [...prev];
        newHeights[lastRowIndex] = Math.max(25, startHeight + deltaY);
        return newHeights;
      });
      setIsBottomFixed(true);
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const handlePrint = () => {
    if (!tableRef.current) return;
    
    // For contentEditable, innerHTML directly contains the text.
    const printContent = tableRef.current.innerHTML;
    const windowPrint = window.open('', '', 'width=1120,height=800');
    if (!windowPrint) return;
    
    windowPrint.document.write(`
      <html>
        <head>
          <title>출입국민원 대행 접수대장</title>
          <style>
            body { font-family: sans-serif; margin: 0; padding: 20px; }
            #receipt-ledger-wrapper {
              width: 297mm;
              min-height: 210mm;
              padding: 15mm ${paddingRight}mm 15mm ${paddingLeft}mm;
              box-sizing: border-box;
              color: black;
              background-color: white;
            }
            table { width: 100%; border-collapse: collapse; text-align: center; border: 2px solid black; table-layout: fixed; }
            th, td { border: 1px solid black; position: relative; }
            th { padding: 8px 4px; font-weight: normal; word-break: break-all; font-size: 13px; }
            td { padding: 0; vertical-align: middle; }
            .editable-cell { width: 100%; text-align: center; padding: 8px 4px; box-sizing: border-box; font-size: ${fontSize}px; white-space: pre-wrap; word-break: break-word; outline: none; }
            h1 { text-align: center; font-size: 24px; margin-bottom: 30px; font-family: "Batang", "Gungsuh", serif; text-decoration: underline; text-underline-offset: 4px; letter-spacing: 2px; }
            .resizer { display: none !important; }
            @media print {
              @page { size: A4 landscape; margin: 0; }
              body { padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
              #receipt-ledger-wrapper { width: 297mm !important; min-height: 210mm !important; margin: 0; padding: 15mm ${paddingRight}mm 15mm ${paddingLeft}mm !important; }
              table { width: 100% !important; margin: 0 auto; }
              .editable-cell { border: none !important; }
            }
          </style>
        </head>
        <body>
          <div id="receipt-ledger-wrapper">
            ${printContent}
          </div>
          <script>
            window.print();
            window.onafterprint = function() { window.close(); }
          </script>
        </body>
      </html>
    `);
    windowPrint.document.close();
  };

  const handleRowChange = (index: number, field: string, value: string) => {
    const newRows = [...rows];
    newRows[index] = { ...newRows[index], [field]: value };
    setRows(newRows);
  };

  const thStyle: React.CSSProperties = {
    border: '1px solid black',
    padding: '8px 4px',
    fontWeight: 'normal',
    wordBreak: 'break-all',
    fontSize: '13px',
    backgroundColor: '#fff',
    userSelect: 'none',
    position: 'relative'
  };

  const tdStyle: React.CSSProperties = {
    border: '1px solid black',
    padding: '0',
    backgroundColor: '#fff',
    verticalAlign: 'middle',
    position: 'relative'
  };

  const cellStyle: React.CSSProperties = {
    width: '100%',
    outline: 'none',
    padding: '8px 6px',
    boxSizing: 'border-box',
    fontSize: `${fontSize}px`,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
    overflowWrap: 'anywhere',
    textAlign: 'center'
  };

  const ResizerCol = ({ index }: { index: number }) => {
    const [isHovered, setIsHovered] = useState(false);
    return (
      <div
        className="resizer"
        onMouseDown={(e) => handleMouseDownCol(e, index)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          resetColWidths();
        }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        style={{
          position: 'absolute',
          top: 0,
          right: -4,
          width: 8,
          bottom: 0,
          cursor: 'col-resize',
          zIndex: 50,
          backgroundColor: 'transparent',
          display: 'flex',
          justifyContent: 'center'
        }}
        title="열 너비 조절"
      >
        <div 
          style={{
            width: '2px',
            height: '100%',
            backgroundColor: isHovered ? '#1d4ed8' : 'rgba(59, 130, 246, 0.25)', // Faint blue line always visible on screen
            transition: 'background-color 0.15s ease'
          }}
        />
      </div>
    );
  };

  const ResizerLeftOuter = () => {
    const [isHovered, setIsHovered] = useState(false);
    return (
      <div
        className="resizer"
        onMouseDown={handleMouseDownLeftOuter}
        onDoubleClick={(e) => {
          e.stopPropagation();
          resetPaddings();
        }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        style={{
          position: 'absolute',
          top: 0,
          left: -4,
          width: 8,
          bottom: 0,
          cursor: 'col-resize',
          zIndex: 50,
          backgroundColor: 'transparent',
          display: 'flex',
          justifyContent: 'center'
        }}
        title="표 왼쪽 테두리 위치 조절"
      >
        <div 
          style={{
            width: '2px',
            height: '100%',
            backgroundColor: isHovered ? '#dc2626' : 'rgba(239, 68, 68, 0.45)', // Distinct red line on the outer left edge
            transition: 'background-color 0.15s ease'
          }}
        />
      </div>
    );
  };

  const ResizerRightOuter = () => {
    const [isHovered, setIsHovered] = useState(false);
    return (
      <div
        className="resizer"
        onMouseDown={handleMouseDownRightOuter}
        onDoubleClick={(e) => {
          e.stopPropagation();
          resetPaddings();
        }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        style={{
          position: 'absolute',
          top: 0,
          right: -4,
          width: 8,
          bottom: 0,
          cursor: 'col-resize',
          zIndex: 50,
          backgroundColor: 'transparent',
          display: 'flex',
          justifyContent: 'center'
        }}
        title="표 오른쪽 테두리 위치 조절"
      >
        <div 
          style={{
            width: '2px',
            height: '100%',
            backgroundColor: isHovered ? '#dc2626' : 'rgba(239, 68, 68, 0.45)', // Distinct red line on the outer right edge
            transition: 'background-color 0.15s ease'
          }}
        />
      </div>
    );
  };

  const ResizerBottomOuter = () => {
    const [isHovered, setIsHovered] = useState(false);
    return (
      <div
        className="resizer"
        contentEditable={false}
        suppressContentEditableWarning
        onMouseDown={handleMouseDownBottomOuter}
        onDoubleClick={(e) => {
          e.stopPropagation();
          resetRowHeight(rows.length - 1);
        }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        style={{
          position: 'absolute',
          bottom: -4,
          left: 0,
          right: 0,
          height: 8,
          cursor: 'row-resize',
          zIndex: 51,
          backgroundColor: 'transparent',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center'
        }}
        title="표 아래 맨 끝 테두리 위치 조절"
      >
        <div 
          style={{
            height: '2px',
            width: '100%',
            backgroundColor: isHovered ? '#dc2626' : 'rgba(239, 68, 68, 0.45)', // Distinct red line on bottom outer edge
            transition: 'background-color 0.15s ease'
          }}
        />
      </div>
    );
  };

  const ResizerRow = ({ index }: { index: number }) => {
    const [isHovered, setIsHovered] = useState(false);
    return (
      <div
        className="resizer"
        contentEditable={false}
        suppressContentEditableWarning
        onMouseDown={(e) => handleMouseDownRow(e, index)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          resetRowHeight(index);
        }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        style={{
          position: 'absolute',
          bottom: -4,
          left: 0,
          right: 0,
          height: 8,
          cursor: 'row-resize',
          zIndex: 50,
          backgroundColor: 'transparent',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center'
        }}
        title="행 높이 조절"
      >
        <div 
          style={{
            height: '2px',
            width: '100%',
            backgroundColor: isHovered ? '#1d4ed8' : 'rgba(59, 130, 246, 0.25)', // Faint blue line always visible on screen
            transition: 'background-color 0.15s ease'
          }}
        />
      </div>
    );
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 sm:p-6 pb-20">
        <motion.div
           initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          className="relative z-10 bg-neutral-50 dark:bg-neutral-900 w-full max-w-[1400px] h-[90vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-neutral-200 dark:border-neutral-800"
        >
          {/* Header */}
          <div className="bg-white dark:bg-neutral-900 px-6 py-4 flex flex-col sm:flex-row items-start sm:items-center justify-between border-b border-neutral-200 dark:border-neutral-800 shrink-0 gap-4">
            <div>
              <h2 className="text-xl font-bold flex items-center gap-2">
                출입국민원 대행 접수대장 작성
              </h2>
            </div>
            {step === 2 && (
            <div className="flex flex-col sm:flex-row items-center gap-4 w-full sm:w-auto overflow-x-auto pb-2 sm:pb-0">
              {/* Cell Selection & Equalization Control */}
              <div className="flex items-center gap-2 bg-neutral-100 dark:bg-neutral-800 rounded-lg p-1 shrink-0 mr-2">
                <button
                  onClick={() => setSelectMode(prev => {
                    if (prev) setSelection(null);
                    return !prev;
                  })}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-bold transition-all flex items-center gap-1 ${
                    selectMode 
                      ? 'bg-blue-600 text-white shadow-sm' 
                      : 'hover:bg-white dark:hover:bg-neutral-700 text-neutral-600 dark:text-neutral-300'
                  }`}
                  title="마우스 드래그로 여러 셀을 동시에 선택하여 크기를 같게 조절할 수 있습니다."
                >
                  <MousePointerClick size={14} />
                  <span>셀 선택 {selectMode ? 'ON' : 'OFF'}</span>
                </button>

                {selection && (
                  <>
                    <button
                      onClick={equalizeSelectedWidths}
                      className="p-1.5 hover:bg-white dark:hover:bg-neutral-700 rounded-md transition-colors text-xs font-bold text-neutral-700 dark:text-neutral-200 flex items-center gap-1"
                      title="선택한 셀들의 너비를 같게 정렬합니다."
                    >
                      <Columns size={14} />
                      <span>너비 같게</span>
                    </button>
                    <button
                      onClick={equalizeSelectedHeights}
                      className="p-1.5 hover:bg-white dark:hover:bg-neutral-700 rounded-md transition-colors text-xs font-bold text-neutral-700 dark:text-neutral-200 flex items-center gap-1"
                      title="선택한 셀들의 높이를 같게 정렬합니다."
                    >
                      <Rows size={14} />
                      <span>높이 같게</span>
                    </button>
                    <button
                      onClick={() => setSelection(null)}
                      className="p-1.5 hover:bg-red-50 dark:hover:bg-red-950 text-red-600 rounded-md transition-colors"
                      title="선택 영역 초기화"
                    >
                      <X size={14} />
                    </button>
                  </>
                )}
                
                <span className="w-px h-4 bg-neutral-300 dark:bg-neutral-700 mx-1" />
                
                <button
                  onClick={resetAllSizes}
                  className="px-2.5 py-1.5 hover:bg-white dark:hover:bg-neutral-700 rounded-md transition-colors text-xs font-bold text-neutral-700 dark:text-neutral-200 flex items-center gap-1"
                  title="모든 열 너비, 행 높이 및 여백을 기본 원래 크기로 초기화합니다."
                >
                  <RotateCcw size={14} />
                  <span>원래 크기로</span>
                </button>
              </div>

              {/* Font Size Control */}
              <div className="flex items-center gap-2 bg-neutral-100 dark:bg-neutral-800 rounded-lg p-1 shrink-0 mr-2">
                <span className="text-xs font-bold px-1.5 text-neutral-500">글자 크기</span>
                <button 
                  onClick={() => setFontSize(prev => Math.max(8, prev - 1))}
                  className="p-1.5 hover:bg-white dark:hover:bg-neutral-700 rounded-md transition-colors"
                  title="폰트 축소"
                >
                  <Minus size={16} />
                </button>
                <span className="text-sm font-medium w-8 text-center">{fontSize}px</span>
                <button 
                  onClick={() => setFontSize(prev => Math.min(24, prev + 1))}
                  className="p-1.5 hover:bg-white dark:hover:bg-neutral-700 rounded-md transition-colors"
                  title="폰트 확대"
                >
                  <Plus size={16} />
                </button>
              </div>

              <button
                onClick={handlePrint}
                className="w-full sm:w-auto px-4 py-2 bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700 transition-colors flex items-center justify-center gap-2 shrink-0"
              >
                <Printer size={18} />
                미리보기
              </button>
              <button
                onClick={() => setStep(1)}
                className="w-full sm:w-auto px-4 py-2 border border-neutral-300 dark:border-neutral-600 text-neutral-700 dark:text-neutral-200 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors shrink-0"
              >
                이전
              </button>
              <button
                onClick={onClose}
                className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 transition-colors rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0"
              >
                <X size={24} />
              </button>
            </div>
            )}
            {step === 1 && (
            <div className="flex items-center gap-2">
              <button
                onClick={handleNext}
                disabled={exportableSelectedTasks.length === 0}
                className="px-6 py-2 bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700 disabled:opacity-50 transition-colors flex items-center gap-2"
              >
                다음 <ChevronRight size={18} />
              </button>
              <button
                onClick={onClose}
                className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 transition-colors rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0"
              >
                <X size={24} />
              </button>
            </div>
            )}
          </div>

           {/* Content */}
          <div className="overflow-auto flex-1 flex flex-col md:flex-row bg-neutral-50 dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800">
            {step === 1 ? (
              <>
                <div className="w-full md:w-1/2 border-r border-neutral-200 dark:border-neutral-800 flex flex-col h-full bg-white dark:bg-neutral-900 overflow-hidden">
                  <div className="p-4 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/50">
                    <h3 className="font-bold text-neutral-900 dark:text-white flex items-center gap-2">선택 가능한 업무 (계약 단계 이상)</h3>
                    <p className="text-sm text-neutral-500 mt-1">대장에 포함할 업무를 선택해주세요.</p>
                  </div>
                  <div className="flex-1 overflow-auto p-4 space-y-2">
                    {availableTasks.map(t => (
                      <div 
                        key={t.id} 
                        onClick={() => setSelectedTaskIds(prev => prev.includes(t.id as string) ? prev.filter(id => id !== t.id) : [...prev, t.id as string])}
                        className="flex items-center gap-3 p-3 rounded-xl border border-neutral-200 dark:border-neutral-700 hover:border-blue-500 cursor-pointer transition-colors"
                      >
                        {selectedTaskIds.includes(t.id as string) ? (
                          <CheckSquare size={20} className="text-blue-500" />
                        ) : (
                          <Square size={20} className="text-neutral-400" />
                        )}
                        <div>
                          <p className="font-bold text-sm text-neutral-900 dark:text-white">{t.customerName} <span className="font-normal text-xs text-neutral-500">| {t.status}</span></p>
                          <p className="text-xs text-neutral-600 dark:text-neutral-400">{getTaskContentLabel(t.taskContent, t.customTaskContent)}</p>
                        </div>
                      </div>
                    ))}
                    {availableTasks.length === 0 && (
                      <div className="text-center p-8 text-neutral-500">조건을 만족하는 업무가 없습니다.</div>
                    )}
                  </div>
                </div>
                <div className="w-full md:w-1/2 flex flex-col h-full bg-neutral-50 dark:bg-neutral-900 overflow-hidden">
                  <div className="p-4 border-b border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900">
                    <h3 className="font-bold text-neutral-900 dark:text-white flex items-center gap-2">작성 대상 업무 ({exportableSelectedTasks.length}건)</h3>
                    <p className="text-sm text-neutral-500 mt-1">드래그하여 순서를 변경할 수 있습니다. 위에서부터 차례로 일련번호가 부여됩니다.</p>
                  </div>
                  <div className="flex-1 overflow-auto p-4 space-y-2">
                    <DndContext 
                      sensors={sensors}
                      collisionDetection={closestCenter}
                      onDragEnd={(event) => {
                        const { active, over } = event;
                        if (active.id !== over?.id) {
                          setSelectedTaskIds((items) => {
                            const oldIndex = items.indexOf(active.id as string);
                            const newIndex = items.indexOf(over!.id as string);
                            return arrayMove(items, oldIndex, newIndex);
                          });
                        }
                      }}
                    >
                      <SortableContext items={selectedTaskIds} strategy={verticalListSortingStrategy}>
                        {selectedTasks.map(t => (
                          <SortableTaskCard key={t.id} task={t} onRemove={() => setSelectedTaskIds(prev => prev.filter(id => id !== t.id))} />
                        ))}
                      </SortableContext>
                    </DndContext>
                    {selectedTasks.length === 0 && (
                      <div className="text-center p-8 text-neutral-500">선택된 업무가 없습니다.</div>
                    )}
                  </div>
                </div>
              </>
            ) : (
            <div className="overflow-auto flex-1 flex justify-center w-full p-4 md:p-8">
            {/* A4 Landscape wrapper */}
            <div 
              ref={tableRef}
              id="receipt-ledger-wrapper"
              className="bg-white mx-auto shadow-sm" 
              style={{ width: '297mm', minHeight: '210mm', padding: `15mm ${paddingRight}mm 15mm ${paddingLeft}mm`, boxSizing: 'border-box', color: 'black' }}
            >
              <h1 className="text-center text-2xl mb-8 font-serif underline decoration-[1.5px] underline-offset-4 tracking-widest text-black" style={{ fontFamily: '"Batang", "Gungsuh", serif' }}>
                출입국민원 대행 접수대장
              </h1>
              
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'center', border: '2px solid black', tableLayout: 'fixed' }}>
                <colgroup>
                  {colWidths.map((w, i) => (
                    <col key={i} style={{ width: `${w}%` }} />
                  ))}
                </colgroup>
                <thead>
                  {/* Hidden sizing row to enforce precise column widths under table-layout: fixed */}
                  <tr style={{ height: 0, border: 'none' }}>
                    {colWidths.map((w, i) => (
                      <th key={i} style={{ width: `${w}%`, height: 0, padding: 0, border: 'none', margin: 0, lineHeight: 0 }} />
                    ))}
                  </tr>
                  <tr>
                    <th rowSpan={2} style={thStyle}>
                      <ResizerLeftOuter />
                      일련<br/>번호
                      <ResizerCol index={0} />
                    </th>
                    <th rowSpan={2} style={thStyle}>
                      연 월 일
                      <ResizerCol index={1} />
                    </th>
                    <th colSpan={4} style={thStyle}>신 청 (의 뢰)  외 국 인</th>
                    <th colSpan={2} style={thStyle}>대 행 기 관</th>
                    <th rowSpan={2} style={thStyle}>
                      대행업무<br/>내용
                      <ResizerCol index={8} />
                    </th>
                    <th rowSpan={2} style={thStyle}>
                      수수료
                      <ResizerCol index={9} />
                    </th>
                    <th rowSpan={2} style={thStyle}>
                      처리<br/>결과
                      <ResizerRightOuter />
                    </th>
                  </tr>
                  <tr>
                    <th style={thStyle}>
                      성명
                      <ResizerCol index={2} />
                    </th>
                    <th style={thStyle}>
                      생년월일
                      <ResizerCol index={3} />
                    </th>
                    <th style={thStyle}>
                      주 소
                      <ResizerCol index={4} />
                    </th>
                    <th style={thStyle}>
                      전화번호
                      <ResizerCol index={5} />
                    </th>
                    <th style={thStyle}>
                      성명
                      <ResizerCol index={6} />
                    </th>
                    <th style={thStyle}>
                      생년월일
                      <ResizerCol index={7} />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, idx) => (
                    <tr key={idx}>
                      {['serialNo', 'date', 'foreignerName', 'foreignerBirthDate', 'foreignerAddress', 'foreignerPhone', 'agencyName', 'agencyBirthDate', 'taskContent', 'fee', 'result'].map((field, colIdx) => {
                        const isSelected = isCellSelected(idx, colIdx);
                        return (
                          <td 
                            key={field} 
                            style={{
                              ...tdStyle,
                              backgroundColor: isSelected ? '#eff6ff' : 'white',
                              border: isSelected ? '2px solid #3b82f6' : '1px solid black',
                              position: 'relative',
                              userSelect: selectMode ? 'none' : 'auto'
                            }}
                            onMouseDown={(e) => {
                              if (selectMode || e.shiftKey) {
                                e.preventDefault();
                                handleCellMouseDown(e, idx, colIdx);
                              }
                            }}
                            onMouseEnter={() => {
                              if (isSelecting) {
                                handleCellMouseEnter(idx, colIdx);
                              }
                            }}
                          >
                            <div 
                              contentEditable={!selectMode} 
                              suppressContentEditableWarning 
                              className="editable-cell" 
                              style={{ 
                                ...cellStyle, 
                                minHeight: `${rowHeights[idx] || 40}px`,
                                pointerEvents: selectMode ? 'none' : 'auto'
                              }} 
                              onBlur={(e) => handleRowChange(idx, field, e.currentTarget.innerText)}
                            >
                              {row[field]}
                            </div>
                            {colIdx === 0 && <ResizerLeftOuter />}
                            {colIdx < 10 ? (
                              <ResizerCol index={colIdx} />
                            ) : (
                              <ResizerRightOuter />
                            )}
                            {idx === rows.length - 1 ? (
                              <ResizerBottomOuter />
                            ) : (
                              <ResizerRow index={idx} />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
