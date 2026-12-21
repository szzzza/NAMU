# AI Studio 프롬프트: 공통 칸 완전 동기화 + 점수제 계산기 버튼 + 업무목록 전체/구직자 탭

> 기준 코드: GitHub main 02d3313 (4탭 구조·위/아래 양방향 연결까지 반영된 상태)
> 사용법: 아래 "----- 여기부터 -----" 이하를 AI Studio에 한 번에 붙여넣으세요. 너무 길어 중간에 끊기면 1부 → 2부 → 3부 순서로 나눠 붙여넣어도 돼요(3부는 독립적이라 언제 넣어도 됨).
> 2부 적용 후: 관리자 설정 → 점수제 계산기 → 엑셀 가져오기에서 **NAMU_점수제계산기_가져오기_v2_자동선택.xlsx**(점수제계산기 폴더)를 가져와야 버튼이 나타나요. 연결·자동선택 규칙은 그 파일에만 있어요.

----- 여기부터 -----

세 가지를 해줘. 1부는 같은 사람 정보(고객·구직자·업무에 공통으로 있는 칸)를 어디서 고쳐도 모두 같게 만드는 것, 2부는 점수제 계산기 버튼, 3부는 업무목록의 '구직자만' 버튼을 [전체 | 구직자] 탭으로 바꾸는 거야.
공통 규칙: 입력칸을 하나도 없애거나 숨기지 마. 현재 화면 디자인(파란 h4 섹션 제목, bg-neutral-50 rounded-xl 입력칸, 탭 4개 구조)은 그대로 둬. 요건 매칭(resolveChecklistWithMeta, findChecklistWithFallback), 체크리스트 저장 방식, Firestore 보안 규칙은 바꾸지 마.

# 1부. 공통 칸 완전 동기화

## 1-1. 공통 칸 표 하나로 통일 (`src/utils/sharedPersonFields.ts` 새 파일)
같은 사람 정보가 세 군데(업무 tasks / 구직자 foreign_job_seekers / 고객 customers)에 다른 이름으로 저장돼 있어. 아래 표를 한 곳에 정의하고, **아래 1-3의 모든 동기화 함수와 TaskList의 SHARED_PERSON_FIELD_MAP이 이 표를 가져다 쓰게** 바꿔. 함수마다 칸 목록을 따로 적지 마(그래서 지금 이메일·여권번호가 빠져 있어).

| key | 업무(tasks) | 구직자(foreign_job_seekers) | 고객(customers) |
|---|---|---|---|
| name | customerName | name | name |
| nameKor | customerNameKor | nameKor | nameKor |
| gender | customerGender | gender | gender |
| birthDate | customerBirthDate | birthDate | birthDate |
| registrationNumber | registrationNumber | registrationNumber | registrationNumber |
| passportNumber | passportNumber | passportNumber | passportNumber |
| contact | customerContact | contact | contact |
| email | customerEmail | email | email |
| nationality | nationality | nationality | nationality |
| postalCode | customerPostalCode | postalCode | zipCode |
| address | customerAddress | residence | address |
| addressDetail | customerAddressDetail | detailedResidence | detailedAddress |
| visaType | visaType | visaType | visaType |
| stayEndDate | stayEndDate | visaExpiryDate | visaExpiryDate |

```ts
export const SHARED_PERSON_FIELDS = [ { key: 'name', task: 'customerName', seeker: 'name', customer: 'name' }, ... ] as const;
export function pickShared(from: 'task'|'seeker'|'customer', to: 'task'|'seeker'|'customer', src: any, existing?: any): Record<string, any>
```
- `pickShared`: src의 각 공통 칸 값을 to 쪽 이름으로 바꿔 돌려줘. 값은 `applyIfValid(새 값, existing의 값)` 규칙을 따라: **새 값이 비어 있으면 기존 값을 지우지 않음**. 문자열은 trim, visaType은 normalizeVisaType 적용.
- TaskList의 `SHARED_PERSON_FIELD_MAP`은 이 표에서 `{ seekerKey: f.seeker, taskKey: f.task }`로 만들어. postalCode 한 쌍이 늘어나서 14쌍이 돼. 구직 정보 탭의 우편번호 칸도 이제 seekerFormData.postalCode와 연결되고(라벨 파란 볼드 규칙 동일), 구직 쪽 주소 검색 결과는 postalCode도 함께 채워.

