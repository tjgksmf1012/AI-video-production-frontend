# 입시 홍보쇼츠 자동 제작 시스템 — 개정 기능정의·화면설계 및 API 명세 (v2.0)

- **버전**: v2.0 (AI 기획 질문 · PDF/DOCX/HWPX 참고 문서 · **3가지 시안 스토리보드 선택 → Kling I2V** · 실무 UX 고도화 반영)
- **목적**: 백엔드(FastAPI) · AI 파이프라인(Python) · 프론트엔드(Next.js) 간 단일 진실 공급원(SSOT)

---

## 1. 업그레이드된 영상 제작 흐름 (3단계 스마트 제작)

```mermaid
flowchart LR
    A["1. 기획 입력 (S03)\n주제 · 학과 프리셋\n참고문서(PDF/HWPX) · 사진(최대 6장)"]
    B["2. AI 기획 질문 (선택)\n문서 핵심팩트 추출\n객관식 칩 2~3개 보충 질문"]
    C["3. 3가지 시안 비교·선택\nA/B/C 콘셉트 대본 + 키프레임 이미지\n(FLUX.1 · 약 5~10초 · ~$0.03~$0.22)\n특정 컷 사진 교체 · 대본 수정"]
    D["4. 최종 영상 렌더링 (S05)\nTTS 길이 측정 → Kling 3.0 I2V\n→ 자막 동기화 → FFmpeg 합성"]
    E["5. 검수·배포 (S06→S07)\nv1↔v2 비교 · $0 자막 교정\n승인 → URL 발행 · MP4 다운로드"]

    A --> B --> C --> D --> E
    A -.->|"빠른 제작(건너뛰기)"| C
```

---

## 2. 공통 상태 머신 (10개 상태) 및 권한(RBAC)

### 2.1 콘텐츠 요청 상태 전이 (`RequestStatus`)

| 상태 코드 | 표시명 | 설명 |
| --- | --- | --- |
| `DRAFT` | 임시저장 | 작성 중 (S03 이어쓰기 · 삭제 가능) |
| `PROPOSAL_READY` | **시안 선택 대기** | **3가지 콘셉트 시안(대본+키프레임) 생성 완료, 사용자 선택 대기** |
| `QUEUED` | 대기 | 최종 시안 확정 후 DB 큐 등록 완료 (취소 가능) |
| `GENERATING` | 만드는 중 | 5단계 파이프라인 실행 중 (`SCRIPT→TTS→CLIPS→SUBTITLE→COMPOSE`) |
| `REVIEW_PENDING` | 검수 대기 | 영상 완성, 검수자 확인 대기 |
| `REJECTED` | 수정 요청됨 | 검수 반려 (자동 큐 X — 요청자가 S03 수정 후 재제출) |
| `FAILED` | 생성 실패 | 1회 자동 재시도 후 실패 (관리자 수동 재시도) |
| `PUBLISH_PENDING` | 배포 대기 | 검수 승인 완료, 배포 대기 |
| `PUBLISHED` | 배포 완료 | 홈페이지 게시용 URL 발행 완료 |
| `CANCELED` | 취소됨 | 사용자 취소 |

### 2.2 역할별 화면 접근 권한
- **요청자 (`REQUESTER`)**: S01, S02(본인 중심), S03(등록·시안선택·임시저장·반려 수정), S04(본인 목록·취소), S05(본인 진행), S06(본인 읽기전용 미리보기·반려사유 확인), S07(본인 승인건 URL 복사·다운로드)
- **검수자 (`REVIEWER`)**: S01, S02(전체·검수 강조), S04(전체 조회), S05(전체 조회), **S06(승인·수정요청·부분재생성·$0 자막 교정)**, S07(조회)
- **관리자 (`ADMIN`)**: 전 화면(S01~S08) + 자동트리거 CRUD·실패 재시도·배포 실행/예약/취소·계정 잠금 해제·비용 상한·AI 표기 정책

---

## 3. DB 스키마 요약 (PostgreSQL 16, Alembic — 14개 테이블)

기존 12개 테이블에 **참고 문서 파싱(`request_documents`)** 과 **3가지 콘셉트 시안(`request_proposals`)** 2개 테이블을 추가한다.

