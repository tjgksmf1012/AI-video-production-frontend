# Admission Shorts Studio — 충남도립대학교 입시 홍보영상 자동 제작 포털 (Frontend)

충남도립대학교 입학홍보처 및 학과 담당자가 입시 홍보영상(15·20·30초, `16:9` 가로형 / `9:16` 쇼츠형, `720p` / `1080p`)을 **요청 입력·3단계 기획 → AI 영상 생성·진행 추적(`Kling 울트라+` 영상·립싱크) → 검수(버전 비교 · 자막 교정 · 반복 수정/부분 재생성) → 대학 홈페이지 배포**까지 한 곳에서 처리할 수 있는 Next.js 16 프론트엔드 포털입니다.

- **라이브 미리보기 (Vercel 자동 배포)**: https://admission-shorts-studio.vercel.app

## 저장소 분리 구성

| 영역 | 저장소 | 기술 스택 |
| --- | --- | --- |
| **Frontend (본 저장소)** | `https://github.com/tjgksmf1012/AI-video-production-frontend` | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Radix UI, Sonner |
| **Backend API** | `https://github.com/Junyeong0721/AI-video-production-backend` | Spring Boot 4.2.0, Java 21, PostgreSQL `16.16`, Flyway, Spring Security (JWT), `Kling(울트라+)` 영상·립싱크, FFmpeg |

## 최근 변경 사항

