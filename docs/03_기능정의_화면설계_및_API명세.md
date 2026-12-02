# 입시 홍보쇼츠 자동 제작 시스템 — 개정 기능정의·화면설계 및 API 명세 (v1.2)

- **버전**: v1.2 (FastAPI + Next.js 모노레포 `admission-shorts-studio` 기준)
- **목적**: 프론트엔드(Next.js) · 백엔드(FastAPI) · AI 파이프라인(Python) 간 **단일 진실 공급원(SSOT)** 으로 12/4 OpenAPI 확정 및 MSW 목 서버 구축에 즉시 활용

---

## 1. 공통 상태 머신 및 권한(RBAC) 매트릭스

### 1.1 콘텐츠 요청 상태 전이 (9개 상태 전체 정의)

```mermaid
stateDiagram-v2
    [*] --> DRAFT: 임시저장 (S03)
    [*] --> QUEUED: 즉시제출 / 자동트리거
    DRAFT --> QUEUED: 수정 후 제출
    DRAFT --> CANCELED: 삭제/취소
    QUEUED --> GENERATING: Worker 선점 (SKIP LOCKED)
    QUEUED --> CANCELED: 요청 취소 (S04)
    GENERATING --> REVIEW_PENDING: 5단계 합성 완료
    GENERATING --> FAILED: 자동재시도(1회) 후 실패
    FAILED --> GENERATING: 관리자 재시도 (S05)
    REVIEW_PENDING --> PUBLISH_PENDING: 승인 (S06)
    REVIEW_PENDING --> REJECTED: 반려 (S06, 자동 큐 X)
    REVIEW_PENDING --> GENERATING: 부분 재생성 (S06, version+1)
    REJECTED --> QUEUED: 요청자 수정 후 재제출 (S03, version+1)
    PUBLISH_PENDING --> PUBLISHED: 즉시/예약 배포 완료 (S07)
```

| 상태 코드 | 한글 표시명 | 배지 색상 | 설명 |
| --- | --- | --- | --- |
| `DRAFT` | 임시저장 | Gray | 작성 중 미제출 상태 (S03 수정·삭제 가능) |
| `QUEUED` | 대기 | Blue | 큐 등록 완료, 워커 대기 중 (취소 가능) |
| `GENERATING` | 생성중 | Indigo(펄스) | AI 5단계 파이프라인 실행 중 |
| `REVIEW_PENDING` | 검수대기 | Amber | 생성 완료, 검수자 확인 대기 |
| `REJECTED` | 반려 | Rose/Red | 검수 반려됨 (요청자 S03 수정 후 재제출 대기) |
| `FAILED` | 생성실패 | Red | 1회 자동 재시도 후 실패 (관리자 수동 재시도) |
| `PUBLISH_PENDING` | 배포대기 | Teal | 검수 승인 완료, 배포 대기 |
| `PUBLISHED` | 배포완료 | Emerald | 홈페이지 게시용 URL 발행 완료 |
| `CANCELED` | 취소됨 | Zinc | 사용자 취소 |

### 1.2 역할별 화면 접근 및 액션 권한 (RBAC)

| 화면 ID | Next.js 라우트 | 요청자 (`REQUESTER`) | 검수자 (`REVIEWER`) | 관리자 (`ADMIN`) |
| --- | --- | --- | --- | --- |
| **S01** 로그인 | `/login` | 접근 (비로그인) | 접근 (비로그인) | 접근 (비로그인) |
| **S02** 메인 대시보드 | `/` | 본인 요청 중심 조회 | 전체 현황(검수대기 강조) | 전체 현황 + 트리거·비용 |
| **S03** 요청 등록/수정 | `/requests/new`, `/requests/[id]/edit` | 신규·임시저장·본인 반려건 수정 | 불가 | 가능 |
| **S04** 요청현황 / 트리거 | `/requests` | 본인 요청 조회·취소 (트리거 탭 숨김) | 전체 조회 (트리거 탭 숨김) | 전체 조회·취소 + **트리거 CRUD·토글** |
| **S05** AI 생성 진행상태 | `/requests/[id]/progress` | 본인 요청 진행상태 조회 | 전체 조회 | 전체 조회 + **실패 단계 재시도** |
| **S06** 검수 / 미리보기 | `/requests/[id]/review` | **본인 건 읽기전용 미리보기·반려사유** | **승인·반려·부분재생성·자막교정** | **승인·반려·부분재생성·자막교정** |
| **S07** 배포 관리 | `/publications` | 본인 승인건 조회·URL 복사·다운로드 | 조회 | **배포 실행·예약·취소·URL/다운로드·CSV** |
| **S08** 시스템 설정 | `/admin/settings` | 접근 불가 (403) | 접근 불가 (403) | **사용자(잠금해제·초기화)·입시일정·권한·비용·AI표기** |

