import React, { useState, useMemo } from 'react';
import { 
  Calculator, 
  Award, 
  CheckCircle2, 
  XCircle, 
  Info, 
  RotateCcw, 
  Printer, 
  Sparkles, 
  TrendingUp, 
  Coins, 
  BookOpen, 
  User, 
  GraduationCap, 
  Building2, 
  ShieldAlert, 
  FileText,
  ChevronRight
} from 'lucide-react';
import { UserProfile } from '../types';

export interface PointsCalculatorItem {
  id: string;
  visaCode: string;
  title: string;
  description: string;
  passThreshold: number;
  maxScore: number;
  bonusLimit: number;
  notice: string;
  updatedAt: string;
}

const DEFAULT_CALCULATORS: PointsCalculatorItem[] = [
  {
    id: "e74",
    visaCode: "E-7-4",
    title: "E-7-4 숙련기능인력 점수제",
    description: "숙련기능인력 점수제 전환 신청 자격 평가",
    passThreshold: 200,
    maxScore: 300,
    bonusLimit: 70,
    notice: "E-7-4 점수제는 분기별 모집 인원에 따른 고득점자순 선발 특성이 있습니다. 최소 200점 이상이어야 접수 가능하며, 가점 항목(추천서/인구감소지역) 확보 시 합격률이 급격히 올라갑니다.",
    updatedAt: "2026-08-07T08:00:00.000Z"
  },
  {
    id: "f27",
    visaCode: "F-2-7",
    title: "F-2-7 점수제 우수인재",
    description: "점수제 우수인재 거주 비자 자격 평가",
    passThreshold: 80,
    maxScore: 170,
    bonusLimit: 40,
    notice: "F-2-7 점수제는 최소 80점 이상 충족 시 거주 비자 신청 자격이 부여됩니다. 한국어능력(KIIP 5단계)과 연간 소득 증빙이 핵심 요소입니다.",
    updatedAt: "2026-08-07T08:00:00.000Z"
  }
];

interface Props {
  profile?: UserProfile;
}

type VisaType = 'E-7-4' | 'F-2-7';