| 날짜 | 커밋 / 범위 | 내용 |
| --- | --- | --- |
| 2026-12-12 | 30초 6컷 기본화 · 충남도립대 공식 실사 4장 · Kling 4.0 다중 참조 (`v2.16`) | 신규 제작 기본 길이 `30초(5초×6컷)` 상향(15/20/30초 자유 선택 유지) · 실제 충남도립대 공식 실사 4장(여름 본관 항공 · 봄 전체 캠퍼스 항공 · 게임 3D 실습실 · 예지관 2211호 IoT 실습실) 양쪽 저장소 내장 및 EXIF 제거 · `V5` `request_assets(scene_tag, description)` 영속화 · Step 1 카드별 역할/설명 편집 & **Step 2 AI 코치 사진 스트립** 연동 · 30초 6컷 자동 `photoId` 매핑 및 정규 ID 동기화 · Kling 4.0 `omni-video` 다중 참조(`@ref_1` 장소 + `@ref_2` 인물/첫 말하는 컷 자동 추출 프레임) 및 `CLASSROOM_LAB` 배경 현수막·인물 보호 `shallow depth of field` 가드 |
| 2026-12-12 | 11차 풀스택 통합 QA 전수 패치 (`v2.15.2`) | P0 1·P1 7·P2 7·P3 7 총 22건 일괄 패치: HMAC 미디어 서명 오라클·`-raw.mp4` 차단 · S08 권한 매트릭스 IDOR/자가승인/삭제가드/프론트 전역 UI 일관화 · 10슬롯 기본 프리셋 음성 판별 단일화 · S06 활성 버전 재클릭 이중 자막/워터마크 제거 및 단축키 수정키 가드 · `updateSubtitles` 락/CAS/실패전파 · 테스트 `.env` 격리 · Step 2 한글 라벨/90% 자동완성 · `.hwpx` ZipFile/이미지 헤더 OOM 방어 · 초상권 서버 강제/감사로그 · `POST /publications/{id}/unpublish` 게시 내리기 · 공개 뷰어 자막/감사로그 · `v2.15.2` 버전/의존성/문서 통일 |
| 2026-12-12 | Kling 4.0 Flash 실연동 1호 풀파이프라인 검증 (`v2.15.1`) | `Gyan.FFmpeg 9.1` + Kling 4.0 Flash 실연동(`15 Units` 소모 · 잔여 `622/637 Units`)으로 3유닛 스모크 → 요청 `#381` 3컷 풀 E2E(`14.52s`) → `$0` 클린 마스터 자막 재합성 → `omni-video` `@ref_1` 1컷 부분재생성 검증 및 실전 버그 6종(10슬롯 음성 판별, `xfade/acrossfade` 프레임 싱크, 썸네일 동기화, 브라우저 이중 자막/워터마크 제거) 수정 |
| 2026-12-12 | Kling 4.0 / 4.0 Flash 공식 글로벌 API 전면 전환 · 단가/진단 정합화 (`v2.15`) | 3인 각자 `Trial-Video-Flagship-637Units` 패키지 활성화 확인 후 공식 문서 기반 전면 전환: `https://api-singapore.klingai.com` + 신규 Bearer `KLING_API_KEY` + `POST /text-to-video/{model}` & `POST /omni-video/{model}`(`refer_image` Base64 + `aspect_ratio` + `audio="native"` + WebP/300px 안전 가드) + `GET /tasks?task_ids={id}`(`billing[]` 실과금 반영) + `4.0-flash` 1080p 자동 승격 + `1303` 동시성 백오프 재시도 · 백엔드/프론트 공식 단가(`4.0 720p $0.157/s` · `1080p $0.235/s` · `Flash 720p $0.094/s`) 단일화 · S08 `4.0 Bearer 키 필요` 진단 표시 · 기술문서 5종 최신화(백엔드 91/91 · 프론트 Vitest 25/25) |
| 2026-12-10 | 로컬 GPU LLM 실측 벤치마크 · `exaone3.5:7.8b` 확정 · `APP_LLM_MODE` 분리 (`v2.14.1`) | RTX 4070(8GB) 실기에서 `qwen2.5:7b` vs LG 한국어 특화 `exaone3.5:7.8b` 2개 학과 1:1 벤치마크 수행 후 **`exaone3.5:7.8b` 기본 모델 확정**(`$0` 무료 · 중국어 혼입 제로 · 3안 차별화 우수) · `APP_LLM_MODE=live` 독립 스위치(Kling `stub` 유지하며 프롬프트 LLM만 실연동) · S08 `LLM 실연동 · 영상 STUB` 배지 · 7~8B 프롬프트/음성/절단/한자 방어 가드 6종 강화(백엔드 90/90 · 프론트 Vitest 25/25) · [모델 비교표](./docs/03_AI_영상생성_모델비교_및_파이프라인_가이드.md) 등 기술문서 6종 최신화 |
| 2026-12-09 | 12/9 교수님 회의 피드백 전수 구현 · 조사 산출물 완비 (`v2.14`) | MP4 로컬 다운로드 기본 `ADMIN` 전용 통제(`403`·감사 로그) 및 S08 실시간 체크박스 역할 권한(`V2` `role_permissions_json` · `V1` 17테이블 무변경) · S04 3단 빠른 분류 탭/컬럼 헤더 `↑↓` 정렬/`임시저장` 배지/`일정 알림 · 초안 예약` 명확화 · S06 플레이어 연동 5초 컷 수정 프롬프트(`cutPrompts`) · 타임스탬프+UUID 병행 파일명 · [17개 DB 테이블 1장 치트시트](./docs/06_DB_17개_테이블_1장_요약_치트시트.md) & [자막 STT · VLM 검수 · BM 과금 조사보고서](./docs/07_자막STT_VLM검수_및_BM확장_조사보고서.md) 완비 (백엔드 88/88 · 프론트 Vitest 24/24 · 라이브 풀스택 E2E 검증) |
| 2026-12-09 | 기능명세서 Excel 신설 · 공식 산출물 7종 전량 최신화 (`v2.13.1`) | 비개발자도 쉽게 읽는 [기능명세서 Excel (`v2.13`)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_기능명세서_v2.13.xlsx)(48개 기능·중요도·10항목 코치·보안 매트릭스·자동 집계 대시보드) 신규 작성 및 기존 산출물 6종(WBS·화면설계서·3주 개발계획서 DOCX/PDF·와이어프레임 PPTX)·문서 `02` 전량 `v2.13` 최신화 및 양쪽 저장소 동기화 |
| 2026-12-09 | Google TTS 제거 · 로컬 GPU `Ollama` 10항목 프롬프트 코치 · 보안 3종 (`v2.13`) | 12/8~12/9 확정사항 풀스택 반영: 외부 Google TTS 영구 제거(`KlingNativeAudioAdapter` `$0` 단일화) · 유료 Gemini 기본 제거 및 로컬 GPU `Ollama`/OpenAI 호환 `/chat/completions` 10항목(4분류) 다중 턴 프롬프트 코치(반복 질문·AI 자동 완성·실시간 Kling 프롬프트 프리뷰) · 보안 3종(HMAC-SHA256 만료 서명 미디어 URL 미서명 `403` 차단 · 무손실 바이너리 EXIF/GPS/XMP 자동 제거 + 초상권 동의 체크 · 메모리 바운드 API Rate Limiter `429`) · S08 `v2.13`/Ollama/Kling 네이티브 진단 갱신(백엔드 테스트 87/87 · 프론트 Vitest 20/20 · 라이브 풀스택 E2E 0에러 검증) |
| 2026-12-07 | 10차 풀스택 통합 QA 전수 패치 (`v2.12`) | 37건(P0 1·P1 12·P2 15·P3 9) 일괄 패치: 백엔드 Kling SSRF/리다이렉트 차단·전 Live 어댑터 스트리밍 상한(`BoundedHttpReader`)·Gemini 2.5 `thought` 파트 필터·FFmpeg 클린 마스터(`-raw.mp4`) 자막 이중소각 제거 및 `aresample`/2·3입력 `amix` `:normalize=0`·워커 풀 분리/하트비트·예산 단일 CTE MVCC·`HEAD /files/**` 200 및 FD 누수 해소(테스트 82/82 통과) + 프론트 공개 뷰어 폴백/단축키/끝 시점 자막/`externalUrl` 보안·검수실 9:16 배지 겹침 `0px`/이탈 가드 경합 해소·`SystemRuntimeCard` 경합/`확인 불가`·CSP `https://cnsu.ac.kr` 루트 허용·비인증 `/auth/me` 401 제거·Vitest(`jsdom` + RTL) 18/18 통과 및 라이브 E2E 재검증 완료 |
| 2026-12-07 | 실AI 어댑터·공개 뷰어·런타임 진단·Vitest CI (`v2.11`) | `app.ai.mode=live` 실외부 AI 어댑터 3종(Gemini 기획·Kling JWT/Bearer I2V·Google Cloud TTS) + `MediaStorageService` 스토리지 추상화 + `$0` 자막 FFmpeg 실재합성·BGM 3종 실연결·대표 썸네일 자동 추출(백엔드 테스트 81/81 통과) + 비인증 공개 영상 뷰어(`/shorts/[id]`)·임베드 코드 + S08 관리자 AI·서버 런타임 진단 패널 + 프론트 Vitest 자동 테스트 CI 편입 및 라이브 E2E 검증 |
| 2026-12-07 | 9차 풀스택 통합 QA 전수 패치 (`v2.10`) | 35건(P1 14·P2 13·P3 8, P0 0건 유지) 일괄 패치: 백엔드 HTTP `Range`(`206 Partial Content`) O(1) 스트리밍·단조 ms 토큰 폐기·마지막 관리자 행 락·비활성화 JWT 즉시 무효화·`.hwpx` 본문/팩트 실추출·NUL 방어·`retryFailed`/`cancel`/완료 컷 무과금 재사용·월 예산 중복 예약 해소·`generateProposals` 락 분리·256-stripe 멱등 락·FFmpeg `yuv420p`/무음 오디오 폴백(테스트 73/73 통과) + 프론트 대시보드 즉시 동기화·`popstate` 센티넬 1회 뒤로가기 탈출·스튜디오 Step 2/3/업로드·삭제 잠금·상대경로 업로드 허용·구 토큰 401 세션 보호·모달 클립보드/포커스 복원 및 라이브 풀스택 E2E 6개 시나리오 0에러 검증 |
| 2026-12-07 | 8차 풀스택 통합 QA 전수 패치 (`v2.9`) | 42건(P1 16·P2 18·P3 8, P0 0건 유지) 일괄 패치: 백엔드 세션 토큰 사용자 단위 즉시 폐기·로그인 행 락·AB-BA 데드락 해소·FFmpeg `acrossfade` A/V 싱크 및 Noto CJK 폰트 보존·`retryFailed`/`cancel` 상태 정합화·실발생 비용 즉시 적립·`Idempotency-Key` 동기화·예외/DTO 하드닝(테스트 69/69 통과) + 프론트 StrictMode `/edit?step=2` 질문 자동 로드·`30초→15초` 임시저장·대시보드↔설정 월 지출 일치·폴링 중복 방지·상대경로 MP4 다운로드·모바일 `390px` 헤더 간격 확보(`+27.8px`) 및 라이브 E2E 0에러 검증 |
| 2026-12-06 | 7차 풀스택 통합 QA 전수 패치 (`v2.8`) | 32건(P0~P3) 일괄 패치: 백엔드 비인증 `docs/`·`.srt` 차단·FFmpeg `textfile`/파이프 데드락 해소·`TransactionTemplate` 워커/스케줄러·예산 가드레일·`selectedProposalId` IDOR·`FOR UPDATE` 동시성·Docker/Cloudflare 하드닝(테스트 65/65 통과) + 프론트 검수실 WebVTT `blob:`(CSP 0건)·폴백 재생·`v2` 자동선택·자막 보존·Step 3 이전 질문·실서버 동기화·`.dockerignore` |
| 2026-12-06 | 백엔드 전 API·워커·스케줄러·Docker 완성 (`v2.7`) | `clarify`·`proposals`·`regenerate` 엔드포인트 완성(404 제로), `PipelineJobWorker`(`SKIP LOCKED`)·D-n 자동트리거·예약배포 스케줄러, PDF/DOCX 실추출, SRT/FFmpeg 합성기, 학교 PC용 `Dockerfile`·`docker-compose.yml`·배포 가이드(`docs/05`), 2번 노션(`Kling 버전`) 리뷰 반영(테스트 61/61 통과) |
| 2026-12-06 | 프롬프트 규격 통일 · 실연동 보강 (`v2.6`) | 공백 제외 한국어 `4.2자/초` 대사 규격 단일화, `16:9`/`9:16`·과잠/교복 금지 양측 프롬프트 안전 가드, S03 보충 질문 확장(`q1` 최대 3개·말하는 영상·주인공) 및 백엔드 `clarify_answers_json`/`selected_facts_json` 영속화, `app.ai.kling.*` 환경변수 분리 |
| 2026-12-06 | 비-AI 코어 API 전량 구현 (`v2.3`~`v2.5`) | 백엔드 S02~S07 비-AI API 전량 구현 및 로컬 풀스택 실연동 검증, `request_assets` 메타데이터 정합화, 프롬프트·영상 변화이력 로그(`04`) 신설 및 노션 프롬프트 8대 보완안 도출 |
| 2026-12-05 | 6차 통합 QA (`v2.2`) | 백엔드 보안·JPA 컨버터 패치(`be79f9a`), 프론트 `USE_MOCK_API` Fail-Closed 전환·보안 헤더 6종·실서버 API 계약 정합화·스튜디오/검수실 미디어·상태 버그 수정·모바일 반응형 카드/Popover·KWCAG 2.2 접근성·이미지 80% 경량화 및 취약점 0건 달성 |
| 2026-12-05 | 프론트 `Kling` 통일 · MP4 보강 | 웹 화면 UI 문구·예상 단가 `Kling(울트라+)` 통일, 교복 오출력 방지 프롬프트 반영, `.env.example` UTF-8 복구, 상대 경로 MP4/썸네일 보정 및 `<video>` 길이 동기화 |
| 2026-12-05 | `b855ff0` (패치노트 · 저장소명) | [문서 변경 이력 패치노트](./docs/00_문서_변경이력_패치노트.md) 신설(`v1.0`~`v2.1.2`), 프론트 저장소명 `AI-video-production-frontend`로 통일 |
| 2026-12-05 | `9c3cd7f` (문서 최신화) | 12/3~12/4 회의 확정사항(`Kling 울트라+` 영상·립싱크 통합, 1단계 핵심 E2E 집중, PostgreSQL `16.16`, 백엔드 S01·S08 구현 현황)을 산출물 6종·기술문서 3종·README에 프론트·백엔드 동일 반영 |
| 2026-12-03 | `9c6923e` (5차 QA) | `/requests` URL 쿼리 화이트리스트 검증, `Ctrl+K`·알림 이탈 가드 및 `ESC` 초점 복귀, 스튜디오 수정 모드 자동저장·동기 더블클릭 잠금, `localStorage` 활성 관리자 자가 복구 |
| 2026-12-03 | `1d1da88` (4차 QA) | 관리자 본인 역할 변경·마지막 관리자 잠금 차단, 검수실 `v2↔v1` 덮어쓰기 방지·전역 이탈 가드, 대시보드 KPI↔목록 1:1 일치, 비로그인 `/login?next=` 복귀, 알림 스마트 라우팅 |
| 2026-12-03 | `bb3e48b` | 원본 산출물 6종 최신화 및 프론트·백엔드 `docs/` 동기화 |