## 1-2. 업무 창 안 (위 고객 칸 ↔ 아래 구직 정보 탭)
지금 위→아래 useEffect는 위 값이 비어 있으면 아래 값도 비워 버려. 업무를 열 때 구직자 문서에만 있는 값(특히 이메일)이 사라지고, 저장하면 구직자 문서에서도 지워질 수 있어. 고쳐줘:
1. **열 때 먼저 합치기**: 기존 업무를 열어 구직자 문서를 불러오는 곳(`getSharedJobSeekerTaskFields(seekerData, task)` 다음 setFormData, 그리고 고객/구직자 선택으로 seekerData를 불러오는 2559행 근처)에서, 공통 칸마다 "업무 값이 비어 있고 구직자 값이 있으면 구직자 값으로 채움"을 먼저 적용해. 둘 다 값이 있으면 지금처럼 구직자 값(getSharedJobSeekerTaskFields 규칙)을 써. 이렇게 맞춘 뒤에 위→아래 동기화가 돌게 해서, 열자마자 비는 칸이 없어야 해.
2. `getSharedJobSeekerTaskFields`에 `customerEmail`(← seeker.email)과 `customerPostalCode`(← seeker.postalCode)를 추가해(1-1 표 사용).
3. 창 안에서는 위·아래가 항상 같은 값이어야 해: 어느 쪽에서 입력·수정·지우기를 해도 반대쪽이 바로 같아짐(지금 동작 유지). 구직자 등록을 껐다 켜도 마찬가지.

## 1-3. 저장할 때 다른 문서로 퍼지는 동기화
아래 함수들이 1-1 표의 **14칸 전부**를 옮기게 고쳐(지금은 이메일·여권번호·우편번호가 대부분 빠져 있고, 고객→업무는 5칸만 옮겨).
- `src/services/jobSeekerTaskSyncService.ts`
  - `extractCommonFieldsFromTask` (업무→구직자): email, postalCode 추가.
  - `syncJobSeekerToTasks`의 고객 문서 갱신, `syncTaskToJobSeeker`의 고객 문서 갱신: passportNumber, email, zipCode 추가.
- `src/utils/entitySync.ts`
  - `syncFromJobSeeker` (구직자→업무): passportNumber, customerEmail, customerPostalCode 추가(완료 업무는 지금처럼 건너뜀).
  - `syncFromTask` (업무→구직자): passportNumber, email, postalCode 추가.
  - `syncFromCustomer` (고객 관리 화면 저장 → 구직자·업무):
    - 구직자로: 14칸 전부. 지금처럼 `|| ''`로 빈 값을 덮어쓰지 말고 applyIfValid 규칙으로(빈 값은 기존 유지). gender도 비어 있으면 'male'로 덮지 말고 기존 유지.
    - 업무로: 지금 5칸(이름·연락처·등록번호·체류자격·만료일)뿐 → 14칸 전부. **완료된 업무(isTaskCompleted)는 건너뛰어** 기록을 보존(syncFromJobSeeker와 같은 규칙).
    - 이름만으로 찾는 대체 검색(customerId가 없을 때 name == name)은 동명이인을 잘못 고칠 수 있어. 이름이 같고 **생년월일 또는 등록번호도 같은 문서만** 대상으로 해. 둘 다 비어 있으면 이름만으로는 고치지 마.
- 빈 값 규칙(모든 경로 공통): 다른 문서로 옮길 때 **빈 값은 기존 값을 지우지 않아**(실수로 지워지는 것 방지). 값을 바꾸는 것은 어디서든 그대로 퍼짐.

## 1-4. 1부 완료 확인
1. 구직자 문서에만 이메일이 있는 업무를 열기 → 위 고객 이메일·아래 구직 이메일 둘 다 그 값. 아무것도 안 고치고 저장 → 구직자 이메일 그대로.
2. 업무 창 아래 구직 정보 탭에서 연락처 수정 → 위 칸 즉시 같은 값 → 저장 후 고객 관리, 구직외국인 화면, 같은 사람의 다른 진행 중 업무 모두 새 연락처.
3. 고객 관리 화면에서 여권번호·이메일·주소 수정 → 구직외국인 화면과 진행 중 업무에 반영, 완료 업무는 그대로.
4. 구직외국인 화면에서 생년월일 수정 → 고객·진행 중 업무에 반영.
5. 고객 관리에서 칸을 비우고 저장 → 구직자·업무의 그 칸은 지워지지 않음.
6. 같은 이름의 다른 사람(생년월일 다름)이 있을 때 고객 관리 저장 → 그 사람 문서는 안 바뀜.
7. 업무 창 입력요소 개수 변화 없음(우편번호 칸은 이미 있음).