---

## 2. 화면별 개정 상세 설계 (S01 ~ S08)

### S01. 로그인 (`/login`)
- 아이디(사번/이메일, 필수), 비밀번호(마스킹, 필수), 로그인 상태 유지, 로그인 버튼, 비밀번호 재설정 요청 링크.
- 로그인 성공 시 전원 `S02(/)` 진입 후 역할별 대시보드·사이드바 분기.
- 5회 연속 실패 시 `423 Locked` 계정 잠금 안내 (관리자 S08에서 잠금 해제).

### S02. 메인 대시보드 (`/`)
- 역할별 상태 건수 요약 카드 (클릭 시 S04 해당 상태 필터 이동).
- 최근 요청 10건 테이블 (상태별 최적 화면 자동 라우팅: `DRAFT`/`REJECTED`→S03 수정, `QUEUED`/`GENERATING`/`FAILED`→S05, `REVIEW_PENDING`+→S06).
- 자동트리거 예정 일정 위젯(향후 14일), 상단 알림함 벨(미읽음 뱃지 + 드롭다운 + 전체 읽음), 신규 요청 바로가기 버튼.

### S03. 콘텐츠 요청 등록 / 수정 (`/requests/new`, `/requests/[id]/edit`)
- 콘텐츠 제목(필수, 2~100자), 제작 목적/타겟(필수, 10~500자), 영상 길이(`15`/`20`/`30`초, 필수), 화면비율(`16:9` 고정 표시, DB `aspect_ratio='16:9'`).
- 대본 입력방식(`AI`/`MANUAL`, 필수) + **조건부 필수** 대본 직접입력(`MANUAL` 시 노출 + 길이별 실시간 글자수 카운터: 15초 65~85자/최대100자, 20초 90~115자/최대130자, 30초 135~175자/최대200자).
- 참고 이미지 업로드(MVP 이미지만 허용: JPG/PNG/WebP, 최대 3장, 장당 10MB, Presigned PUT + 진행률 + 용도 `I2V_REF`/`ENDING_CARD`).
- TTS 음성 선택(필수 + 샘플 `<audio>` 미리듣기), 자막 스타일 3종 시각적 카드 프리뷰(필수), AI 생성 표기 체크박스(기본 ON, 2026 AI 기본법 대응), 희망 배포일, 요청자 자동기입.
- 수정 모드(`/requests/[id]/edit`): `REJECTED` 건 진입 시 상단에 이전 반려사유·검수의견 배너 표시.

### S04. 요청현황 / 자동트리거 관리 (`/requests`)
- **탭 1(요청 목록)**: 전체 9개 상태 필터, 제목/요청자 검색, 페이지네이션, `DRAFT`/`QUEUED` 취소, 상태별 상세 이동.
- **탭 2(자동트리거, 관리자 전용)**: 규칙 목록(트리거명·기준 입시일정·D-n·활성 토글·최근 실행일), 등록/수정/삭제 모달.

### S05. AI 생성 진행상태 모니터링 (`/requests/[id]/progress`)
- **5단계 스텝바**: `① SCRIPT(대본)` → `② TTS(음성)` → `③ CLIPS(Kling 3.0 클립)` → `④ SUBTITLE(자막)` → `⑤ COMPOSE(FFmpeg 합성)`.
- `QUEUED`/`GENERATING`일 때만 **5초 주기 자동 폴링**(탭 비활성 시 중단, 완료/실패 시 자동 종료).
- 예상 잔여 시간, 누적 생성 비용(`$X.XX / 상한 $10.00`), 단계별 접이식 로그, 관리자 `[실패 단계 재시도]`, 완료 시 `[검수 화면 이동]`.