## 주요 화면 (S01 ~ S08)

- **S01 로그인 (`/login`)**: 교내 이메일(`@cnsu.ac.kr`) 로그인, 비밀번호 표시 토글, Caps Lock 경고, 5회 실패 잠금 및 초기화 요청, 최초 로그인 강제 비밀번호 변경, 딥링크(`/login?next=`) 복귀
- **S02 홈 대시보드 (`/`)**: 작업 현황 KPI 바(대기열·예약 건수 분리), 2027 입시 일정, 원화 우선 월간 AI 예산 트래커(80%/100% 경고), 최근 영상 풀블리드 썸네일/목록 뷰
- **S03 새 영상 만들기 (`/requests/new`, `/requests/[id]/edit`)**: 3단계 스마트 제작(14개 학과 프리셋 · Drag & Drop 문서/사진 · 공용 사진함 · 신규/수정 모드 3초 자동 임시저장 · AI 기획 질문 · 3안 시안 비교·컷별 사진 매핑 · `?duplicate=` 복제 진입)
- **S04 제작 현황 · 자동 규칙 (`/requests`)**: 14개 학과/11개 상태 필터, 250ms 디바운스 검색, `10/20/50개씩 보기`, URL 상태 동기화(화이트리스트 검증), 요청 복제, 목록 CSV, 일괄 삭제, 입시일정 D-n 자동 생성 규칙
- **S05 진행 현황 (`/requests/[id]/progress`)**: 5단계 연결 수평 스텝퍼 + 수직 타임라인, 5초 자동 폴링, 중간 결과물(대본·음성 미리듣기) 즉시 확인, 실패 단계 재시도
- **S06 검수실 (`/requests/[id]/review`)**: 고정 `16:9`·`9:16` 다크 플레이어, 키보드 단축키(`Space`, `←`/`→`), `v1↔v2` 단어 단위 인라인 Diff, 무료(0원) 2줄 자막 교정, 클릭 시 해당 시점으로 이동하는 `[MM:SS]` 타임스탬프 의견, 승인/반려/부분 재생성 모달
- **S07 배포 관리 · 공개 뷰어 (`/publications`, `/shorts/[id]`)**: 즉시/예약 배포, 대학 홈페이지 공유 URL 발행 및 안전 클립보드 복사, 비인증 공개 영상 뷰어(`/shorts/[id]` · 임베드 `<iframe>` 코드·자막 토글·AI 표기), MP4 다운로드, 예약 취소, 이력 CSV
- **S08 시스템 설정 (`/admin/settings`)**: 사용자 계정(`@cnsu.ac.kr` 도메인 검증·본인/마지막 관리자 보호·잠금 해제·임시 비밀번호 발급), 입시 일정 마스터, 비용 가드레일·AI 기본법 필수 표기 정책, **AI·FFmpeg·스토리지·워커 실시간 런타임 진단**, 역할별 권한 매트릭스, 감사 로그