- `content_requests`: `aspect_ratio('16:9')`, `show_ai_watermark`, `current_version`, `total_cost_usd`, **`clarify_qa_json`**, **`selected_proposal_id`**
- `request_assets`: 참고 사진 (**최대 6장**, 장당 10MB), `asset_role`(`I2V_REF`/`ENDING_CARD`), **`display_order`**, **`mapped_scene_no`**
- **`request_documents` (신규)**: `id`, `request_id`, `file_name`, `file_url`, `mime_type`, `size_bytes`, `parse_status`, `extracted_text`, `summary_json` (일정·장학금·전형비율·핵심키워드 구조화)
- **`request_proposals` (신규)**: `id`, `request_id`, `variant_code` (`A`/`B`/`C`), `concept_name`, `tone`, `scenes_json` (씬별 한국어 대본 + 영문 프롬프트 + FLUX 키프레임 URL + 사용자 사진 매핑), `is_selected`, `cost_usd`
- `jobs`, `generated_assets`, `reviews`, `publications`, `admission_schedules`, `auto_triggers`, `users`, `notifications`, `audit_logs`, `system_policies` (기존 v1.2 유지)

---

## 4. 화면별 기능 & 실무 UX 필수 스펙 (S01 ~ S08)

### 공통 실무 UX 필수 기능 (전 화면 적용)
1. **텍스트 다이어트 + `(i)` 호버·클릭 겸용 팝오버 (NN/g 기준)**:
   - 라벨은 1~2단어(`사진`, `참고 문서`, `AI 표기`), 필수 수치는 짧은 인라인(`1/6`, `20초`), 상세 안내·법적 배경은 `(i)` 아이콘(마우스 호버 + 클릭/터치 모두 지원)에 수납.
2. **플로팅 최상단 이동 버튼 (`↑`)**: 스크롤 300px 이상 시 우하단에 부드럽게 노출, 클릭 시 최상단 스무스 스크롤.
3. **목록 표준 UX (S04 · S07 · S08)**:
   - **보기 개수 선택 (`10 / 20 / 50개씩 보기`)** + 현재 범위 표시(`전체 48건 중 1–20`) + 페이지네이션
   - **정렬 (`최신순` · `희망배포일순` · `상태순` · `비용순`)**
   - **URL 쿼리 동기화 (`?status=...&q=...&size=20&page=1&sort=latest`)** — 상세 화면 갔다 뒤로가기 눌러도 필터·페이지 유지
   - **적용 필터 칩 & `[필터 초기화]`**, **체크박스 일괄 액션 바** (임시저장 일괄 삭제, 승인건 일괄 다운로드 등)
4. **작업 보호 & 피드백 UX**:
   - 작성 중 페이지 이탈 경고 + 자동 임시저장, 제출/승인/배포 버튼 중복 클릭 방지(이중 과금 차단)
   - 삭제·비활성화 시 **실행 취소(Undo) 토스트**, 복사 버튼 1.5초 `✓ 복사됨` 피드백, 스켈레톤 로딩, `Ctrl+K` 빠른 검색.

### 화면별 핵심 개정 사항
- **S03 새 영상 만들기 (`/requests/new`, `/requests/[id]/edit`)**:
  - **Step 1 (입력)**: 학과 프리셋(충남도립대 13개 학과) + 제목/목적 + **참고 문서(`PDF/DOCX/HWP/HWPX/TXT`, 최대 3건)** + **사진(`JPG/PNG/WebP`, 최대 6장, 드래그 순서변경·클릭 확대 라이트박스)** + 길이/목소리/자막/AI표기(우측 슬림 인스펙터).
  - **Step 2 (AI 질문 — 선택)**: `[AI 질문 받기]` 클릭 시 첨부 문서에서 추출한 핵심 팩트 확인 + 최대 3개의 객관식 칩 질문 응답 (건너뛰기 가능).
  - **Step 3 (3가지 시안 비교·선택)**: A/B/C 3가지 콘셉트 시안(대본 + 컷별 16:9 키프레임 이미지)을 나란히 비교 → 1개 선택 → 원하면 특정 컷을 내 학교 사진으로 교체하거나 대본 수정 → **`[이 시안으로 영상 만들기]`** 클릭(Kling 3.0 I2V 시작!).