### S06. 콘텐츠 검수 / 미리보기 (`/requests/[id]/review`)
- **좌측(60%)**: 16:9 `<video crossOrigin="anonymous">` 플레이어(WebVTT `<track>` + HTTP Range 탐색), 버전 셀렉터(`v1`, `v2`...), 누적 비용 표시, 원본 요청정보 요약.
- **우측(40%)**:
  - **동기화 대본/자막 타임라인**: 재생 시간 하이라이트 + 클릭 시 seek + **[자막 텍스트 빠른 교정]**(오타 수정 후 FFmpeg만 \$0 재합성).
  - **검수 액션(`REVIEWER`/`ADMIN`, `REVIEW_PENDING` 시)**: 검수의견, 반려사유 드롭다운(반려 시 필수), `[승인]`, `[반려]`(자동 큐 X), `[부분 재생성 요청]`(요소별 연쇄 규칙 및 예상 추가 비용 안내).
  - **이전 검수 이력 목록**.

### S07. 배포 관리 (`/publications`)
- **배포대기 목록(`PUBLISH_PENDING`)**: 홈페이지 게시(URL 발행, MVP 활성) + YouTube/Instagram(2차 연동 예정 비활성), 즉시/예약 배포, `[배포 실행]`, `[MP4 다운로드]`.
- **배포 이력 테이블**: URL 복사, MP4 다운로드, 예약 건 `[배포 취소]`, `[이력 CSV 다운로드]`.

### S08. 시스템 설정 (`/admin/settings`, 관리자 전용)
- **탭 1(사용자 관리)**: CRUD + **`[잠금 해제]`** + **`[비밀번호 초기화]`** + 비활성화.
- **탭 2(입시일정 마스터)**: CRUD (연결된 활성 트리거 존재 시 삭제 경고).
- **탭 3(권한 매트릭스 · 정책 · 비용 · 감사로그)**: 역할별 권한 조회, 요청당 비용 상한 및 월간 누적 AI 비용 요약, AI 표기 워터마크 문구/기본값 설정, 변경 이력 조회.

---

## 3. DB 스키마 요약 (PostgreSQL 16, Alembic 관리 — 12개 테이블)

기존 11개 테이블(`users`, `content_requests`, `request_assets`, `jobs`, `generated_assets`, `reviews`, `publications`, `admission_schedules`, `auto_triggers`, `notifications`, `audit_logs`)에 운영 정책(비용 상한, AI 워터마크 문구) 저장용 `system_policies` 테이블 1개를 추가해 총 12개 테이블로 구성한다.
- `content_requests`: `aspect_ratio VARCHAR(10) DEFAULT '16:9'`, `show_ai_watermark BOOLEAN DEFAULT TRUE`, `current_version INT DEFAULT 1`, `total_cost_usd NUMERIC(10,4) DEFAULT 0` 보강.
- `jobs`: `step`, `status`, `version`, `attempts`, `run_after`, `locked_by`, `locked_at`, `payload(JSONB)`, `result(JSONB — fal.ai request_id 포함)`, `cost_usd`, `logs(TEXT)`, `error(TEXT)`.

---

## 4. 개정 REST API 명세 (FastAPI Base Path: `/api/v1`)

> FastAPI가 `/openapi.json` 및 `/docs`를 자동 생성하며, 프론트엔드는 `scripts/sync-openapi.ps1`로 TypeScript 타입을 동기화한다.

### 4.1 인증 (`/api/v1/auth`)
| Method | Endpoint | 용도 |
| --- | --- | --- |
| `POST` | `/api/v1/auth/login` | 로그인 (Access Token + HttpOnly Refresh Cookie, 5회 실패 시 `423`) |
| `POST` | `/api/v1/auth/refresh` | Access Token 재발급 |
| `POST` | `/api/v1/auth/logout` | 로그아웃 (쿠키 삭제) |
| `GET` | `/api/v1/auth/me` | 현재 로그인 사용자 정보·역할 조회 |
| `POST` | `/api/v1/auth/password-reset` | 비밀번호 재설정 요청 |

### 4.2 대시보드 · 알림 · 메타 (`/api/v1`)
| Method | Endpoint | 용도 |
| --- | --- | --- |
| `GET` | `/api/v1/dashboard/summary` | S02 상태별 건수, 최근 10건, 예정 트리거, (관리자) 월간 비용 |
| `GET` | `/api/v1/notifications` | 알림 목록 및 미읽음 수 |
| `POST` | `/api/v1/notifications/{id}/read` | 알림 단건 읽음 |
| `POST` | `/api/v1/notifications/read-all` | 알림 전체 읽음 |
| `GET` | `/api/v1/meta/options` | TTS 음성(샘플 URL), 자막 스타일 3종, 반려사유 코드 |