export default function PointsCalculator({ profile }: Props) {
  const [selectedVisa, setSelectedVisa] = useState<VisaType>('E-7-4');

  // E-7-4 States
  const [e74Age, setE74Age] = useState<number>(30); // 만 나이
  const [e74Income, setE74Income] = useState<number>(3500); // 만원 단위 (최근 2년 평균)
  const [e74Korean, setE74Korean] = useState<number>(4); // KIIP/TOPIK 급수 (1~5)
  const [e74WorkYears, setE74WorkYears] = useState<number>(3); // 현재 사업장 근속연수
  const [e74Education, setE74Education] = useState<string>('associate_kr'); // 학력
  const [e74Recommendation, setE74Recommendation] = useState<boolean>(false); // 중앙부처/지자체 추천
  const [e74DepopulatedArea, setE74DepopulatedArea] = useState<boolean>(false); // 인구감소지역 근무
  const [e74License, setE74License] = useState<boolean>(false); // 국내 자격증/면허
  const [e74Asset, setE74Asset] = useState<number>(0); // 적금/자산 형성
  const [e74Penalty, setE74Penalty] = useState<number>(0); // 감점

  // F-2-7 States
  const [f27Age, setF27Age] = useState<number>(28);
  const [f27Education, setF27Education] = useState<string>('master_stem');
  const [f27Korean, setF27Korean] = useState<number>(5);
  const [f27Income, setF27Income] = useState<number>(4500); // 만원 단위
  const [f27DomesticStudy, setF27DomesticStudy] = useState<string>('master'); // 국내 유학 경력
  const [f27KiipCompleted, setF27KiipCompleted] = useState<boolean>(true); // 사회통합프로그램 5단계 이수
  const [f27Recommendation, setF27Recommendation] = useState<boolean>(false); // 추천서
  const [f27Volunteer, setF27Volunteer] = useState<boolean>(false); // 봉사활동
  const [f27Penalty, setF27Penalty] = useState<number>(0); // 감점

  // Dynamic Calculators from localStorage
  const calculators = useMemo<PointsCalculatorItem[]>(() => {
    try {
      const saved = localStorage.getItem("points_calculators");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
      const legacySaved = localStorage.getItem("points_calculator_settings");
      if (legacySaved) {
        const parsed = JSON.parse(legacySaved);
        if (parsed.e74PassThreshold || parsed.f27PassThreshold) {
          return [
            {
              id: "e74",
              visaCode: "E-7-4",
              title: "E-7-4 숙련기능인력 점수제",
              description: "숙련기능인력 점수제 전환 자격 평가",
              passThreshold: parsed.e74PassThreshold || 200,
              maxScore: 300,
              bonusLimit: parsed.e74BonusLimit || 70,
              notice: parsed.pointsNotice || DEFAULT_CALCULATORS[0].notice,
              updatedAt: new Date().toISOString()
            },
            {
              id: "f27",
              visaCode: "F-2-7",
              title: "F-2-7 점수제 우수인재",
              description: "점수제 우수인재 거주 비자 자격 평가",
              passThreshold: parsed.f27PassThreshold || 80,
              maxScore: 170,
              bonusLimit: parsed.f27BonusLimit || 40,
              notice: parsed.pointsNotice || DEFAULT_CALCULATORS[1].notice,
              updatedAt: new Date().toISOString()
            }
          ];
        }
      }
    } catch (e) {
      console.error(e);
    }
    return DEFAULT_CALCULATORS;
  }, []);

  const [selectedCalcId, setSelectedCalcId] = useState<string>(calculators[0]?.id || "e74");

  const currentCalc = useMemo(() => {
    return calculators.find(c => c.id === selectedCalcId) || calculators[0] || DEFAULT_CALCULATORS[0];
  }, [calculators, selectedCalcId]);

  const e74Threshold = calculators.find(c => c.visaCode === "E-7-4")?.passThreshold || 200;
  const f27Threshold = calculators.find(c => c.visaCode === "F-2-7")?.passThreshold || 80;
  const customNotice = currentCalc.notice;

  // Calculate E-7-4 Score
  const e74Score = useMemo(() => {
    let ageScore = 10;
    if (e74Age >= 18 && e74Age <= 24) ageScore = 20;
    else if (e74Age >= 25 && e74Age <= 29) ageScore = 30;
    else if (e74Age >= 30 && e74Age <= 34) ageScore = 25;
    else if (e74Age >= 35 && e74Age <= 39) ageScore = 15;
    else ageScore = 10;

    let incomeScore = 0;
    if (e74Income >= 5000) incomeScore = 60;
    else if (e74Income >= 4500) incomeScore = 50;
    else if (e74Income >= 4000) incomeScore = 40;
    else if (e74Income >= 3500) incomeScore = 30;
    else if (e74Income >= 3000) incomeScore = 20;
    else if (e74Income >= 2600) incomeScore = 10;

    let koreanScore = 0;
    if (e74Korean >= 5) koreanScore = 25;
    else if (e74Korean === 4) koreanScore = 20;
    else if (e74Korean === 3) koreanScore = 15;
    else if (e74Korean === 2) koreanScore = 10;
    else if (e74Korean === 1) koreanScore = 5;

    let workScore = 0;
    if (e74WorkYears >= 3) workScore = 30;
    else if (e74WorkYears >= 2) workScore = 20;
    else if (e74WorkYears >= 1) workScore = 10;

    let eduScore = 0;
    if (e74Education === 'bachelor_kr' || e74Education === 'master_kr') eduScore = 20;
    else if (e74Education === 'associate_kr') eduScore = 15;
    else if (e74Education === 'bachelor_overseas') eduScore = 10;

    let bonusScore = 0;
    if (e74Recommendation) bonusScore += 30;
    if (e74DepopulatedArea) bonusScore += 20;
    if (e74License) bonusScore += 10;
    if (e74Asset >= 3000) bonusScore += 10;
    else if (e74Asset >= 1000) bonusScore += 5;

    const basicTotal = ageScore + incomeScore + koreanScore + workScore + eduScore;
    const grandTotal = Math.max(0, basicTotal + bonusScore - e74Penalty);

    return {
      ageScore,
      incomeScore,
      koreanScore,
      workScore,
      eduScore,
      basicTotal,
      bonusScore,
      penalty: e74Penalty,
      grandTotal,
      isPass: grandTotal >= e74Threshold,
      passThreshold: e74Threshold
    };
  }, [e74Age, e74Income, e74Korean, e74WorkYears, e74Education, e74Recommendation, e74DepopulatedArea, e74License, e74Asset, e74Penalty, e74Threshold]);

  // Calculate F-2-7 Score
  const f27Score = useMemo(() => {
    let ageScore = 3;
    if (f27Age >= 25 && f27Age <= 29) ageScore = 25;
    else if ((f27Age >= 18 && f27Age <= 24) || (f27Age >= 30 && f27Age <= 34)) ageScore = 23;
    else if (f27Age >= 35 && f27Age <= 39) ageScore = 20;
    else if (f27Age >= 40 && f27Age <= 44) ageScore = 12;
    else if (f27Age >= 45 && f27Age <= 50) ageScore = 8;
    else ageScore = 3;

    let eduScore = 10;
    if (f27Education === 'phd_stem') eduScore = 25;
    else if (f27Education === 'phd_other') eduScore = 20;
    else if (f27Education === 'master_stem') eduScore = 20;
    else if (f27Education === 'master_other') eduScore = 17;
    else if (f27Education === 'bachelor_stem') eduScore = 17;
    else if (f27Education === 'bachelor_other') eduScore = 15;
    else if (f27Education === 'associate') eduScore = 10;

    let koreanScore = 0;
    if (f27Korean >= 5) koreanScore = 20;
    else if (f27Korean === 4) koreanScore = 15;
    else if (f27Korean === 3) koreanScore = 10;
    else if (f27Korean === 2) koreanScore = 5;
    else if (f27Korean === 1) koreanScore = 3;

    let incomeScore = 0;
    if (f27Income >= 10000) incomeScore = 60;
    else if (f27Income >= 8000) incomeScore = 55;
    else if (f27Income >= 6000) incomeScore = 50;
    else if (f27Income >= 5000) incomeScore = 45;
    else if (f27Income >= 4000) incomeScore = 35;
    else if (f27Income >= 3000) incomeScore = 20;
    else if (f27Income >= 2000) incomeScore = 10;

    let bonusScore = 0;
    if (f27DomesticStudy === 'phd') bonusScore += 15;
    else if (f27DomesticStudy === 'master') bonusScore += 10;
    else if (f27DomesticStudy === 'bachelor') bonusScore += 7;
    else if (f27DomesticStudy === 'associate') bonusScore += 5;

    if (f27KiipCompleted) bonusScore += 10;
    if (f27Recommendation) bonusScore += 10;
    if (f27Volunteer) bonusScore += 5;

    const basicTotal = ageScore + eduScore + koreanScore + incomeScore;
    const grandTotal = Math.max(0, basicTotal + bonusScore - f27Penalty);

    return {
      ageScore,
      eduScore,
      koreanScore,
      incomeScore,
      basicTotal,
      bonusScore,
      penalty: f27Penalty,
      grandTotal,
      isPass: grandTotal >= f27Threshold,
      passThreshold: f27Threshold
    };
  }, [f27Age, f27Education, f27Korean, f27Income, f27DomesticStudy, f27KiipCompleted, f27Recommendation, f27Volunteer, f27Penalty, f27Threshold]);

  const currentScore = selectedVisa === 'E-7-4' ? e74Score : f27Score;

  const handleReset = () => {
    if (selectedVisa === 'E-7-4') {
      setE74Age(30);
      setE74Income(3500);
      setE74Korean(4);
      setE74WorkYears(3);
      setE74Education('associate_kr');
      setE74Recommendation(false);
      setE74DepopulatedArea(false);
      setE74License(false);
      setE74Asset(0);
      setE74Penalty(0);
    } else {
      setF27Age(28);
      setF27Education('master_stem');
      setF27Korean(5);
      setF27Income(4500);
      setF27DomesticStudy('master');
      setF27KiipCompleted(true);
      setF27Recommendation(false);
      setF27Volunteer(false);
      setF27Penalty(0);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white rounded-2xl p-6 sm:p-8 shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 opacity-10 flex items-center pr-8 pointer-events-none">
          <Calculator size={220} />
        </div>
        <div className="relative z-10 max-w-3xl">
          <div className="inline-flex items-center gap-2 bg-blue-500/20 text-blue-200 border border-blue-400/30 px-3 py-1 rounded-full text-xs font-semibold mb-3 backdrop-blur-sm">
            <Sparkles size={14} className="text-blue-300" />
            출입국 비자 점수 산정 도구
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            외국인 점수제 비자 시뮬레이션 계산기
          </h1>
          <p className="text-blue-100/80 text-sm sm:text-base mt-2 leading-relaxed">
            E-7-4 (숙련기능인력) 및 F-2-7 (우수인재) 점수제 비자의 기준 항목을 시뮬레이션하고 합격가능 여부를 실시간으로 판정합니다.
          </p>
        </div>
      </div>

      {/* Visa Selection Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-neutral-900 p-2 rounded-2xl border border-neutral-200/80 dark:border-neutral-800 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          {calculators.map((calc) => {
            const isActive = currentCalc.id === calc.id;
            return (
              <button
                key={calc.id}
                type="button"
                onClick={() => {
                  setSelectedCalcId(calc.id);
                  if (calc.visaCode === "F-2-7") {
                    setSelectedVisa("F-2-7");
                  } else {
                    setSelectedVisa("E-7-4");
                  }
                }}
                className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-all cursor-pointer ${
                  isActive
                    ? "bg-blue-600 text-white shadow-md shadow-blue-500/20"
                    : "text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                }`}
              >
                <Award size={18} />
                {calc.title}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 px-2">
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
          >
            <RotateCcw size={14} />
            초기화
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
          >
            <Printer size={14} />
            인쇄 / 저장
          </button>
        </div>
      </div>

      {/* Main Grid: Inputs vs Results */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Interactive Form Inputs */}
        <div className="lg:col-span-8 space-y-6">
          {selectedVisa === 'E-7-4' ? (
            /* E-7-4 Form Controls */
            <div className="bg-white dark:bg-neutral-900 rounded-2xl p-6 border border-neutral-200/80 dark:border-neutral-800 shadow-sm space-y-6">
              <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-4">
                <h2 className="text-lg font-bold text-neutral-900 dark:text-white flex items-center gap-2">
                  <FileText className="text-blue-600" size={20} />
                  E-7-4 점수 산정 세부 항목 입력
                </h2>
                <span className="text-xs text-neutral-500 dark:text-neutral-400">기준점수: 200점 이상</span>
              </div>

              {/* Basic Items Group */}
              <div className="space-y-5">
                <h3 className="text-sm font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider flex items-center gap-1.5">
                  <BookOpen size={16} /> 1. 기본 항목 (소득, 한국어, 근속, 연령, 학력)
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* 연평균 소득 */}
                  <div className="bg-neutral-50 dark:bg-neutral-800/50 p-4 rounded-xl border border-neutral-100 dark:border-neutral-800 space-y-2">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center justify-between">
                      <span>최근 2년간 연평균 소득 (만원)</span>
                      <span className="text-blue-600 dark:text-blue-400 font-extrabold">{e74Score.incomeScore}점</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <Coins className="text-amber-500 shrink-0" size={18} />
                      <input
                        type="number"
                        step="100"
                        value={e74Income}
                        onChange={(e) => setE74Income(Number(e.target.value))}
                        className="w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg px-3 py-2 text-sm font-bold text-neutral-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                      />
                    </div>
                    <p className="text-[11px] text-neutral-500">5,000만원↑: 60점 / 4,500만↑: 50점 / 4,000만↑: 40점</p>
                  </div>

                  {/* 한국어 능력 */}
                  <div className="bg-neutral-50 dark:bg-neutral-800/50 p-4 rounded-xl border border-neutral-100 dark:border-neutral-800 space-y-2">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center justify-between">
                      <span>한국어 능력 (TOPIK / KIIP 단계)</span>
                      <span className="text-blue-600 dark:text-blue-400 font-extrabold">{e74Score.koreanScore}점</span>
                    </label>
                    <select
                      value={e74Korean}
                      onChange={(e) => setE74Korean(Number(e.target.value))}
                      className="w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg px-3 py-2 text-sm font-bold text-neutral-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                    >
                      <option value={5}>5단계 / TOPIK 5급 이상 (25점)</option>
                      <option value={4}>4단계 / TOPIK 4급 (20점)</option>
                      <option value={3}>3단계 / TOPIK 3급 (15점)</option>
                      <option value={2}>2단계 / TOPIK 2급 (10점)</option>
                      <option value={1}>1단계 / TOPIK 1급 (5점)</option>
                      <option value={0}>없음 (0점)</option>
                    </select>
                  </div>

                  {/* 현 사업장 근속연수 */}
                  <div className="bg-neutral-50 dark:bg-neutral-800/50 p-4 rounded-xl border border-neutral-100 dark:border-neutral-800 space-y-2">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center justify-between">
                      <span>현재 사업장 근속기간</span>
                      <span className="text-blue-600 dark:text-blue-400 font-extrabold">{e74Score.workScore}점</span>
                    </label>
                    <select
                      value={e74WorkYears}
                      onChange={(e) => setE74WorkYears(Number(e.target.value))}
                      className="w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg px-3 py-2 text-sm font-bold text-neutral-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                    >
                      <option value={3}>3년 이상 연속 근무 (30점)</option>
                      <option value={2}>2년 이상 ~ 3년 미만 (20점)</option>
                      <option value={1}>1년 이상 ~ 2년 미만 (10점)</option>
                      <option value={0}>1년 미만 (0점)</option>
                    </select>
                  </div>

                  {/* 만 나이 */}
                  <div className="bg-neutral-50 dark:bg-neutral-800/50 p-4 rounded-xl border border-neutral-100 dark:border-neutral-800 space-y-2">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center justify-between">
                      <span>연령 (만 나이)</span>
                      <span className="text-blue-600 dark:text-blue-400 font-extrabold">{e74Score.ageScore}점</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <User className="text-neutral-400 shrink-0" size={18} />
                      <input
                        type="number"
                        value={e74Age}
                        onChange={(e) => setE74Age(Number(e.target.value))}
                        className="w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg px-3 py-2 text-sm font-bold text-neutral-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                      />
                    </div>
                    <p className="text-[11px] text-neutral-500">25~29세: 30점 / 30~34세: 25점 / 18~24세: 20점</p>
                  </div>

                  {/* 학력 */}
                  <div className="bg-neutral-50 dark:bg-neutral-800/50 p-4 rounded-xl border border-neutral-100 dark:border-neutral-800 space-y-2 md:col-span-2">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center justify-between">
                      <span>최종 학력</span>
                      <span className="text-blue-600 dark:text-blue-400 font-extrabold">{e74Score.eduScore}점</span>
                    </label>
                    <select
                      value={e74Education}
                      onChange={(e) => setE74Education(e.target.value)}
                      className="w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg px-3 py-2 text-sm font-bold text-neutral-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                    >
                      <option value="bachelor_kr">국내 학사 이상 (20점)</option>
                      <option value="associate_kr">국내 전문학사 (15점)</option>
                      <option value="bachelor_overseas">해외 학사 이상 (10점)</option>
                      <option value="highschool">고등학교 졸업 이하 (0점)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Bonus Items Group */}
              <div className="space-y-4 pt-4 border-t border-neutral-100 dark:border-neutral-800">
                <h3 className="text-sm font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles size={16} /> 2. 가점 항목 (최대 합산 가점 적용)
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <label className="flex items-center justify-between p-3.5 bg-neutral-50 dark:bg-neutral-800/40 rounded-xl border border-neutral-200/60 dark:border-neutral-800 cursor-pointer hover:bg-neutral-100/80 transition-colors">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={e74Recommendation}
                        onChange={(e) => setE74Recommendation(e.target.checked)}
                        className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                      />
                      <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200">중앙부처/지자체 추천서</span>
                    </div>
                    <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">+30점</span>
                  </label>

                  <label className="flex items-center justify-between p-3.5 bg-neutral-50 dark:bg-neutral-800/40 rounded-xl border border-neutral-200/60 dark:border-neutral-800 cursor-pointer hover:bg-neutral-100/80 transition-colors">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={e74DepopulatedArea}
                        onChange={(e) => setE74DepopulatedArea(e.target.checked)}
                        className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                      />
                      <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200">인구감소지역/읍면 근무</span>
                    </div>
                    <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">+20점</span>
                  </label>

                  <label className="flex items-center justify-between p-3.5 bg-neutral-50 dark:bg-neutral-800/40 rounded-xl border border-neutral-200/60 dark:border-neutral-800 cursor-pointer hover:bg-neutral-100/80 transition-colors">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={e74License}
                        onChange={(e) => setE74License(e.target.checked)}
                        className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                      />
                      <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200">국내 운전면허/자격증 보유</span>
                    </div>
                    <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">+10점</span>
                  </label>

                  <div className="p-3.5 bg-neutral-50 dark:bg-neutral-800/40 rounded-xl border border-neutral-200/60 dark:border-neutral-800 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200">국내 자산 형성 (만원)</span>
                      <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                        +{e74Asset >= 3000 ? 10 : e74Asset >= 1000 ? 5 : 0}점
                      </span>
                    </div>
                    <input
                      type="number"
                      step="500"
                      value={e74Asset}
                      onChange={(e) => setE74Asset(Number(e.target.value))}
                      placeholder="예금/적금 금액 입력"
                      className="w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg px-2.5 py-1.5 text-xs font-bold"
                    />
                  </div>
                </div>
              </div>

              {/* Penalty Group */}
              <div className="space-y-3 pt-4 border-t border-neutral-100 dark:border-neutral-800">
                <h3 className="text-sm font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider flex items-center gap-1.5">
                  <ShieldAlert size={16} /> 3. 감점 항목 (위법행위)
                </h3>
                <div className="bg-rose-50/50 dark:bg-rose-900/10 p-4 rounded-xl border border-rose-200/60 dark:border-rose-900/40 space-y-2">
                  <label className="text-xs font-bold text-rose-800 dark:text-rose-300 flex items-center justify-between">
                    <span>출입국관리법/국내법 위반 감점</span>
                    <span className="text-rose-600 font-extrabold">-{e74Penalty}점</span>
                  </label>
                  <select
                    value={e74Penalty}
                    onChange={(e) => setE74Penalty(Number(e.target.value))}
                    className="w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg px-3 py-2 text-sm font-bold text-rose-900 dark:text-rose-200"
                  >
                    <option value={0}>없음 (0점)</option>
                    <option value={5}>주의/경고 1회 (-5점)</option>
                    <option value={10}>벌금 100만원 미만 / 과태료 (-10점)</option>
                    <option value={20}>벌금 100만원~300만원 미만 (-20점)</option>
                    <option value={50}>벌금 300만원 이상 (-50점)</option>
                  </select>
                </div>
              </div>
            </div>
          ) : (
            /* F-2-7 Form Controls */
            <div className="bg-white dark:bg-neutral-900 rounded-2xl p-6 border border-neutral-200/80 dark:border-neutral-800 shadow-sm space-y-6">
              <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-4">
                <h2 className="text-lg font-bold text-neutral-900 dark:text-white flex items-center gap-2">
                  <TrendingUp className="text-blue-600" size={20} />
                  F-2-7 점수 산정 세부 항목 입력
                </h2>
                <span className="text-xs text-neutral-500 dark:text-neutral-400">합격 기준: 80점 이상</span>
              </div>

              {/* Basic Items Group */}
              <div className="space-y-5">
                <h3 className="text-sm font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider flex items-center gap-1.5">
                  <BookOpen size={16} /> 1. 기본 항목 (연령, 학력, 한국어, 소득 - 최대 140점)
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* 연령 */}
                  <div className="bg-neutral-50 dark:bg-neutral-800/50 p-4 rounded-xl border border-neutral-100 dark:border-neutral-800 space-y-2">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center justify-between">
                      <span>연령 (만 나이)</span>
                      <span className="text-blue-600 dark:text-blue-400 font-extrabold">{f27Score.ageScore}점</span>
                    </label>
                    <input
                      type="number"
                      value={f27Age}
                      onChange={(e) => setF27Age(Number(e.target.value))}
                      className="w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg px-3 py-2 text-sm font-bold text-neutral-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                    <p className="text-[11px] text-neutral-500">25~29세: 25점 / 18~24, 30~34세: 23점 / 35~39세: 20점</p>
                  </div>

                  {/* 학력 */}
                  <div className="bg-neutral-50 dark:bg-neutral-800/50 p-4 rounded-xl border border-neutral-100 dark:border-neutral-800 space-y-2">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center justify-between">
                      <span>학력</span>
                      <span className="text-blue-600 dark:text-blue-400 font-extrabold">{f27Score.eduScore}점</span>
                    </label>
                    <select
                      value={f27Education}
                      onChange={(e) => setF27Education(e.target.value)}
                      className="w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg px-3 py-2 text-sm font-bold text-neutral-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                    >
                      <option value="phd_stem">박사 (이공계) (25점)</option>
                      <option value="phd_other">박사 (기타계열) (20점)</option>
                      <option value="master_stem">석사 (이공계) (20점)</option>
                      <option value="master_other">석사 (기타계열) (17점)</option>
                      <option value="bachelor_stem">학사 (이공계) (17점)</option>
                      <option value="bachelor_other">학사 (기타계열) (15점)</option>
                      <option value="associate">전문학사 (10점)</option>
                    </select>
                  </div>

                  {/* 한국어 능력 */}
                  <div className="bg-neutral-50 dark:bg-neutral-800/50 p-4 rounded-xl border border-neutral-100 dark:border-neutral-800 space-y-2">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center justify-between">
                      <span>한국어 능력 (TOPIK / KIIP)</span>
                      <span className="text-blue-600 dark:text-blue-400 font-extrabold">{f27Score.koreanScore}점</span>
                    </label>
                    <select
                      value={f27Korean}
                      onChange={(e) => setF27Korean(Number(e.target.value))}
                      className="w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg px-3 py-2 text-sm font-bold text-neutral-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                    >
                      <option value={5}>5단계 / TOPIK 5급 이상 (20점)</option>
                      <option value={4}>4단계 / TOPIK 4급 (15점)</option>
                      <option value={3}>3단계 / TOPIK 3급 (10점)</option>
                      <option value={2}>2단계 / TOPIK 2급 (5점)</option>
                      <option value={1}>1단계 / TOPIK 1급 (3점)</option>
                      <option value={0}>없음 (0점)</option>
                    </select>
                  </div>

                  {/* 연간 소득 */}
                  <div className="bg-neutral-50 dark:bg-neutral-800/50 p-4 rounded-xl border border-neutral-100 dark:border-neutral-800 space-y-2">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center justify-between">
                      <span>연간 소득 (만원)</span>
                      <span className="text-blue-600 dark:text-blue-400 font-extrabold">{f27Score.incomeScore}점</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <Coins className="text-amber-500 shrink-0" size={18} />
                      <input
                        type="number"
                        step="500"
                        value={f27Income}
                        onChange={(e) => setF27Income(Number(e.target.value))}
                        className="w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg px-3 py-2 text-sm font-bold text-neutral-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                      />
                    </div>
                    <p className="text-[11px] text-neutral-500">1억원↑: 60점 / 8,000만↑: 55점 / 5,000만↑: 45점</p>
                  </div>
                </div>
              </div>

              {/* Bonus Group */}
              <div className="space-y-4 pt-4 border-t border-neutral-100 dark:border-neutral-800">
                <h3 className="text-sm font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles size={16} /> 2. 가점 항목 (최대 40점)
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-neutral-50 dark:bg-neutral-800/40 p-3.5 rounded-xl border border-neutral-200/60 dark:border-neutral-800 space-y-2">
                    <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 flex items-center justify-between">
                      <span>국내 유학 학위 경력</span>
                      <span className="text-emerald-600 font-bold">
                        +{f27DomesticStudy === 'phd' ? 15 : f27DomesticStudy === 'master' ? 10 : f27DomesticStudy === 'bachelor' ? 7 : f27DomesticStudy === 'associate' ? 5 : 0}점
                      </span>
                    </label>
                    <select
                      value={f27DomesticStudy}
                      onChange={(e) => setF27DomesticStudy(e.target.value)}
                      className="w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg px-2.5 py-1.5 text-xs font-bold"
                    >
                      <option value="phd">국내 박사 학위 (+15점)</option>
                      <option value="master">국내 석사 학위 (+10점)</option>
                      <option value="bachelor">국내 학사 학위 (+7점)</option>
                      <option value="associate">국내 전문학사 (+5점)</option>
                      <option value="none">없음 (0점)</option>
                    </select>
                  </div>

                  <label className="flex items-center justify-between p-3.5 bg-neutral-50 dark:bg-neutral-800/40 rounded-xl border border-neutral-200/60 dark:border-neutral-800 cursor-pointer hover:bg-neutral-100/80 transition-colors">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={f27KiipCompleted}
                        onChange={(e) => setF27KiipCompleted(e.target.checked)}
                        className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                      />
                      <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200">사회통합프로그램 5단계 완료</span>
                    </div>
                    <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">+10점</span>
                  </label>

                  <label className="flex items-center justify-between p-3.5 bg-neutral-50 dark:bg-neutral-800/40 rounded-xl border border-neutral-200/60 dark:border-neutral-800 cursor-pointer hover:bg-neutral-100/80 transition-colors">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={f27Recommendation}
                        onChange={(e) => setF27Recommendation(e.target.checked)}
                        className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                      />
                      <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200">중앙행정기관장 추천</span>
                    </div>
                    <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">+10점</span>
                  </label>

                  <label className="flex items-center justify-between p-3.5 bg-neutral-50 dark:bg-neutral-800/40 rounded-xl border border-neutral-200/60 dark:border-neutral-800 cursor-pointer hover:bg-neutral-100/80 transition-colors">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={f27Volunteer}
                        onChange={(e) => setF27Volunteer(e.target.checked)}
                        className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                      />
                      <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200">사회공헌/봉사활동 (1년 이상)</span>
                    </div>
                    <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">+5점</span>
                  </label>
                </div>
              </div>

              {/* Penalty Group */}
              <div className="space-y-3 pt-4 border-t border-neutral-100 dark:border-neutral-800">
                <h3 className="text-sm font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider flex items-center gap-1.5">
                  <ShieldAlert size={16} /> 3. 감점 항목
                </h3>
                <div className="bg-rose-50/50 dark:bg-rose-900/10 p-4 rounded-xl border border-rose-200/60 dark:border-rose-900/40 space-y-2">
                  <label className="text-xs font-bold text-rose-800 dark:text-rose-300 flex items-center justify-between">
                    <span>법위반 감점</span>
                    <span className="text-rose-600 font-extrabold">-{f27Penalty}점</span>
                  </label>
                  <select
                    value={f27Penalty}
                    onChange={(e) => setF27Penalty(Number(e.target.value))}
                    className="w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg px-3 py-2 text-sm font-bold text-rose-900 dark:text-rose-200"
                  >
                    <option value={0}>없음 (0점)</option>
                    <option value={5}>출입국관리법 위반 1회 (-5점)</option>
                    <option value={10}>출입국관리법 위반 2회 이상 (-10점)</option>
                    <option value={15}>형사처벌 / 벌금형 (-15점)</option>
                  </select>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Score Summary Card */}
        <div className="lg:col-span-4 space-y-6">
          <div className="bg-white dark:bg-neutral-900 rounded-2xl p-6 border border-neutral-200/80 dark:border-neutral-800 shadow-lg sticky top-24 space-y-6">
            <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
              <span className="text-xs font-extrabold tracking-wider text-neutral-400 uppercase">
                {selectedVisa} 점수 결과
              </span>
              <span className="text-xs font-bold px-2.5 py-1 bg-neutral-100 dark:bg-neutral-800 rounded-full text-neutral-600 dark:text-neutral-300">
                합격기준 {currentScore.passThreshold}점
              </span>
            </div>

            {/* Total Points Big Display */}
            <div className="text-center py-4 space-y-2">
              <div className="inline-flex items-baseline gap-1">
                <span className="text-5xl font-black text-neutral-900 dark:text-white tracking-tight">
                  {currentScore.grandTotal}
                </span>
                <span className="text-xl font-bold text-neutral-400">점</span>
              </div>

              {/* Pass / Fail Status Badge */}
              <div>
                {currentScore.isPass ? (
                  <div className="inline-flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 px-4 py-2 rounded-full font-bold text-sm">
                    <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400" />
                    신청가능 (합격기준 충족)
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-1.5 bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 px-4 py-2 rounded-full font-bold text-sm">
                    <XCircle size={18} className="text-rose-600 dark:text-rose-400" />
                    점수 부족 (추가 점수 필요)
                  </div>
                )}
              </div>
            </div>

            {/* Score Progress Bar */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-bold text-neutral-500">
                <span>0점</span>
                <span>목표: {currentScore.passThreshold}점</span>
                <span>최대점수</span>
              </div>
              <div className="w-full h-3 bg-neutral-100 dark:bg-neutral-800 rounded-full overflow-hidden p-0.5 relative">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    currentScore.isPass ? 'bg-emerald-500' : 'bg-blue-600'
                  }`}
                  style={{
                    width: `${Math.min(100, (currentScore.grandTotal / (selectedVisa === 'E-7-4' ? 300 : 180)) * 100)}%`
                  }}
                />
              </div>
            </div>

            {/* Category Breakdown List */}
            <div className="space-y-2.5 pt-2 border-t border-neutral-100 dark:border-neutral-800 text-sm">
              <h4 className="text-xs font-bold text-neutral-400 uppercase tracking-wider mb-2">항목별 상세 점수</h4>
              
              <div className="flex justify-between items-center text-neutral-700 dark:text-neutral-300">
                <span className="flex items-center gap-1.5 text-xs font-medium">
                  <BookOpen size={14} className="text-blue-500" /> 기본 항목 합계
                </span>
                <span className="font-bold">{currentScore.basicTotal}점</span>
              </div>

              <div className="flex justify-between items-center text-neutral-700 dark:text-neutral-300">
                <span className="flex items-center gap-1.5 text-xs font-medium">
                  <Sparkles size={14} className="text-emerald-500" /> 가점 합계
                </span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">+{currentScore.bonusScore}점</span>
              </div>

              {currentScore.penalty > 0 && (
                <div className="flex justify-between items-center text-neutral-700 dark:text-neutral-300">
                  <span className="flex items-center gap-1.5 text-xs font-medium">
                    <ShieldAlert size={14} className="text-rose-500" /> 감점
                  </span>
                  <span className="font-bold text-rose-600 dark:text-rose-400">-{currentScore.penalty}점</span>
                </div>
              )}
            </div>

            {/* Tips / Advice Notice */}
            <div className="bg-blue-50/70 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-800/50 rounded-xl p-3.5 space-y-1.5 text-xs">
              <div className="font-bold text-blue-900 dark:text-blue-200 flex items-center gap-1">
                <Info size={14} className="text-blue-600 shrink-0" />
                행정사 실무 조언
              </div>
              <p className="text-blue-800/80 dark:text-blue-300/80 leading-relaxed">
                {customNotice ? customNotice : (selectedVisa === 'E-7-4'
                  ? `E-7-4 점수제는 분기별 모집 인원에 따른 고득점자순 선발 특성이 있습니다. 최소 ${e74Threshold}점 이상이어야 접수 가능하며, 가점 항목(추천서/인구감소지역) 확보 시 합격률이 급격히 올라갑니다.`
                  : `F-2-7 점수제는 최소 ${f27Threshold}점 이상 충족 시 거주 비자 신청 자격이 부여됩니다. 한국어능력(KIIP 5단계)과 연간 소득 증빙이 핵심 요소입니다.`)}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