## 설치 및 실행 방법

### 1) Spring Boot 실제 백엔드 연동 모드 (기본값 · Fail-Closed)
백엔드 저장소(`AI-video-production-backend`, PostgreSQL `16.16`)를 `./gradlew bootRun`으로 실행한 뒤, 프론트 `.env.local`을 복사해 실행합니다.
```bash
# 1. 환경변수 파일 복사 (기본값: NEXT_PUBLIC_USE_MOCK=false)
cp .env.example .env.local

# 2. 의존성 설치 및 개발 서버 실행
npm install
npm run dev
```
```env
NEXT_PUBLIC_USE_MOCK=false
NEXT_PUBLIC_API_BASE_URL=http://localhost:8080/api/v1
```
*(현재 백엔드 `main` 기준 S01~S08 **전체 REST API 100% + `pipeline_jobs` 비동기 워커 + D-n/예약배포 스케줄러**가 실서버 연동됩니다. 외부 AI 키가 없는 상태에서는 기본 `app.ai.mode=stub`으로 전 구간 E2E 동작하며, 추후 `ai/adapter/` 3개 인터페이스에 실 API 키 기반 구현체만 추가하면 즉시 실AI 모드로 전환됩니다.)*

### 2) 로컬 단독 미리보기 모드 (백엔드 없이 UI 확인)
`.env.local`에 `NEXT_PUBLIC_USE_MOCK=true`를 명시적으로 설정한 경우에만 로컬 목업 스토어로 동작합니다.
- 로컬 접속: `http://localhost:3000`
- 로컬 미리보기 테스트 계정:
  - 관리자: `admin@cnsu.ac.kr` / `cnsu2027!`
  - 요청자: `requester@cnsu.ac.kr` / `cnsu2027!`
  - 검수자: `reviewer@cnsu.ac.kr` / `cnsu2027!`