### 4.3 업로드 · 요청 · 자동트리거 (`S03`, `S04`)
| Method | Endpoint | 용도 |
| --- | --- | --- |
| `POST` | `/api/v1/uploads/presign` | 참고 이미지 직접 업로드용 Presigned PUT URL 발급 |
| `POST` | `/api/v1/requests` | 요청 등록 (`submit: false`→`DRAFT`, `true`→`QUEUED` + `jobs` 등록) |
| `GET` | `/api/v1/requests` | 요청 목록 (상태 필터 9종, 검색 `q`, `mine_only`, 페이지네이션) |
| `GET` | `/api/v1/requests/{id}` | 요청 단건 상세 (S03 임시저장/반려 수정 불러오기) |
| `PUT` | `/api/v1/requests/{id}` | 임시저장·반려건 수정 및 재제출 |
| `DELETE` | `/api/v1/requests/{id}` | 임시저장(`DRAFT`) 삭제 |
| `POST` | `/api/v1/requests/{id}/cancel` | 대기 요청(`QUEUED`) 취소 |
| `GET/POST/PUT/DELETE` | `/api/v1/triggers`, `/api/v1/triggers/{id}` | 자동트리거 규칙 CRUD (관리자) |
| `PATCH` | `/api/v1/triggers/{id}/toggle` | 자동트리거 활성/비활성 토글 (관리자) |

### 4.4 진행상태 · 검수 · 재생성 (`S05`, `S06`)
| Method | Endpoint | 용도 |
| --- | --- | --- |
| `GET` | `/api/v1/requests/{id}/progress` | S05 5단계 진행상태, 예상 잔여시간, 단계별 로그, 누적 비용 |
| `POST` | `/api/v1/jobs/{job_id}/retry` | 실패 단계 수동 재시도 (관리자) |
| `GET` | `/api/v1/requests/{id}/preview` | S06 영상 URL, VTT 자막 URL, 씬 대본, 버전 목록, 비용, 검수이력 |
| `POST` | `/api/v1/requests/{id}/review` | 승인(`APPROVED`) / 반려(`REJECTED`, 사유 필수) |
| `POST` | `/api/v1/requests/{id}/regenerate` | 부분/전체 재생성 (`SCRIPT`/`TTS`/`CLIPS`/`SUBTITLE`) |
| `PATCH` | `/api/v1/requests/{id}/subtitles` | 자막 텍스트 수동 교정 후 FFmpeg 경량 재합성 |
| `GET` | `/api/v1/requests/{id}/download` | 최종 MP4 Presigned 다운로드 URL 발급 |

### 4.5 배포 관리 · 시스템 설정 (`S07`, `S08`)
| Method | Endpoint | 용도 |
| --- | --- | --- |
| `POST` | `/api/v1/requests/{id}/publish` | 즉시/예약 배포 실행 (홈페이지 URL 발행) |
| `GET` | `/api/v1/publications` | 배포 이력 조회 |
| `POST` | `/api/v1/publications/{id}/cancel` | 예약 배포 취소 |
| `GET/POST/PUT` | `/api/v1/admin/users`, `/api/v1/admin/users/{id}` | 사용자 관리 (관리자) |
| `POST` | `/api/v1/admin/users/{id}/unlock` | 5회 실패 잠금 계정 해제 |
| `POST` | `/api/v1/admin/users/{id}/reset-password` | 임시 비밀번호 초기화 |
| `GET/POST/PUT/DELETE` | `/api/v1/admin/admission-schedules`, `/{id}` | 입시일정 마스터 CRUD |
| `GET` | `/api/v1/admin/permissions` | 역할별 권한 매트릭스 조회 |
| `GET/PUT` | `/api/v1/admin/policies` | 비용 상한, AI 워터마크 기본 정책 조회/수정 |
| `GET` | `/api/v1/admin/costs/summary` | 월간·요청별 AI 생성 비용 요약 |
| `GET` | `/api/v1/admin/audit-logs` | 시스템 설정 변경 이력 조회 |
