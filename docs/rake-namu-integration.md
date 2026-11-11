# RAKE → NAMU 등록회사 연동

RAKE의 공유 결과에서 연락 체크 + 채용 여부 ‘채용’이 저장될 때, NAMU의 Firebase `jobs`에 `source: direct`, 상태 ‘등록’인 회사 공고를 생성합니다. 기존 채용정보 화면의 ‘등록회사’와 ‘전체’ 탭에서 볼 수 있습니다. RAKE 설치 파일을 바꾸거나 직원 PC에 Firebase 관리자키를 넣을 필요가 없습니다.

## 동작

- Supabase `rake_shared_jobs_v2`에서 ‘채용’으로 바뀐 시점에만 비동기 HTTP 전송합니다. 미연락/미채용/보류, 단순 메모 수정, 사이트 조회에는 전송하지 않습니다.
- 문서 ID는 출처 프로젝트와 고용24 공고 번호에서 결정합니다. 여러 PC와 재전송이 같은 공고를 중복 생성하지 않습니다.
- 동일한 링크가 기존 등록회사에 있으면 새로 생성하지 않습니다. 회사명이 같아도 공고가 다르면 별도 공고로 취급합니다.
- 이미 등록한 NAMU 회사의 상태·내용은 RAKE 재전송으로 덮어쓰지 않습니다. RAKE에서 보류로 변경하거나 초기화해도 NAMU 회사를 삭제하지 않습니다.
- 회사명, 채용제목, 근무지, 모집직종, 급여, 근무시간, 식사/기숙사, 담당자와 전화/휴대전화/팩스/이메일, 공고 링크, 원래 등록일시를 전달합니다. 내부 연락 메모는 전달하지 않습니다.
- 로그인 안내·미확인 값은 정보로 전달하지 않습니다. ‘1식’만으로 점심이라고 추정하지 않고 원문을 설명에 보존합니다. 알 수 없는 기숙사를 제공으로 표시하지 않습니다.
- NAMU 목록은 기존 수동 새로고침 방식입니다. 이 연동으로 화면마다 Firebase 실시간 읽기 구독을 추가하지 않습니다.

## 최초 설정 — 운영자가 1회 수행

1. 이 변경사항을 검토한 후 NAMU 저장소에 반영합니다. 아직 활성화된 연동이 아닙니다.
2. Vercel의 NAMU 프로젝트 환경변수에 `RAKE_NAMU_WEBHOOK_SECRET`을 추가합니다. 암호관리자 등으로 만든 **32자 이상의 무작위 값**을 사용합니다. `VITE_`로 시작하면 안 됩니다. 값을 GitHub·채팅·RAKE 설정에 넣지 않습니다.
3. 서버의 기존 `FIREBASE_SERVICE_ACCOUNT_KEY` 또는 `GOOGLE_APPLICATION_CREDENTIALS_JSON`을 사용합니다. JSON 서비스 계정이며 NAMU의 프로젝트 `gen-lang-client-0366722618`과 데이터베이스 `ai-studio-namu-bc5ab363-86fc-4648-84aa-9b64eb678387`에 쓰기 권한이 필요합니다. 이미 기존 서버 기능에서 사용하는 환경변수가 있으면 재사용합니다. 공개 Firebase API key로 대체하지 않습니다.
4. 환경변수가 적용되도록 NAMU를 다시 배포합니다. 설정이 없거나 인증값이 다르면 가져오기 요청은 거절됩니다.
5. Supabase 프로젝트 `zdrhxeolpyymmuxcdvap`의 **Vault**에 이름 `rake_namu_webhook_secret`, 값은 2번과 **같은 값**인 항목을 저장합니다. 비밀값은 SQL 파일에 쓰지 않습니다.
6. Supabase SQL Editor에서 `docs/rake-namu-supabase.sql` 전체를 **한 번** 실행합니다. 기존 회사나 연락 기록을 삭제하지 않고, 기존 ‘채용’ 회사들을 일괄 전송하지도 않습니다. Vault 및 현재 RAKE v2 구조가 맞지 않으면 변경을 중단합니다.
7. 앞으로 RAKE에서 실제 대상 공고를 ‘채용’으로 저장한 뒤 NAMU의 채용정보에서 새로고침 → ‘등록회사’를 확인합니다. 웹사이트에서 수정한 값이 유지되는지도 확인합니다.

설정한 비밀값이나 서비스 계정 키를 채팅에 보내지 마세요.

## 실패 확인과 선택 재전송

`docs/rake-namu-status.sql`은 최근 30개 요청의 상태만 읽습니다. 연락처나 비밀값을 출력하지 않습니다. `queued`는 발송 요청이 접수된 상태이며, 최종 전송 성공을 뜻하지 않습니다. HTTP 200이 확인되어야 전달 완료입니다. 응답 기록은 pg_net 보관기간이 지나면 사라질 수 있습니다.

- `401`: 두 곳의 비밀값 확인
- `503`: Vercel 연동 비밀값·Firebase 관리자 설정·로그 확인
- `not_configured`: Vault의 비밀값 확인
- `queue_failed`: pg_net 설정 확인

이 버전은 백그라운드 자동 재시도 작업을 생성하지 않습니다. 실패한 공고 또는 도입 전 이미 ‘채용’인 공고는 관리자가 **선택해서** 재전송합니다. SQL Editor의 운영자 계정에서는 아래 함수를 사용합니다. `work24:...`는 해당 공고의 실제 키로 바꿉니다.

```sql
select public.rake_namu_enqueue('work24:실제공고키');
```

RAKE 로그인 세션으로 호출하는 `rake_namu_retry`는 승인된 관리자만 사용할 수 있습니다. 직원 계정에는 내부 전송 함수와 전송 기록 테이블 권한을 주지 않습니다.

## 연결 중지

추가 전송을 중지하려면 운영자가 아래 한 줄을 실행합니다. 이미 NAMU에 등록된 회사는 유지됩니다.

```sql
alter table public.rake_shared_jobs_v2 disable trigger rake_namu_hired;
```

## 검증과 범위

`node --test tests/rake-company.test.mjs`

- 등록회사 구조 매핑, 정확한 링크와 출처 검증, 헤더 인증, 미설정 거절, 비채용 요청의 Firebase 접근 방지
- 반복/동시 전송 생성 1회, 사이트 수정 보존, 기존 동일 링크 중복 방지
- 근무시간 오전/오후 파싱, 미확인 복리후생, 담당자 연락처 보존, 내부 메모 제외
- 로컬 PostgreSQL/PLpgSQL에서 트리거, Vault 미설정 기록, 관리자 재전송, 권한 제한, 큐 실패 시 채용 저장 유지, 안전한 재설치와 상태 조회 검증
- TypeScript/TSX 문법 변환과 Vercel 경로 우선순위 검증

PostgreSQL 검증은 pg_net과 Vault를 모의 구성으로 대체했습니다. 운영 Supabase/Firebase에 접속하거나 회사 데이터를 실제 전송하지 않았으며, NAMU 전체 빌드/배포와 운영 종단간 검증은 배포 환경 설정 후 확인해야 합니다.

참고: [Supabase pg_net](https://supabase.com/docs/guides/database/extensions/pg_net), [Supabase Vault](https://supabase.com/docs/guides/database/vault), [Firestore transactions](https://firebase.google.com/docs/firestore/manage-data/transactions).
