import { PointsCalculatorItem } from '../types';

export const DEFAULT_POINTS_CALCULATORS: PointsCalculatorItem[] = [
  {
    id: "e74",
    visaCode: "E-7-4",
    title: "E-7-4 숙련기능인력 점수제",
    description: "숙련기능인력 점수제 전환 신청 자격 평가",
    passThreshold: 200,
    maxScore: 300,
    bonusLimit: 70,
    notice: "E-7-4 점수제는 분기별 모집 인원에 따른 고득점자순 선발 특성이 있습니다. 최소 200점 이상이어야 접수 가능하며, 가점 항목(추천서/인구감소지역) 확보 시 합격률이 급격히 올라갑니다.",
    updatedAt: "2026-08-07T08:00:00.000Z",
    categories: [
      {
        id: "e74_age",
        name: "나이 요건",
        type: "basic",
        maxPoints: 30,
        selectionType: "single",
        description: "신청일 기준 만 나이 (최대 30점)",
        items: [
          { id: "e74_age_1", name: "만 18세 ~ 만 24세", points: 20, description: "신청일 기준 만 18세 이상 24세 이하" },
          { id: "e74_age_2", name: "만 25세 ~ 만 29세 (최고점)", points: 30, description: "신청일 기준 만 25세 이상 29세 이하", isDefault: true },
          { id: "e74_age_3", name: "만 30세 ~ 만 34세", points: 25, description: "신청일 기준 만 30세 이상 34세 이하" },
          { id: "e74_age_4", name: "만 35세 ~ 만 39세", points: 15, description: "신청일 기준 만 35세 이상 39세 이하" },
          { id: "e74_age_5", name: "만 40세 이상", points: 10, description: "신청일 기준 만 40세 이상" }
        ]
      },
      {
        id: "e74_income",
        name: "연간 소득 요건 (최근 2년 평균)",
        type: "basic",
        maxPoints: 60,
        selectionType: "single",
        description: "소득금액증명원 기준 최근 2년간 연평균 소득액",
        items: [
          { id: "e74_inc_1", name: "5,000만원 이상", points: 60, description: "최근 2년 연평균 소득 5,000만원 이상" },
          { id: "e74_inc_2", name: "4,500만원 이상 ~ 5,000만원 미만", points: 50, description: "최근 2년 연평균 소득 4,500만원 이상" },
          { id: "e74_inc_3", name: "4,000만원 이상 ~ 4,500만원 미만", points: 40, description: "최근 2년 연평균 소득 4,000만원 이상" },
          { id: "e74_inc_4", name: "3,500만원 이상 ~ 4,000만원 미만", points: 30, description: "최근 2년 연평균 소득 3,500만원 이상", isDefault: true },
          { id: "e74_inc_5", name: "3,000만원 이상 ~ 3,500만원 미만", points: 20, description: "최근 2년 연평균 소득 3,000만원 이상" },
          { id: "e74_inc_6", name: "2,600만원 이상 ~ 3,000만원 미만", points: 10, description: "최근 2년 연평균 소득 2,600만원 이상" }
        ]
      },
      {
        id: "e74_korean",
        name: "한국어 능력 요건 (TOPIK / KIIP)",
        type: "basic",
        maxPoints: 25,
        selectionType: "single",
        description: "한국어능력시험(TOPIK) 또는 사회통합프로그램(KIIP) 단계",
        items: [
          { id: "e74_kr_5", name: "TOPIK 5급 이상 / KIIP 5단계 이수", points: 25, description: "TOPIK 5~6급 또는 사회통합프로그램 5단계 이수" },
          { id: "e74_kr_4", name: "TOPIK 4급 / KIIP 4단계 이수", points: 20, description: "TOPIK 4급 또는 사회통합프로그램 4단계 이수", isDefault: true },
          { id: "e74_kr_3", name: "TOPIK 3급 / KIIP 3단계 이수", points: 15, description: "TOPIK 3급 또는 사회통합프로그램 3단계 이수" },
          { id: "e74_kr_2", name: "TOPIK 2급 / KIIP 2단계 이수", points: 10, description: "TOPIK 2급 또는 사회통합프로그램 2단계 이수" },
          { id: "e74_kr_1", name: "TOPIK 1급 / KIIP 1단계 이수", points: 5, description: "TOPIK 1급 또는 사회통합프로그램 1단계 이수" }
        ]
      },
      {
        id: "e74_work",
        name: "현재 사업장 근속기간",
        type: "basic",
        maxPoints: 30,
        selectionType: "single",
        description: "신청일 기준 현재 근무 중인 제조업/농축어업/건설업 사업장 연속 근속기간",
        items: [
          { id: "e74_work_3", name: "3년 이상 연속 근무", points: 30, description: "동일 사업장에서 3년 이상 연속 근속", isDefault: true },
          { id: "e74_work_2", name: "2년 이상 ~ 3년 미만 근무", points: 20, description: "동일 사업장에서 2년 이상 3년 미만 근속" },
          { id: "e74_work_1", name: "1년 이상 ~ 2년 미만 근무", points: 10, description: "동일 사업장에서 1년 이상 2년 미만 근속" }
        ]
      },
      {
        id: "e74_edu",
        name: "학력 요건",
        type: "basic",
        maxPoints: 20,
        selectionType: "single",
        description: "국내외 공인 정규 학위 소지 여부",
        items: [
          { id: "e74_edu_kr_bachelor", name: "국내 학사/석사 학위 취득자", points: 20, description: "국내 4년제 대학교 학사 이상 졸업" },
          { id: "e74_edu_kr_associate", name: "국내 전문학사 학위 취득자", points: 15, description: "국내 2~3년제 전문대학 졸업", isDefault: true },
          { id: "e74_edu_overseas_bachelor", name: "해외 학사 학위 이상 소지자", points: 10, description: "해외 정규 대학 학사 이상 졸업 (아포스티유/영사확인)" },
          { id: "e74_edu_highschool", name: "고등학교 졸업 이하", points: 0, description: "고등학교 졸업 또는 학력 무관" }
        ]
      },
      {
        id: "e74_bonus",
        name: "가점 항목 (최대 70점 한도)",
        type: "bonus",
        maxPoints: 70,
        selectionType: "multiple",
        description: "정부부처/지자체 추천, 인구감소지역, 자격증, 국내 자산 형성 등",
        items: [
          { id: "e74_b_rec_gov", name: "중앙행정기관 부처 추천서", points: 30, description: "산업통상자원부, 중소벤처기업부, 농림축산식품부, 해양수산부 등 추천서" },
          { id: "e74_b_rec_local", name: "광역/기초 지방자치단체장 추천서", points: 20, description: "광역지자체(시/도) 또는 기초지자체(시/군/구) 추천서" },
          { id: "e74_b_depopulated", name: "인구감소지역 사업장 근무 (3년 이상)", points: 20, description: "행정안전부 지정 인구감소지역 소재 사업장에서 3년 이상 근무" },
          { id: "e74_b_license", name: "국내 공인 국가기술자격증/면허 소지", points: 10, description: "국가공인 기능사 이상 자격증 또는 직종 관련 법정 면허 소지" },
          { id: "e74_b_asset_3000", name: "국내 정기적금/자산 형성 (3,000만원 이상)", points: 10, description: "국내 금융기관 1년 이상 정기적금 적립 잔액 3,000만원 이상" },
          { id: "e74_b_asset_1000", name: "국내 정기적금/자산 형성 (1,000만원 이상)", points: 5, description: "국내 금융기관 1년 이상 정기적금 적립 잔액 1,000만원 이상" }
        ]
      },
      {
        id: "e74_penalty",
        name: "감점 항목",
        type: "deduction",
        selectionType: "multiple",
        description: "출입국관리법 위반 및 국내 법률 위반 이력 감점",
        items: [
          { id: "e74_p_imm_minor", name: "출입국관리법 위반 (과태료/통고처분 100만원 이상)", points: -10, description: "최근 3년 이내 출입국관리법 위반 과태료 또는 통고처분 100만원 이상" },
          { id: "e74_p_imm_major", name: "출입국관리법 위반 (과태료/통고처분 500만원 이상)", points: -30, description: "최근 3년 이내 출입국관리법 위반 과태료 또는 통고처분 500만원 이상" },
          { id: "e74_p_criminal", name: "국내 형사법 위반 (벌금형 등 처벌)", points: -20, description: "도로교통법 위반, 폭행 등 국내 형사법 위반으로 벌금형 이상 처분" }
        ]
      }
    ]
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
    updatedAt: "2026-08-07T08:00:00.000Z",
    categories: [
      {
        id: "f27_age",
        name: "나이 요건",
        type: "basic",
        maxPoints: 25,
        selectionType: "single",
        description: "신청일 기준 만 나이 (최대 25점)",
        items: [
          { id: "f27_age_1", name: "만 25세 ~ 만 29세 (최고점)", points: 25, description: "만 25세 이상 29세 이하", isDefault: true },
          { id: "f27_age_2", name: "만 18세 ~ 만 24세 또는 만 30세 ~ 만 34세", points: 23, description: "만 18~24세 또는 만 30~34세" },
          { id: "f27_age_3", name: "만 35세 ~ 만 39세", points: 20, description: "만 35세 이상 39세 이하" },
          { id: "f27_age_4", name: "만 40세 ~ 만 44세", points: 12, description: "만 40세 이상 44세 이하" },
          { id: "f27_age_5", name: "만 45세 ~ 만 50세", points: 8, description: "만 45세 이상 50세 이하" },
          { id: "f27_age_6", name: "만 51세 이상", points: 3, description: "만 51세 이상" }
        ]
      },
      {
        id: "f27_edu",
        name: "학력 요건 (이공계 STEM 우대)",
        type: "basic",
        maxPoints: 25,
        selectionType: "single",
        description: "최종 학력 및 이공계(STEM) 전공 여부",
        items: [
          { id: "f27_edu_phd_stem", name: "이공계(STEM) 박사 학위 소지자", points: 25, description: "이공계(STEM) 계열 박사 학위 소지" },
          { id: "f27_edu_phd_other", name: "인문/사회/기타계열 박사 학위 소지자", points: 20, description: "인문, 사회 등 기타 계열 박사 학위 소지" },
          { id: "f27_edu_master_stem", name: "이공계(STEM) 석사 학위 소지자", points: 20, description: "이공계(STEM) 계열 석사 학위 소지", isDefault: true },
          { id: "f27_edu_master_other", name: "인문/사회/기타계열 석사 학위 소지자", points: 17, description: "인문, 사회 등 기타 계열 석사 학위 소지" },
          { id: "f27_edu_bachelor_stem", name: "이공계(STEM) 학사 학위 소지자", points: 17, description: "이공계(STEM) 계열 학사 학위 소지" },
          { id: "f27_edu_bachelor_other", name: "인문/사회/기타계열 학사 학위 소지자", points: 15, description: "인문, 사회 등 기타 계열 학사 학위 소지" },
          { id: "f27_edu_associate", name: "전문학사 학위 소지자", points: 10, description: "국내외 전문대학 전문학사 학위 소지" }
        ]
      },
      {
        id: "f27_korean",
        name: "한국어 능력 요건 (TOPIK / KIIP)",
        type: "basic",
        maxPoints: 20,
        selectionType: "single",
        description: "TOPIK 성적표 또는 KIIP 이수증",
        items: [
          { id: "f27_kr_5", name: "TOPIK 5급 이상 또는 KIIP 5단계 이수", points: 20, description: "TOPIK 5~6급 또는 사회통합 5단계 영주용/국적용 이수", isDefault: true },
          { id: "f27_kr_4", name: "TOPIK 4급 또는 KIIP 4단계 이수", points: 15, description: "TOPIK 4급 또는 사회통합 4단계 이수" },
          { id: "f27_kr_3", name: "TOPIK 3급 또는 KIIP 3단계 이수", points: 10, description: "TOPIK 3급 또는 사회통합 3단계 이수" },
          { id: "f27_kr_2", name: "TOPIK 2급 또는 KIIP 2단계 이수", points: 5, description: "TOPIK 2급 또는 사회통합 2단계 이수" },
          { id: "f27_kr_1", name: "TOPIK 1급 또는 KIIP 1단계 이수", points: 3, description: "TOPIK 1급 또는 사회통합 1단계 이수" }
        ]
      },
      {
        id: "f27_income",
        name: "연간 소득 요건 (전년도 소득금액증명)",
        type: "basic",
        maxPoints: 60,
        selectionType: "single",
        description: "전년도 세무서 발급 소득금액증명원 기준 연간 총소득",
        items: [
          { id: "f27_inc_10000", name: "1억원 이상 (GNI 2배 초과)", points: 60, description: "전년도 소득 1억원 이상" },
          { id: "f27_inc_8000", name: "8,000만원 이상 ~ 1억원 미만", points: 55, description: "전년도 소득 8,000만원 이상" },
          { id: "f27_inc_6000", name: "6,000만원 이상 ~ 8,000만원 미만", points: 50, description: "전년도 소득 6,000만원 이상" },
          { id: "f27_inc_5000", name: "5,000만원 이상 ~ 6,000만원 미만", points: 45, description: "전년도 소득 5,000만원 이상", isDefault: true },
          { id: "f27_inc_4000", name: "4,000만원 이상 ~ 5,000만원 미만", points: 35, description: "전년도 소득 4,000만원 이상" },
          { id: "f27_inc_3000", name: "3,000만원 이상 ~ 4,000만원 미만", points: 20, description: "전년도 소득 3,000만원 이상" },
          { id: "f27_inc_2000", name: "2,000만원 이상 ~ 3,000만원 미만", points: 10, description: "전년도 소득 2,000만원 이상" }
        ]
      },
      {
        id: "f27_bonus",
        name: "가점 항목 (최대 40점 한도)",
        type: "bonus",
        maxPoints: 40,
        selectionType: "multiple",
        description: "국내 대학 학위 취득, KIIP 5단계 이수, 중앙부처 추천, 사회봉사 등",
        items: [
          { id: "f27_b_study_phd", name: "국내 정규대학 박사 학위 취득", points: 15, description: "국내 대학원에서 박사 학위 취득" },
          { id: "f27_b_study_master", name: "국내 정규대학 석사 학위 취득", points: 10, description: "국내 대학원에서 석사 학위 취득" },
          { id: "f27_b_study_bachelor", name: "국내 정규대학 학사 학위 취득", points: 7, description: "국내 4년제 대학교에서 학사 학위 취득" },
          { id: "f27_b_study_associate", name: "국내 정규대학 전문학사 학위 취득", points: 5, description: "국내 전문대학에서 전문학사 학위 취득" },
          { id: "f27_b_kiip5", name: "사회통합프로그램(KIIP) 5단계 완전 이수", points: 10, description: "KIIP 5단계 이수증 또는 한국어종합평가 합격증 보유" },
          { id: "f27_b_rec", name: "우수인재 관련 중앙부처/지자체장 추천", points: 10, description: "소관 중앙행정기관의 장 또는 광역지자체장 추천서" },
          { id: "f27_b_volunteer", name: "국내 사회공헌/봉사활동 (1년 이상 및 200시간 이상)", points: 5, description: "1365 또는 VMS 등록 봉사활동 1년 이상 및 200시간 이상 증빙" }
        ]
      },
      {
        id: "f27_penalty",
        name: "감점 항목",
        type: "deduction",
        selectionType: "multiple",
        description: "출입국관리법 위반 및 국내 법률 위반 이력 감점",
        items: [
          { id: "f27_p_imm_1", name: "출입국관리법 위반 (3년 이내 1회)", points: -5, description: "최근 3년 이내 출입국관리법 위반 1회 과태료/통고처분" },
          { id: "f27_p_imm_2", name: "출입국관리법 위반 (3년 이내 2회 이상)", points: -15, description: "최근 3년 이내 출입국관리법 위반 2회 이상 과태료/통고처분" },
          { id: "f27_p_crim", name: "국내 형사처벌 (벌금형 등)", points: -20, description: "국내 형사법령 위반으로 벌금형 이상 처벌" }
        ]
      }
    ]
  }
];