# 2부. 점수제 계산기 버튼 (업무 창 4탭 기준)

계산기 V2(1편: PointsCalculatorV2, pointsEngine.calculatePoints, Firestore `admin_settings/pointsCalculators/calculators`)는 이미 있어. 여기에 연결·자동선택 데이터와 버튼을 추가해. **계산 결과는 tasks / foreign_job_seekers 문서에 저장하지 마.** 연결·자동선택 규칙을 코드에 하드코딩하지 마(오직 엑셀 시트 → Firestore로).

## 2-1. 데이터: "연결"·"자동선택" 시트
```ts
export interface PointsLinkV2 { visaCode: string; taskKeyword: string; switchOn: string; note?: string; }
export type PointsAutoInput = '나이' | '학력' | 'TOPIK' | 'KIIP' | '연소득' | '현근무기간' | '국내체류기간' | '운전면허';
export interface PointsAutoRuleV2 {
  itemId: string; input: PointsAutoInput; min: number | null; maxExclusive: number | null;
  equals: string; mode: '자동' | '후보'; note?: string;
}
// PointsCalculatorV2 에 links: PointsLinkV2[], autoRules: PointsAutoRuleV2[] 추가 (기존 문서에 없으면 [])
```
- 엑셀 가져오기/내보내기에 선택 시트 2개 추가(없으면 빈 배열).
  - `연결` 1행: 계산기ID, 체류자격, 업무포함문구, 켤스위치, 비고
  - `자동선택` 1행: 계산기ID, 항목ID, 입력값, 최소, 미만, 일치값, 방식, 비고 ("(참고)"로 시작하는 열은 무시)
- 가져오기 검사: 계산기ID·항목ID·켤스위치가 없으면 오류, 입력값·방식이 목록 밖이면 오류, 체류자격이 visaTypes 설정에 없으면 경고.

## 2-2. 매칭·자동선택 함수
`src/utils/pointsEngine.ts`에 추가:
```ts
export function findPointsCalculatorsForTask(calculators, taskContent, visaCode): { calculator: PointsCalculatorV2; switchOn: string[] }[]
```
- enabled 계산기 중 links에 `visaCode`가 **정확히 같고**(대소문자·공백 무시, 상위 약호로 거슬러 올라가지 않음: F-2-71은 F-2-7 아님) `taskKeyword`가 비었거나 taskContent에 포함된 것. 같은 계산기는 하나로 합치고 switchOn은 합집합, 순서는 order. taskContent나 visaCode가 비면 [].

`src/utils/pointsAutoFill.ts` 새 파일:
```ts
export function collectPointsAutoInputs(taskForm: any, seekerForm: any, today = new Date()): { values: PointsAutoInputs; sources: Record<string, string> }
export function buildAutoSelections(calculator, inputs): { selections: Record<string, number>; autoItems; candidateItems; missingInputs }
```
- 입력값 모으기:
  - 나이 = 생년월일(taskForm.customerBirthDate, 없으면 seekerForm.birthDate) 기준 오늘 만 나이. sources 예: "생년월일 1996-04-02 → 만 30세"
  - 학력 = seekerForm.educationLevel ('high'/'associate'/'bachelor'/'master'/'doctor' 또는 한글 → 고졸/전문학사/학사/석사/박사)
  - TOPIK = Number(seekerForm.topikLevel), KIIP = Number(seekerForm.kiipLevel) (0·빈 값은 없음)
  - 연소득 = Number(taskForm.annualIncome) (단위 **만원**)
  - 현근무기간 = seekerForm.workPeriod "yyyy-MM-dd ~ yyyy-MM-dd"(끝 비면 오늘) → 년(소수). 국내체류기간 = seekerForm.residencePeriod 같은 방식.
  - 운전면허 = seekerForm.hasDriverLicense === 'yes' → '있음'
  - 값이 없거나 형식이 깨지면 빼(오류 내지 마).