- **S04 제작 현황 · 자동트리거 (`/requests`)**: 10개 상태 필터, 10/20/50개씩 보기, 정렬, URL 상태 유지, 일괄 삭제(임시저장), 관리자 자동트리거 D-n 실제 실행 예정일 자동 계산 표시.
- **S05 진행상태 (`/requests/[id]/progress`)**: 5단계 트랙, 5초 폴링(네트워크 단절 시 자동 재연결 배너), 완료된 앞 단계 결과물(대본·음성·클립) 즉시 언락, 상단 글로벌 백그라운드 진행 칩 연동.
- **S06 검수실 (`/requests/[id]/review`)**: 다크 16:9 플레이어(`Space`/`←`/`→`/`M`), 장면 마커 스크럽 바, `v1 ↔ v2` 한 화면 비교, 자막 클릭 Seek & **인라인 오타 교정(`$0` FFmpeg 재합성)**, 투명한 부분 재생성 비용 표기.
- **S07 배포 관리 (`/publications`)**: 배포 대기 + 10/20/50개씩 보기 이력 + 원클릭 URL 발행·복사 + MP4 다운로드 + 예약 취소 + CSV 내보내기.
- **S08 시스템 설정 (`/admin/settings`)**: 사용자(잠금 해제·비번 초기화), 입시일정 마스터, 월간 AI 비용 요약·요청당 상한·AI 표기 정책·권한 매트릭스·감사로그.

---

## 5. 개정 REST API 명세 (FastAPI Base Path: `/api/v1`)

### 기존 v1.2 API + 신규 v2.0 스마트 제작 API (+6종)

| Method | Endpoint | 용도 | 주요 요청/응답 |
| --- | --- | --- | --- |
| `POST` | `/api/v1/requests/{id}/documents` | **참고 문서 업로드 & 즉시 텍스트/팩트 추출** | Multipart(`PDF/DOCX/HWP/HWPX/TXT`, ≤15MB) → `{ id, fileName, extractedCharCount, facts: { dates[], benefits[], keywords[] } }` |
| `DELETE` | `/api/v1/requests/{id}/documents/{doc_id}` | 첨부 문서 삭제 | `204 No Content` |
| `POST` | `/api/v1/requests/{id}/clarify` | **AI 기획 보충 질문 생성 (최대 3문항 칩)** | Req: `{ title, purpose, durationSec, documentIds[] }` / Res: `{ extractedSummary, questions: [{ id, question, chips[], allowCustom }] }` |
| `POST` | `/api/v1/requests/{id}/proposals` | **3가지 콘셉트 시안(대본 + FLUX 키프레임) 생성** | Req: `{ clarifyAnswers[], durationSec, styleHint? }` / Res: `{ status: 'PROPOSAL_READY', proposals: [A, B, C], generationCostUsd }` |
| `PATCH` | `/api/v1/requests/{id}/proposals/{proposal_id}` | 시안 선택 전 대본 미세 수정 · 특정 컷에 학교 사진 매핑 | Req: `{ scenes: [{ sceneNo, narrationKo, visualPromptEn, overrideAssetId? }] }` |
| `POST` | `/api/v1/requests/{id}/proposals/{proposal_id}/select` | **최종 시안 확정 → Kling 3.0 I2V 파이프라인 시작** | `status` → `QUEUED`, `jobs` 초기 등록, 예상 원가 반환 |

*(※ 인증 `/auth/*`, 대시보드 `/dashboard/summary`, 알림 `/notifications/*`, 메타 `/meta/options`, 업로드 `/uploads/presign`, 요청 목록 `GET /requests?status=&q=&page=1&size=20&sort=latest`, 진행 `/progress`, 검수 `/preview`/`/review`/`/regenerate`/`/subtitles`/`/download`, 트리거 `/triggers/*`, 배포 `/publications/*`, 관리자 `/admin/*`는 v1.2 명세를 그대로 유지하며 `size ∈ {10, 20, 50}` 및 `sort` 파라미터를 표준 지원한다.)*
