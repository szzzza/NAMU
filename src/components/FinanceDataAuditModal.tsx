import React, { useMemo, useState } from 'react';
import {
  X,
  ShieldCheck,
  Play,
  Loader2,
  AlertTriangle,
  AlertCircle,
  Info,
  Download,
  FileJson,
  Search,
  CheckCircle2,
  Users,
  Calendar,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { cn, formatCurrency } from '../lib/utils';
import {
  AuditActionBucket,
  AuditIssueType,
  AuditSeverity,
  FinanceAuditReport,
  getKstDateString,
  runFinanceDataAudit,
} from '../services/financeAuditService';
import {
  LegacyPayerMatchCategory,
  LegacyPayerMatchDisposition,
} from '../services/expensePayerService';
import { isTestRecord } from '../utils/testAccount';

interface FinanceDataAuditModalProps {
  isOpen: boolean;
  onClose: () => void;
  startDate: string;
  endDate: string;
  tasks: any[];
  jobSeekers: any[];
  users: any[];
  jobSeekersIsFull: boolean;
  excludedTestUids?: ReadonlySet<string>;
}

const BUCKET_LABELS: Record<AuditActionBucket, { label: string; badge: string }> = {
  KEEP: {
    label: '유지',
    badge: 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300',
  },
  ADD: {
    label: '추가 검토',
    badge: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  },
  UPDATE: {
    label: '수정 검토',
    badge: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  },
  CANCEL: {
    label: '취소 검토',
    badge: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300',
  },
  NEEDS_REVIEW: {
    label: '확인 필요',
    badge: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  },
};

const ISSUE_LABELS: Record<AuditIssueType, string> = {
  DUPLICATE_SUSPECT: '중복 의심 거래',
  MISSING_LEDGER_SYNC: '원장 미반영 수임료',
  AMOUNT_MISMATCH: '금액 불일치',
  DATE_MISMATCH: '날짜 불일치',
  TYPE_OR_MEMO_MISMATCH: '유형·메모 분류 불일치',
  RECEIVABLE_STATUS_MISMATCH: '미수금 상태 불일치',
  RECEIVABLE_DUPLICATE_COLLECTION: '미수금 중복 수납',
  DELETED_OR_CANCELLED_RESURRECTION: '삭제·취소 거래 부활 위험',
  PENDING_OR_FUTURE_IN_CONFIRMED: '예정·미래 거래 포함',
  VIRTUAL_WITHOUT_DEPOSIT_DATE: '입금일 없는 가상 거래',
  SOURCE_LINK_ERROR: '원본 연결 오류·누락',
  PERSONAL_EXPENSE_UNIDENTIFIED: '개인지출 귀속 미식별',
  PERSONAL_EXPENSE_AMBIGUOUS: '개인지출 동명이인·중복매칭',
  DISTRIBUTION_RATE_ERROR: '배분율 설정 오류',
  DASHBOARD_FINANCE_DIVERGENCE: '대시보드-재무관리 불일치',
  INVALID_DATE_OR_AMOUNT: '비정상 날짜·금액',
  FEE_COMPONENT_OVERLAP: '수임료 구성항목 중복 의심',
};

const PAYER_CATEGORY_META: Record<
  LegacyPayerMatchCategory,
  { label: string; disposition: LegacyPayerMatchDisposition; badge: string }
> = {
  KEEP_EXISTING_ID: {
    label: '기존 UID 등록',
    disposition: '유지',
    badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  },
  EXACT_NAME_MATCH: {
    label: '성명 정확 일치',
    disposition: '매칭 후보',
    badge: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  },
  TRIMMED_SPACE_EXACT_MATCH: {
    label: '공백제거 정확 일치',
    disposition: '매칭 후보',
    badge: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
  },
  PARTIAL_MATCH: {
    label: '부분 일치',
    disposition: '확인 필요',
    badge: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  },
  MULTIPLE_MATCH: {
    label: '복수 사원 일치',
    disposition: '확인 필요',
    badge: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300',
  },
  NO_MATCH: {
    label: '일치 사원 없음',
    disposition: '확인 필요',
    badge: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  },
};

const DISPOSITION_BADGE: Record<LegacyPayerMatchDisposition, string> = {
  유지: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  '매칭 후보': 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  '확인 필요': 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
};

export function FinanceDataAuditModal({
  isOpen,
  onClose,
  startDate,
  endDate,
  tasks,
  jobSeekers,
  users,
  jobSeekersIsFull,
  excludedTestUids,
}: FinanceDataAuditModalProps) {
  const [scope, setScope] = useState<'period' | 'all'>('period');
  const [activeTab, setActiveTab] = useState<'integrity' | 'payer'>('integrity');
  const [isRunning, setIsRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [report, setReport] = useState<FinanceAuditReport | null>(null);

  const [bucketFilter, setBucketFilter] = useState<'ALL' | AuditActionBucket>('ALL');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | AuditSeverity>('ALL');
  const [issueFilter, setIssueFilter] = useState<'ALL' | AuditIssueType>('ALL');
  const [keyword, setKeyword] = useState('');

  const [payerCategoryFilter, setPayerCategoryFilter] = useState<'ALL' | LegacyPayerMatchCategory>('ALL');
  const [payerKeyword, setPayerKeyword] = useState('');

  const handleRunAudit = async () => {
    setIsRunning(true);
    setErrorMsg(null);
    try {
      const txQuery =
        scope === 'period' && startDate && endDate
          ? query(
              collection(db, 'financial_transactions'),
              where('date', '>=', startDate),
              where('date', '<=', endDate + '\uf8ff')
            )
          : query(collection(db, 'financial_transactions'));
      const recQuery = query(collection(db, 'financial_receivables'));

      const [txSnap, recSnap, fullSeekers] = await Promise.all([
        getDocs(txQuery),
        getDocs(recQuery),
        jobSeekersIsFull
          ? Promise.resolve(jobSeekers)
          : getDocs(query(collection(db, 'foreign_job_seekers'))).then((snap) =>
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }))
            ),
      ]);

      const testUids = excludedTestUids || new Set<string>();
      const transactions = txSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) }))
        .filter((tx) => !isTestRecord(tx, testUids));
      const receivables = recSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) }))
        .filter((rec) => !isTestRecord(rec, testUids));
      const cleanSeekers = (fullSeekers || []).filter((s: any) => !isTestRecord(s, testUids));

      const auditReport = runFinanceDataAudit({
        transactions,
        receivables,
        tasks,
        jobSeekers: cleanSeekers,
        users,
        startDate: scope === 'period' ? startDate : '',
        endDate: scope === 'period' ? endDate : '',
        todayKst: getKstDateString(),
      });

      setReport(auditReport);
    } catch (err: any) {
      setErrorMsg(err?.message || '데이터 검증 조회 중 오류가 발생했습니다.');
    } finally {
      setIsRunning(false);
    }
  };

  const filteredFindings = useMemo(() => {
    if (!report) return [];
    const q = keyword.trim().toLowerCase();
    return report.findings.filter((f) => {
      if (bucketFilter !== 'ALL' && f.actionBucket !== bucketFilter) return false;
      if (severityFilter !== 'ALL' && f.severity !== severityFilter) return false;
      if (issueFilter !== 'ALL' && f.issueType !== issueFilter) return false;
      if (q) {
        const hay = `${f.id} ${f.documentId} ${f.customerName || ''} ${f.currentValue} ${f.expectedValue} ${f.reason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [report, bucketFilter, severityFilter, issueFilter, keyword]);

  const filteredPayerItems = useMemo(() => {
    if (!report) return [];
    const q = payerKeyword.trim().toLowerCase();
    return report.payerAudit.items.filter((item) => {
      if (payerCategoryFilter !== 'ALL' && item.matchCategory !== payerCategoryFilter) return false;
      if (q) {
        const candidates = item.candidateUsers.map((c) => c.displayName).join(' ');
        const hay = `${item.txId} ${item.date} ${item.category} ${item.bankAccount} ${item.memo} ${candidates} ${item.reason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [report, payerCategoryFilter, payerKeyword]);

  const handleExportExcel = () => {
    if (!report) return;
    const wb = XLSX.utils.book_new();

    const summaryRows = [
      {
        구분: '기존 재무관리 집계',
        총수입: report.legacyFinanceSummary.totalIncome,
        환불액: report.legacyFinanceSummary.totalRefundIncludedInExpense,
        순매출: report.legacyFinanceSummary.totalIncome,
        총지출: report.legacyFinanceSummary.totalExpense,
        순이익: report.legacyFinanceSummary.netProfit,
        수익률: report.legacyFinanceSummary.profitMargin ?? '계산 불가',
        비고: `가상거래 ${report.legacyFinanceSummary.virtualTransactionCount}건 포함`,
      },
      {
        구분: '기존 대시보드 집계',
        총수입: report.legacyDashboardSummary.totalIncome,
        환불액: report.legacyDashboardSummary.totalRefundIncludedInExpense,
        순매출: report.legacyDashboardSummary.totalIncome,
        총지출: report.legacyDashboardSummary.totalExpense,
        순이익: report.legacyDashboardSummary.netProfit,
        수익률: report.legacyDashboardSummary.profitMargin ?? '계산 불가',
        비고: `가상거래 ${report.legacyDashboardSummary.virtualTransactionCount}건 포함`,
      },
      {
        구분: '표준 원장 기준(신규)',
        총수입: report.standardSummary.totalIncome,
        환불액: report.standardSummary.totalRefund,
        순매출: report.standardSummary.netSales,
        총지출: report.standardSummary.totalExpense,
        순이익: report.standardSummary.netProfit,
        수익률: report.standardSummary.profitMargin ?? '계산 불가',
        비고: `확정 거래만 집계 (예정 ${report.standardSummary.counts.excludedPending}건, 미래 ${report.standardSummary.counts.excludedFuture}건, 오류 ${report.standardSummary.counts.excludedInvalid}건 제외)`,
      },
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), '기준비교요약');

    const findingRows = report.findings.map((f) => ({
      검증ID: f.id,
      심각도: f.severity,
      유형: ISSUE_LABELS[f.issueType] || f.issueType,
      검토분류: BUCKET_LABELS[f.actionBucket].label,
      컬렉션: f.collection,
      문서ID: f.documentId,
      원본유형: f.sourceType || '',
      원본ID: f.sourceId || '',
      원본항목ID: f.sourceFeeId || '',
      고객명: f.customerName || '',
      거래일: f.date || '',
      현재값: f.currentValue,
      예상값: f.expectedValue,
      차이금액: f.diffAmount,
      사유: f.reason,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(findingRows), '검증상세내역');

    const payerMatchRows = report.payerAudit.items.map((item) => ({
      문서ID: item.txId,
      거래일: item.date,
      기준월: item.month,
      지출항목: item.category,
      금액: item.amount,
      기존계좌카드정보: item.bankAccount,
      메모: item.memo,
      매칭분류: PAYER_CATEGORY_META[item.matchCategory].label,
      검토결과: item.disposition,
      후보사원: item.candidateUsers.map((c) => `${c.displayName}(${c.uid})`).join(', '),
      기존등록유형: item.existingPayerType || '',
      기존등록UID: item.existingPayerId || '',
      사유: item.reason,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(payerMatchRows), '부담자매칭상세');

    const empDiffRows = report.payerAudit.employeeDiffs.map((row) => ({
      사원UID: row.uid,
      사원명: row.disabled ? `${row.displayName} (비활성)` : row.displayName,
      배분율: row.distributionRate,
      기존방식환급액: row.legacyPersonalExpense,
      기존방식건수: row.legacyExpenseCount,
      신규UID환급액: row.standardPersonalExpense,
      신규UID건수: row.standardExpenseCount,
      차액_신규빼기기존: row.diffPersonalExpense,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(empDiffRows), '사원별차액비교');

    const monthDiffRows = report.payerAudit.monthlyDiffs.map((row) => ({
      기준월: row.month,
      기존방식총환급액: row.legacyTotalPersonalExpense,
      신규UID총환급액: row.standardTotalPersonalExpense,
      차액_신규빼기기존: row.diffPersonalExpense,
      미확인건수: row.unidentifiedCount,
      미확인합계금액: row.unidentifiedAmount,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(monthDiffRows), '월별차액비교');

    const fileDate = getKstDateString().replace(/-/g, '');
    XLSX.writeFile(wb, `NAMU_재무데이터검증_${fileDate}.xlsx`);
  };

  const handleExportJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `NAMU_재무데이터검증_${getKstDateString().replace(/-/g, '')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs">
      <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="p-5 sm:p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-4 bg-neutral-50/70 dark:bg-neutral-800/40">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <ShieldCheck size={22} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-neutral-900 dark:text-white">
                  재무 데이터 정합성 검증 (관리자 전용)
                </h2>
                <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                  읽기 전용 · 자동 수정 비활성화
                </span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                기존 운영 데이터를 변경하지 않고 기존 집계·비용 부담자 매칭 상태와 표준 원장 기준의 차이를 진단합니다.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="p-2 rounded-xl text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Controls Bar */}
        <div className="px-5 sm:px-6 py-3.5 border-b border-neutral-100 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-neutral-900">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400">검증 범위:</span>
            <button
              type="button"
              onClick={() => setScope('period')}
              className={cn(
                'px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer border',
                scope === 'period'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700'
              )}
            >
              현재 조회기간 ({startDate} ~ {endDate})
            </button>
            <button
              type="button"
              onClick={() => setScope('all')}
              className={cn(
                'px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer border',
                scope === 'all'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700'
              )}
            >
              전체 기간
            </button>
          </div>

          <div className="flex items-center gap-2">
            {report && (
              <>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="px-3 py-2 rounded-xl text-xs font-bold bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 flex items-center gap-1.5 cursor-pointer"
                >
                  <Download size={14} />
                  <span>검증 결과 Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="px-3 py-2 rounded-xl text-xs font-bold bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center gap-1.5 cursor-pointer"
                >
                  <FileJson size={14} />
                  <span>JSON</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleRunAudit}
              disabled={isRunning}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              {isRunning ? <Loader2 size={15} className="animate-spin" /> : <Play size={14} />}
              <span>{isRunning ? '검증 실행 중...' : '검증 실행 (읽기 전용)'}</span>
            </button>
          </div>
        </div>

        {/* Report Section Tabs */}
        {report && (
          <div className="px-5 sm:px-6 pt-3 border-b border-neutral-100 dark:border-neutral-800 flex items-center gap-2 bg-neutral-50/40 dark:bg-neutral-900">
            <button
              type="button"
              onClick={() => setActiveTab('integrity')}
              className={cn(
                'px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-2',
                activeTab === 'integrity'
                  ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300'
                  : 'border-transparent text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200'
              )}
            >
              <span>전체 정합성 검증</span>
              <span className="px-1.5 py-0.5 rounded bg-neutral-200/80 dark:bg-neutral-800 text-[10px] font-mono">
                {report.findings.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('payer')}
              className={cn(
                'px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-2',
                activeTab === 'payer'
                  ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300'
                  : 'border-transparent text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200'
              )}
            >
              <span>비용 부담자 매칭 · 기존 vs 신규 차액</span>
              <span
                className={cn(
                  'px-1.5 py-0.5 rounded text-[10px] font-mono',
                  report.payerAudit.unidentifiedCount > 0
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300'
                )}
              >
                미확인 {report.payerAudit.unidentifiedCount}건
              </span>
            </button>
          </div>
        )}

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5">
          {errorMsg && (
            <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-center gap-2">
              <AlertCircle size={16} />
              <span>{errorMsg}</span>
            </div>
          )}

          {!report && !isRunning && (
            <div className="py-16 text-center space-y-3">
              <ShieldCheck size={40} className="mx-auto text-indigo-400" />
              <p className="text-sm font-bold text-neutral-800 dark:text-neutral-200">
                상단의 &lsquo;검증 실행 (읽기 전용)&rsquo; 버튼을 눌러 재무 데이터 정합성을 점검하세요.
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-lg mx-auto">
                이 기능은 Firestore에서 거래·미수금·업무·구직자 데이터를 읽기 전용으로 조회하여 기존 집계와 표준 기준의 차이,
                중복 의심, 원장 미반영, 미수금 불일치, 기존 지출의 비용 부담자 매칭 및 사원별·월별 차액을 진단합니다.
                어떠한 데이터도 수정하지 않습니다.
              </p>
            </div>
          )}

          {report && activeTab === 'integrity' && (
            <>
              {/* Comparison Table: Legacy Dashboard vs Legacy Finance vs Standard */}
              <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-800/60 border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
                    기존 집계 vs 표준 원장 기준 비교 (차이 금액 진단)
                  </h3>
                  <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    대상 문서: 원장 {report.inputCounts.transactions}건 · 미수금 {report.inputCounts.receivables}건 · 업무{' '}
                    {report.inputCounts.tasks}건 · 구직자 {report.inputCounts.jobSeekers}건
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-neutral-50/50 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-800">
                      <tr>
                        <th className="px-4 py-2.5 font-bold">집계 기준</th>
                        <th className="px-4 py-2.5 font-bold text-right">총수입</th>
                        <th className="px-4 py-2.5 font-bold text-right">환불액</th>
                        <th className="px-4 py-2.5 font-bold text-right">순매출</th>
                        <th className="px-4 py-2.5 font-bold text-right">총지출</th>
                        <th className="px-4 py-2.5 font-bold text-right">순이익</th>
                        <th className="px-4 py-2.5 font-bold text-right">수익률</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                      <tr>
                        <td className="px-4 py-2.5 font-semibold text-neutral-800 dark:text-neutral-200">
                          기존 재무관리 (가상거래 {report.legacyFinanceSummary.virtualTransactionCount}건 포함)
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(report.legacyFinanceSummary.totalIncome)}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-neutral-400">
                          (지출합산 {formatCurrency(report.legacyFinanceSummary.totalRefundIncludedInExpense)})
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(report.legacyFinanceSummary.totalIncome)}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(report.legacyFinanceSummary.totalExpense)}</td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold">{formatCurrency(report.legacyFinanceSummary.netProfit)}</td>
                        <td className="px-4 py-2.5 text-right font-mono">
                          {report.legacyFinanceSummary.profitMargin !== null ? `${report.legacyFinanceSummary.profitMargin}%` : '계산 불가'}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 font-semibold text-neutral-800 dark:text-neutral-200">
                          기존 대시보드 (가상거래 {report.legacyDashboardSummary.virtualTransactionCount}건 포함)
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(report.legacyDashboardSummary.totalIncome)}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-neutral-400">
                          (지출합산 {formatCurrency(report.legacyDashboardSummary.totalRefundIncludedInExpense)})
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(report.legacyDashboardSummary.totalIncome)}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(report.legacyDashboardSummary.totalExpense)}</td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold">{formatCurrency(report.legacyDashboardSummary.netProfit)}</td>
                        <td className="px-4 py-2.5 text-right font-mono">
                          {report.legacyDashboardSummary.profitMargin !== null ? `${report.legacyDashboardSummary.profitMargin}%` : '계산 불가'}
                        </td>
                      </tr>
                      <tr className="bg-indigo-50/50 dark:bg-indigo-950/20">
                        <td className="px-4 py-2.5 font-bold text-indigo-700 dark:text-indigo-300">
                          표준 원장 기준 (확정 원장만 · 환불 분리)
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-blue-700 dark:text-blue-300">
                          {formatCurrency(report.standardSummary.totalIncome)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-amber-700 dark:text-amber-300">
                          {formatCurrency(report.standardSummary.totalRefund)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-indigo-700 dark:text-indigo-300">
                          {formatCurrency(report.standardSummary.netSales)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-rose-700 dark:text-rose-300">
                          {formatCurrency(report.standardSummary.totalExpense)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-700 dark:text-emerald-300">
                          {formatCurrency(report.standardSummary.netProfit)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold">
                          {report.standardSummary.profitMargin !== null ? `${report.standardSummary.profitMargin}%` : '계산 불가'}
                        </td>
                      </tr>
                      <tr className="bg-neutral-50/70 dark:bg-neutral-800/30">
                        <td className="px-4 py-2.5 font-bold text-neutral-600 dark:text-neutral-300">
                          차이 (기존 재무관리 - 표준 원장)
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold">
                          {report.deltas.financeVsStandardIncome >= 0 ? '+' : ''}
                          {formatCurrency(report.deltas.financeVsStandardIncome)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-neutral-400">-</td>
                        <td className="px-4 py-2.5 text-right font-mono text-neutral-400">-</td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold">
                          {report.deltas.financeVsStandardExpense >= 0 ? '+' : ''}
                          {formatCurrency(report.deltas.financeVsStandardExpense)}
                        </td>
                        <td
                          className={cn(
                            'px-4 py-2.5 text-right font-mono font-bold',
                            report.deltas.financeVsStandardNetProfit === 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          )}
                        >
                          {report.deltas.financeVsStandardNetProfit >= 0 ? '+' : ''}
                          {formatCurrency(report.deltas.financeVsStandardNetProfit)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-neutral-400">-</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Dry-Run Buckets Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {(['KEEP', 'ADD', 'UPDATE', 'CANCEL', 'NEEDS_REVIEW'] as AuditActionBucket[]).map((bucket) => (
                  <button
                    key={bucket}
                    type="button"
                    onClick={() => setBucketFilter((prev) => (prev === bucket ? 'ALL' : bucket))}
                    className={cn(
                      'p-3.5 rounded-2xl border text-left transition-all cursor-pointer',
                      bucketFilter === bucket
                        ? 'border-indigo-500 ring-2 ring-indigo-200 dark:ring-indigo-900 bg-indigo-50/40 dark:bg-indigo-950/30'
                        : 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-800/50'
                    )}
                  >
                    <span className={cn('inline-block px-2 py-0.5 rounded-md text-[11px] font-bold', BUCKET_LABELS[bucket].badge)}>
                      {BUCKET_LABELS[bucket].label}
                    </span>
                    <div className="text-xl font-extrabold text-neutral-900 dark:text-white mt-2 font-mono">
                      {report.bucketCounts[bucket]}건
                    </div>
                  </button>
                ))}
              </div>

              {/* Filter Bar */}
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
                  <input
                    type="text"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder="문서 ID, 고객명, 사유 검색..."
                    className="w-full pl-8 pr-3 py-2 rounded-xl text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <select
                  value={severityFilter}
                  onChange={(e) => setSeverityFilter(e.target.value as any)}
                  className="px-3 py-2 rounded-xl text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200"
                >
                  <option value="ALL">심각도 전체 ({report.findings.length})</option>
                  <option value="critical">심각 ({report.severityCounts.critical})</option>
                  <option value="warning">경고 ({report.severityCounts.warning})</option>
                  <option value="info">참고 ({report.severityCounts.info})</option>
                </select>
                <select
                  value={issueFilter}
                  onChange={(e) => setIssueFilter(e.target.value as any)}
                  className="px-3 py-2 rounded-xl text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200"
                >
                  <option value="ALL">유형 전체</option>
                  {(Object.keys(report.issueTypeCounts) as AuditIssueType[]).map((type) => (
                    <option key={type} value={type}>
                      {ISSUE_LABELS[type]} ({report.issueTypeCounts[type]})
                    </option>
                  ))}
                </select>
              </div>

              {/* Findings Table */}
              {filteredFindings.length === 0 ? (
                <div className="py-10 text-center rounded-2xl border border-dashed border-neutral-200 dark:border-neutral-800 space-y-2">
                  <CheckCircle2 size={28} className="mx-auto text-emerald-500" />
                  <p className="text-sm font-bold text-neutral-700 dark:text-neutral-200">
                    {report.findings.length === 0
                      ? '검출된 이상 항목이 없습니다.'
                      : '선택한 필터 조건에 해당하는 항목이 없습니다.'}
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                  <div className="overflow-x-auto max-h-[380px]">
                    <table className="w-full text-xs text-left">
                      <thead className="sticky top-0 bg-neutral-50 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-700">
                        <tr>
                          <th className="px-3 py-2.5 font-bold">심각도</th>
                          <th className="px-3 py-2.5 font-bold">유형</th>
                          <th className="px-3 py-2.5 font-bold">검토분류</th>
                          <th className="px-3 py-2.5 font-bold">대상 문서 / 고객</th>
                          <th className="px-3 py-2.5 font-bold">현재값 → 예상값</th>
                          <th className="px-3 py-2.5 font-bold text-right">차이금액</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                        {filteredFindings.map((f) => (
                          <tr key={f.id} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40 align-top">
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              {f.severity === 'critical' && (
                                <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-bold">
                                  <AlertCircle size={13} /> 심각
                                </span>
                              )}
                              {f.severity === 'warning' && (
                                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold">
                                  <AlertTriangle size={13} /> 경고
                                </span>
                              )}
                              {f.severity === 'info' && (
                                <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 font-bold">
                                  <Info size={13} /> 참고
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 font-semibold text-neutral-800 dark:text-neutral-200 whitespace-nowrap">
                              {ISSUE_LABELS[f.issueType]}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <span className={cn('px-2 py-0.5 rounded-md text-[11px] font-bold', BUCKET_LABELS[f.actionBucket].badge)}>
                                {BUCKET_LABELS[f.actionBucket].label}
                              </span>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="font-mono text-[11px] text-neutral-700 dark:text-neutral-300 break-all">
                                {f.collection} / {f.documentId}
                              </div>
                              {(f.customerName || f.date) && (
                                <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                                  {f.customerName || '-'} {f.date ? `· ${f.date}` : ''}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 space-y-1 max-w-md">
                              <div className="text-neutral-800 dark:text-neutral-200">{f.currentValue}</div>
                              <div className="text-indigo-700 dark:text-indigo-300 font-medium">→ {f.expectedValue}</div>
                              <div className="text-[11px] text-neutral-500 dark:text-neutral-400">{f.reason}</div>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold whitespace-nowrap">
                              {f.diffAmount !== 0 ? formatCurrency(f.diffAmount) : '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}

          {report && activeTab === 'payer' && (
            <div className="space-y-5">
              {/* Top Summary Banner */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-800/40">
                  <div className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">검증 대상 사업지출</div>
                  <div className="text-lg font-extrabold text-neutral-900 dark:text-white mt-1 font-mono">
                    {report.payerAudit.totalBusinessExpenses}건
                  </div>
                  <div className="text-xs font-mono text-neutral-500 dark:text-neutral-400 mt-0.5">
                    {formatCurrency(report.payerAudit.totalBusinessExpenseAmount)}
                  </div>
                </div>
                <div className="p-4 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30">
                  <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">비용 부담자 미확인 기존 지출</div>
                  <div className="text-lg font-extrabold text-amber-800 dark:text-amber-200 mt-1 font-mono">
                    {report.payerAudit.unidentifiedCount}건
                  </div>
                  <div className="text-xs font-mono font-bold text-amber-700 dark:text-amber-300 mt-0.5">
                    합계 {formatCurrency(report.payerAudit.unidentifiedAmount)}
                  </div>
                </div>
                <div className="p-4 rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/20">
                  <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">UID 확정 등록 (유지)</div>
                  <div className="text-lg font-extrabold text-emerald-800 dark:text-emerald-200 mt-1 font-mono">
                    {report.payerAudit.dispositionCounts['유지']}건
                  </div>
                  <div className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80 mt-0.5">
                    사원 UID · 공용자금 · 제외 확정
                  </div>
                </div>
                <div className="p-4 rounded-2xl border border-blue-200 dark:border-blue-800 bg-blue-50/60 dark:bg-blue-950/20">
                  <div className="text-[11px] font-bold text-blue-700 dark:text-blue-300">매칭 후보 / 수동 확인 필요</div>
                  <div className="text-lg font-extrabold text-blue-800 dark:text-blue-200 mt-1 font-mono">
                    {report.payerAudit.dispositionCounts['매칭 후보']}건 / {report.payerAudit.dispositionCounts['확인 필요']}건
                  </div>
                  <div className="text-[11px] text-blue-700/80 dark:text-blue-300/80 mt-0.5">
                    관리자 검토 전 자동 일괄 수정 안 함
                  </div>
                </div>
              </div>

              {/* 6 Classification Buckets */}
              <div>
                <div className="text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-2">
                  기존 지출 비용 부담자 매칭 분류 (클릭하여 하단 목록 필터링)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  {(
                    [
                      'KEEP_EXISTING_ID',
                      'EXACT_NAME_MATCH',
                      'TRIMMED_SPACE_EXACT_MATCH',
                      'PARTIAL_MATCH',
                      'MULTIPLE_MATCH',
                      'NO_MATCH',
                    ] as LegacyPayerMatchCategory[]
                  ).map((cat) => {
                    const meta = PAYER_CATEGORY_META[cat];
                    const active = payerCategoryFilter === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setPayerCategoryFilter((prev) => (prev === cat ? 'ALL' : cat))}
                        className={cn(
                          'p-3 rounded-2xl border text-left transition-all cursor-pointer',
                          active
                            ? 'border-indigo-500 ring-2 ring-indigo-200 dark:ring-indigo-900 bg-indigo-50/40 dark:bg-indigo-950/30'
                            : 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-800/50'
                        )}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-bold', meta.badge)}>
                            {meta.disposition}
                          </span>
                        </div>
                        <div className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 mt-1.5 truncate">
                          {meta.label}
                        </div>
                        <div className="text-lg font-extrabold text-neutral-900 dark:text-white mt-0.5 font-mono">
                          {report.payerAudit.categoryCounts[cat]}건
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Per-Employee & Per-Month Legacy vs Standard Diff Tables */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Per-Employee Diff */}
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                  <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-800/60 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-2">
                    <Users size={14} className="text-indigo-500" />
                    <h3 className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
                      사원별 개인지출 환급액 비교 (기존 문자열 vs 신규 UID)
                    </h3>
                  </div>
                  <div className="overflow-x-auto max-h-[260px]">
                    {report.payerAudit.employeeDiffs.length === 0 ? (
                      <div className="p-6 text-center text-xs text-neutral-400">비교 대상 사원 정산 내역이 없습니다.</div>
                    ) : (
                      <table className="w-full text-xs text-left">
                        <thead className="sticky top-0 bg-neutral-50 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-800">
                          <tr>
                            <th className="px-3 py-2 font-bold">사원</th>
                            <th className="px-3 py-2 font-bold text-right">기존 방식</th>
                            <th className="px-3 py-2 font-bold text-right">신규 UID</th>
                            <th className="px-3 py-2 font-bold text-right">차액</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                          {report.payerAudit.employeeDiffs.map((row) => (
                            <tr key={row.uid} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40">
                              <td className="px-3 py-2 font-semibold text-neutral-800 dark:text-neutral-200">
                                {row.displayName}
                                {row.disabled && (
                                  <span className="ml-1 text-[10px] font-normal text-neutral-400">(비활성)</span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right font-mono">
                                {formatCurrency(row.legacyPersonalExpense)}
                                <span className="text-[10px] text-neutral-400 ml-1">({row.legacyExpenseCount})</span>
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                                {formatCurrency(row.standardPersonalExpense)}
                                <span className="text-[10px] text-neutral-400 ml-1">({row.standardExpenseCount})</span>
                              </td>
                              <td
                                className={cn(
                                  'px-3 py-2 text-right font-mono font-bold',
                                  row.diffPersonalExpense === 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                )}
                              >
                                {row.diffPersonalExpense > 0 ? '+' : ''}
                                {formatCurrency(row.diffPersonalExpense)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>

                {/* Per-Month Diff */}
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                  <div className="px-4 py-3 bg-neutral-50 dark:bg-neutral-800/60 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-2">
                    <Calendar size={14} className="text-indigo-500" />
                    <h3 className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
                      월별 개인지출 환급액 및 미확인 지출 비교
                    </h3>
                  </div>
                  <div className="overflow-x-auto max-h-[260px]">
                    {report.payerAudit.monthlyDiffs.length === 0 ? (
                      <div className="p-6 text-center text-xs text-neutral-400">비교 대상 월별 지출 내역이 없습니다.</div>
                    ) : (
                      <table className="w-full text-xs text-left">
                        <thead className="sticky top-0 bg-neutral-50 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-800">
                          <tr>
                            <th className="px-3 py-2 font-bold">월</th>
                            <th className="px-3 py-2 font-bold text-right">기존 방식</th>
                            <th className="px-3 py-2 font-bold text-right">신규 UID</th>
                            <th className="px-3 py-2 font-bold text-right">차액</th>
                            <th className="px-3 py-2 font-bold text-right">미확인</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                          {report.payerAudit.monthlyDiffs.map((row) => (
                            <tr key={row.month} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40">
                              <td className="px-3 py-2 font-mono font-semibold text-neutral-800 dark:text-neutral-200">
                                {row.month}
                              </td>
                              <td className="px-3 py-2 text-right font-mono">
                                {formatCurrency(row.legacyTotalPersonalExpense)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                                {formatCurrency(row.standardTotalPersonalExpense)}
                              </td>
                              <td
                                className={cn(
                                  'px-3 py-2 text-right font-mono font-bold',
                                  row.diffPersonalExpense === 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                )}
                              >
                                {row.diffPersonalExpense > 0 ? '+' : ''}
                                {formatCurrency(row.diffPersonalExpense)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-amber-700 dark:text-amber-300">
                                {row.unidentifiedCount > 0
                                  ? `${row.unidentifiedCount}건 (${formatCurrency(row.unidentifiedAmount)})`
                                  : '-'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>

              {/* Detailed Match List */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
                    <input
                      type="text"
                      value={payerKeyword}
                      onChange={(e) => setPayerKeyword(e.target.value)}
                      placeholder="문서 ID, 항목, 계좌/카드정보, 후보 사원, 사유 검색..."
                      className="w-full pl-8 pr-3 py-2 rounded-xl text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  {payerCategoryFilter !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setPayerCategoryFilter('ALL')}
                      className="px-3 py-2 rounded-xl text-xs font-bold bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 cursor-pointer"
                    >
                      분류 필터 해제
                    </button>
                  )}
                </div>

                {filteredPayerItems.length === 0 ? (
                  <div className="py-10 text-center rounded-2xl border border-dashed border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
                    표시할 지출 거래 매칭 항목이 없습니다.
                  </div>
                ) : (
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                    <div className="overflow-x-auto max-h-[340px]">
                      <table className="w-full text-xs text-left">
                        <thead className="sticky top-0 bg-neutral-50 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-700">
                          <tr>
                            <th className="px-3 py-2.5 font-bold">거래일 / 문서ID</th>
                            <th className="px-3 py-2.5 font-bold">항목 / 금액</th>
                            <th className="px-3 py-2.5 font-bold">기존 계좌/카드정보</th>
                            <th className="px-3 py-2.5 font-bold">매칭 분류</th>
                            <th className="px-3 py-2.5 font-bold">검토 결과</th>
                            <th className="px-3 py-2.5 font-bold">후보 사원 / 사유</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                          {filteredPayerItems.map((item) => {
                            const meta = PAYER_CATEGORY_META[item.matchCategory];
                            return (
                              <tr key={item.txId || `${item.date}-${item.amount}-${item.category}`} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40 align-top">
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  <div className="font-mono font-semibold text-neutral-800 dark:text-neutral-200">{item.date || '-'}</div>
                                  <div className="font-mono text-[10px] text-neutral-400">{item.txId}</div>
                                </td>
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  <div className="font-semibold text-neutral-800 dark:text-neutral-200">{item.category || '-'}</div>
                                  <div className="font-mono text-rose-600 dark:text-rose-400 font-bold">{formatCurrency(item.amount)}</div>
                                </td>
                                <td className="px-3 py-2.5">
                                  <div className="text-neutral-700 dark:text-neutral-300">{item.bankAccount || <span className="text-neutral-400">(미입력)</span>}</div>
                                  {item.memo && <div className="text-[10px] text-neutral-400 truncate max-w-[180px]">{item.memo}</div>}
                                </td>
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  <span className={cn('px-2 py-0.5 rounded-md text-[11px] font-bold', meta.badge)}>
                                    {meta.label}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  <span className={cn('px-2 py-0.5 rounded-md text-[11px] font-bold', DISPOSITION_BADGE[item.disposition])}>
                                    {item.disposition}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 max-w-md">
                                  {item.candidateUsers.length > 0 && (
                                    <div className="font-semibold text-indigo-700 dark:text-indigo-300">
                                      {item.candidateUsers.map((c) => c.displayName).join(', ')}
                                    </div>
                                  )}
                                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400">{item.reason}</div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