- 규칙: 숫자는 `min ≤ 값 < maxExclusive`(null이면 제한 없음), 학력·운전면허는 equals 일치.
  - mode '자동': '하나만' 묶음은 맞은 항목 중 점수가 가장 높은 하나만, '여러개' 묶음은 모두, '건수' 묶음·점수 null 항목은 자동선택 안 함.
  - mode '후보': 선택하지 않고 candidateItems에만(같은 묶음에 자동 선택이 있으면 제외).
  - missingInputs = 이 계산기 autoRules에 쓰이는데 값이 없는 입력값.

## 2-3. 계산기 모달
- `PointsCalculator.tsx` props 추가: `calculatorId?`, `initialSwitches?`, `initialSelections?`, `autoInfo?`, `onReloadAuto?`, `embedded?`, `onClose?`. embedded면 계산기 선택 탭 숨기고 그 계산기만.
- 새 `src/components/PointsCalculatorModal.tsx`: 가운데 큰 모달(모바일 전체 화면), 제목 "{체류자격} 점수 계산기", 닫기·ESC. 업무 창 위에 뜨므로 z-index를 업무 모달보다 높게.
- `usePointsCalculators()` 훅: Firestore 한 번 구독해 공유.
- 열면 initialSelections·initialSwitches로 시작해 바로 calculatePoints 결과(총점·통과 여부·허가기간) 표시. 사용자는 자유롭게 바꿀 수 있음.
- 모달 위 안내 띠: "입력된 정보로 N개 항목을 미리 선택했어요"(접이식 목록: 항목 ← sources 설명), 노란 "확인 필요 M개"(항목+비고, 해당 항목 옆 노란 "확인" 배지), 회색 "구직 정보에 입력하면 자동 반영: 연소득, TOPIK", [입력값 다시 불러오기](확인 후 자동 선택으로 재시작). 자동 선택 항목엔 파란 "자동" 배지, 사용자가 바꾸면 배지 제거.

## 2-4. 버튼 위치 (업무 창 4탭에 맞춤)
계산기 메뉴 권한(`immigration-tasks-points-calculator`, menuPermissionUtils의 기존 확인 함수)이 없으면 버튼·아이콘·배지 모두 숨겨. 맞는 계산기가 없으면 아무것도 그리지 마. 둘 이상이면 눌렀을 때 작은 목록 메뉴로 고르게 해.
대상 계산 = `findPointsCalculatorsForTask(calculators, 업무내용, resolveChecklistVisaCode(업무내용, 현재 체류자격, 희망 체류자격))`.

1. **[구직 정보] 탭 맨 위** (구직자 등록 켬일 때): 업무내용(formData.taskContent)에 "체류자격 변경"이 있고 대상 계산기가 있으면, 탭 내용 맨 위 오른쪽에 **"점수제 계산기 · {계산기이름}"** 버튼(파란 테두리, lucide `Calculator` 아이콘). 업무 쪽 희망 체류자격이 비어 있으면 seekerFormData.desiredVisaType으로 대신 찾아.
   - 버튼 아래 작은 회색 한 줄: "자동 계산 210점 / 기준 200점 · 확인 필요 2개". 입력값이 바뀌면 다시 계산(모달을 안 열어도 보임).
   - 누르면 collectPointsAutoInputs(formData, seekerFormData) → buildAutoSelections → 모달.
2. **[구직 정보] 탭 이름 옆 "계산 N점" 배지**: 지금 `seekerFormData.pointsScore`를 읽는데 아무도 값을 넣지 않아 항상 안 보여. 이 값 대신 위 1번의 자동 계산 총점을 보여줘(대상 계산기가 없으면 배지 없음). 저장은 하지 마.
3. **[업무] 탭 요건·제출서류 제목 옆 아이콘**: 주 업무는 `mainEffectiveVisa`·formData.taskContent, 추가 진행 업무는 `subEffectiveVisa`·subTask.taskContent로 매칭. 작은 Calculator 아이콘 버튼(툴팁 "{계산기이름} 열기"). 구직자 등록이 꺼져 있어도 표시하고, 모을 수 있는 값만큼 자동 선택. 연결의 켤스위치는 initialSwitches로.
4. **요건 및 제출서류 조회 화면** `ImmigrationTaskGuide.tsx`: activeVisaCode·taskContent로 결과 영역 제목 오른쪽에 같은 아이콘(자동선택 없이 빈 상태로 열기).
5. **구직외국인 등록·수정 화면**(ForeignJobSeekerFormFields를 업무 창 밖에서 단독으로 쓸 때): 희망 체류자격 칸 오른쪽에 1번과 같은 버튼, 업무내용은 "체류자격 변경"으로 보고 구직자 폼 값만으로 자동 선택.
- 버튼·아이콘·모달은 폼 데이터, 체크 상태, 탭 위치를 바꾸지 않아. 모달을 닫으면 입력 중이던 값 그대로.