## 검증 명령

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## 문서 목록

### 문서 변경 이력 (패치노트)
- [00. 문서 변경 이력 · 패치노트 (`v1.0` ~ `v2.15.2`)](./docs/00_문서_변경이력_패치노트.md)

### 공식 프로젝트 산출물 (9종 최신화 · 2026-12-09 `v2.13`)
- **[인쇄용 기능명세 및 추진 현황 보고서 — A4 5장 (DOCX · 신규)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_기능명세_및_추진보고서_v2.13.docx)** · **[바로 인쇄용 (PDF)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_기능명세_및_추진보고서_v2.13.pdf)**
- **[기능명세서 — 전체 48기능 · 중요도 · 10항목 코치 · 보안 매트릭스 (XLSX · 신규)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_기능명세서_v2.13.xlsx)**
- [3주 개발계획서 (DOCX)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_시스템_3주_개발계획서.docx) · [3주 개발계획서 (PDF)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템__3주_개발계획서.pdf)
- [개발 일정표 WBS (XLSX)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_개발%20일정표(WBS)_20251202.xlsx)
- [화면설계서 상세문서 (DOCX)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_화면설계서_상세문서_20261202.docx)
- [화면설계서 화면목록 · 항목정의 (XLSX)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_화면설계서_화면목록_항목정의_20261202.xlsx)
- [화면설계서 와이어프레임 (PPTX)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_화면설계서_와이어프레임_20261202.pptx)