## 2-5. 2부 완료 확인 (가져오기_v2_자동선택.xlsx 가져온 뒤)
1. 업무 창: 외국인, 현재 E-9, 희망 E-7-4, 업무 "체류자격 변경허가", 구직자 등록 켬, 생년월일 1996-04-02, 연소득 3200, TOPIK 3, KIIP 4, 현 근무기간 2021-01-01 ~ (끝 비움), 운전면허 있음 → [구직 정보] 탭 맨 위 "점수제 계산기 · E-7-4 숙련기능인력" 버튼과 탭 옆 "계산 N점" 배지. 열면 소득·한국어(KIIP 4단계)·나이·근속이 미리 선택, 운전면허는 "확인 필요".
2. 업무를 "체류기간 연장허가"로 바꾸면 버튼·배지 사라짐.
3. [업무] 탭 요건·제출서류 옆 아이콘 → 같은 계산기가 열림. 구직자 등록 꺼도 아이콘 있음.
4. D-10-2 + "체류자격 변경허가" → 기술창업 계산기가 "D-10-2 기술창업준비로 평가" 스위치 켠 상태로 열림. F-2-71 → 아이콘 없음.
5. 희망 F-2-7, 학력 학사 → 학력은 "확인 필요", 나이·한국어·소득은 자동.
6. 연소득 지우고 열기 → "구직 정보에 입력하면 자동 반영: 연소득".
7. 계산기 권한 없는 계정 → 버튼·아이콘·배지 모두 없음.
8. 모달 열고 닫은 뒤 폼 값·체크 상태·탭 그대로. 업무·구직자 문서에 점수 저장 안 됨.
9. 업무 창 입력요소 개수 변화 없음(버튼만 추가).

# 3부. 업무목록: '구직자만' 버튼 → [전체 | 구직자] 탭

업무목록(TaskList.tsx 목록 화면)의 검색·필터 줄에 있는 **'구직자만' 토글 버튼**(filterJobSeekerOnly)을 없애고, 그 아래(필터 줄과 `{/* Task List */}` 목록 사이)에 탭 2개를 둬.

- 탭: **전체 N | 구직자 N** (UserSearch 아이콘은 구직자 탭에). N은 지금 검색어·상태·업무유형 필터를 적용한 건수(전체 = 구직자 조건만 뺀 건수, 구직자 = 그중 isJobSeeker인 건수).
- 모양은 업무 등록 창의 탭과 같은 스타일: 아래 테두리 `border-b border-neutral-200`, 선택된 탭은 `border-b-2` 밑줄 + 굵은 글씨(전체는 blue, 구직자는 indigo — 등록 창 [구직 정보] 탭 색과 맞춤), 선택 안 된 탭은 neutral-500. 건수는 탭 글자 옆 작은 둥근 숫자.
- 상태는 기존 `filterJobSeekerOnly`를 그대로 써(전체=false, 구직자=true). 필터 로직(`matchesJobSeeker`)은 바꾸지 마.
- 구직자 탭인데 결과가 0건이면 목록 자리에 회색 안내 "조건에 맞는 구직자 업무가 없어요".
- 엑셀 다운로드는 지금처럼 현재 보이는 목록(filteredTasks) 기준.
- 다른 필터·검색·정렬·목록 카드 모양은 바꾸지 마.

## 3부 완료 확인
1. 필터 줄에 '구직자만' 버튼이 없고, 목록 위에 [전체 N | 구직자 N] 탭.
2. 구직자 탭 → 구직자 등록된 업무만, 전체 탭 → 모두. 건수가 실제 목록 수와 같음.
3. 검색어나 상태 필터를 바꾸면 두 탭의 건수가 함께 바뀜.
4. 다크 모드에서도 탭 색·밑줄이 보임.