### 개발 · 연동 기술 문서
- [01. Spring Boot 4.2.0 백엔드 연동 요청서](./docs/01_SpringBoot_백엔드_연동_요청서.md)
- [02. PostgreSQL Flyway DDL 및 Spring Boot DTO 가이드](./docs/02_PostgreSQL_Flyway_DDL_및_SpringBoot_DTO_가이드.md)
- [03. AI 영상생성 모델 비교 및 파이프라인 가이드](./docs/03_AI_영상생성_모델비교_및_파이프라인_가이드.md)
- [04. 프롬프트 · 영상 변화 이력 로그 및 12/9 미팅 리뷰 자료](./docs/04_프롬프트_및_영상_변화이력_로그.md)
- [05. 학교 상시 가동 서버 PC 배포 및 운영 가이드](./docs/05_학교서버_배포_및_운영_가이드.md)
- [06. PostgreSQL 17개 테이블 1장 요약 치트시트 (팀원 암기용 · 신규)](./docs/06_DB_17개_테이블_1장_요약_치트시트.md)
- [07. 자막 STT · 로컬 VLM 검수 · BM 과금 및 확장 아이디어 조사보고서 (신규)](./docs/07_자막STT_VLM검수_및_BM확장_조사보고서.md)
- [PostgreSQL Flyway 초기 DDL (`V1__init.sql`, 17개 테이블 무변경)](./docs/sql/V1__init.sql) · [역할 권한 확장 DDL (`V2__system_policy_role_permissions.sql`)](./docs/sql/V2__system_policy_role_permissions.sql)
