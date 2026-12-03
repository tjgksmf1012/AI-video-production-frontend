# 충남도립대학교 입시 홍보영상 포털 — Spring Boot 백엔드 연동 요청서

- **작성일**: 2026-12-03
- **프론트엔드 저장소**: `https://github.com/tjgksmf1012/admission-shorts-studio` (Next.js 16 · Vercel 배포)
- **백엔드 대상 저장소**: `https://github.com/Junyeong0721/AI-video-production-backend` (`kr.cnsu.shortsapi`)
- **백엔드 현재 세팅 확인 결과**:
  - Spring Boot `4.2.0` / Java `21` / Gradle (`rootProject.name = 'shortsapi'`)
  - 이미 추가된 의존성: `webmvc`, `data-jpa`, `flyway` + `flyway-database-postgresql`, `postgresql`, `security`, `validation`, `lombok`, `devtools`

> **결론부터 요약**: 프론트엔드(Next.js)는 표준 HTTP REST JSON(`/api/v1/**`)으로만 통신하므로 백엔드가 FastAPI에서 **Spring Boot(Java 21)** 로 바뀌어도 연동에 전혀 문제가 없습니다. 아래 **공통 규약(CORS·인증·Enum·JSON camelCase)** 과 **엔드포인트 명세**만 맞춰주시면 바로 실서버 연동이 가능합니다.

---

## 1. 백엔드 세팅 시 먼저 추가/확인 부탁드리는 항목

### 1.1 `build.gradle` 추가 권장 의존성
현재 기본 스타터(JPA, Flyway, Security, Validation, WebMVC, PostgreSQL)는 깔끔하게 세팅되어 있습니다. 아래 4가지만 단계에 맞춰 추가해 주세요.

1. **Swagger / OpenAPI 자동 문서화** (프론트 TypeScript 타입 자동 동기화용)
   - `org.springdoc:springdoc-openapi-starter-webmvc-ui` (Spring Boot 4 호환 버전) → `/v3/api-docs` 노출
2. **JWT 인증** (HttpOnly 쿠키 또는 `Authorization: Bearer` 발급용)
   - `io.jsonwebtoken:jjwt-api`, `jjwt-impl`, `jjwt-jackson` (또는 Spring Security JWT/Session)
3. **S3 호환 오브젝트 스토리지 (MinIO / AWS S3 / Cloudflare R2)**
   - `software.amazon.awssdk:s3` — 참고 사진·PDF·최종 MP4 Presigned Upload/Download URL 발급용
4. **참고 문서 텍스트 추출 (Phase 2)**
   - `org.apache.pdfbox:pdfbox` (PDF), `org.apache.poi:poi-ooxml` (DOCX) — 또는 LLM 문서 파싱 API 연동

### 1.2 필수 공통 규약 (프론트엔드 `src/lib/api/client.ts` 기준)

| 항목 | 규약 | 비고 |
| --- | --- | --- |
| **Base Path** | `/api/v1` (로컬 기본 포트 `8080`) | 프론트 환경변수 `NEXT_PUBLIC_API_BASE_URL`로 주입 |
| **JSON 네이밍** | **camelCase** (`desiredPublishDate`, `totalCostUsd`) | Jackson 기본 설정 그대로 사용 (프론트 `src/types/domain.ts`, `src/lib/api/types.ts`와 1:1 일치) |
| **목록 응답 호환** | `T[]` 또는 Spring Data `Page<T>` (`{ content: T[] }`) 또는 `{ items: T[] }` | 프론트 `unwrapListResponse`가 3가지 포맷을 모두 자동 언래핑 |
| **날짜/시각 포맷** | ISO-8601 KST 또는 `YYYY-MM-DD` / `YYYY-MM-DD HH:mm` | `Asia/Seoul` 기준 |
| **CORS 허용 Origin** | `http://localhost:3000`, `https://admission-shorts-studio.vercel.app`, `https://*.vercel.app` | **`allowCredentials(true)` 필수**, 허용 메서드 `GET,POST,PUT,PATCH,DELETE,OPTIONS`, 헤더 `Authorization,Content-Type` |
| **세션 만료 응답** | 미인증 / 토큰 만료 시 **HTTP `401 Unauthorized`** 반환 | 프론트 `apiFetch`가 401 수신 시 자동으로 재로그인 모달 표시 (잠긴 계정은 `423` 또는 `code: "ACCOUNT_LOCKED"`) |
| **에러 응답 형식** | `{ "code": "BUDGET_EXCEEDED", "message": "요청당 비용 상한을 초과했습니다." }` | Spring `ProblemDetail` (`detail`/`title`) 또는 `{ code, message, fieldErrors }` 모두 자동 파싱 |

### 1.3 인증 · 보안 요구사항 (Spring Security)
- **비밀번호 저장**: `BCryptPasswordEncoder` 해시 저장
- **로그인 실패 잠금**: 비밀번호 5회 연속 실패 시 계정 `status = LOCKED` 전환, 관리자가 잠금 해제(`/admin/users/{id}/unlock`)
- **최초 로그인 / 초기화 비밀번호 강제 변경**:
  - 신규 사용자 등록 또는 관리자의 비밀번호 초기화 시 `mustChangePassword = true` 설정
  - 프론트엔드는 `mustChangePassword: true`를 받으면 비밀번호 변경 모달을 강제로 띄워 `POST /api/v1/auth/change-password`를 호출합니다.
- **크로스 도메인 쿠키 주의 (Vercel ↔ Spring Boot 배포 시)**:
  - HttpOnly 쿠키 인증을 쓰실 경우 운영 환경에서 `Set-Cookie: SameSite=None; Secure; HttpOnly; Path=/` 설정이 필요합니다(HTTPS 필수).
  - 초기 연동이 번거로우면 `Authorization: Bearer <accessToken>` 방식도 프론트 `apiFetch`가 이미 지원합니다.

---

## 2. 반드시 일치해야 하는 공통 Enum 코드값

프론트엔드 [`src/types/domain.ts`](../src/types/domain.ts)와 문자열이 정확히 같아야 합니다.

- **`UserRole`**: `REQUESTER` (요청자) | `REVIEWER` (검수자) | `ADMIN` (관리자)
- **`UserStatus`**: `ACTIVE` | `INACTIVE` | `LOCKED`
- **`RequestStatus` (11종)**:
  - `DRAFT` (임시저장)
  - `PROPOSAL_READY` (시안 선택 대기)
  - `QUEUED` (제작 대기열)
  - `GENERATING` (만드는 중)
  - `REVIEW_PENDING` (검수 대기)
  - `REJECTED` (수정 요청됨)
  - `FAILED` (생성 실패)
  - `PUBLISH_PENDING` (배포 대기)
  - `PUBLISH_SCHEDULED` (배포 예약)
  - `PUBLISHED` (배포 완료)
  - `CANCELED` (취소)
- **`PipelineStep` (5단계)**: `SCRIPT` | `TTS` | `CLIPS` | `SUBTITLE` | `COMPOSE`
- **`StepStatus`**: `PENDING` | `RUNNING` | `DONE` | `FAILED`
- **`ScriptMode`**: `AI` | `MANUAL`
- **`SubtitleStyleCode`**: `clean_white` | `highlight_yellow` | `navy_bar`
- **`RejectReasonCode`**: `SCRIPT_ERROR` | `VOICE_UNNATURAL` | `SUBTITLE_SYNC` | `VIDEO_QUALITY` | `OTHER`

---

## 3. 화면별 필수 REST API 명세 (`/api/v1`)

### 3.1 인증 · 사용자 (S01 · 공통 헤더)
| Method | Endpoint | 권한 | 설명 / 핵심 Payload |
| --- | --- | --- | --- |
| `POST` | `/auth/login` | 공개 | Req: `{ email, password, remember }` → Res: `{ user: UserSummary, accessToken? }` |
| `POST` | `/auth/logout` | 로그인 | 쿠키 삭제 / 리프레시 토큰 무효화 (`204`) |
| `GET` | `/auth/me` | 로그인 | 현재 로그인 사용자 `UserSummary` 반환 |
| `POST` | `/auth/change-password` | 로그인 | Req: `{ currentPassword, newPassword }` → 성공 시 `mustChangePassword=false` |
| `POST` | `/auth/password-reset-request` | 공개 | Req: `{ email }` → 관리자에게 초기화 알림 생성 |

### 3.2 홈 대시보드 · 알림 (S02)
| Method | Endpoint | 권한 | 설명 |
| --- | --- | --- | --- |
| `GET` | `/dashboard/summary` | 로그인 | 상태별 건수(`generating`, `reviewPending`, `publishPending`, `published`, `failed`), 월간 누적 비용(`monthlySpentUsd`, `monthlyBudgetUsd`), 최근 영상 목록 |
| `GET` | `/notifications` | 로그인 | 역할·본인 기준으로 스코핑된 알림 목록 |
| `PATCH` | `/notifications/{id}/read` | 로그인 | 단건 읽음 처리 |
| `POST` | `/notifications/read-all` | 로그인 | 전체 읽음 처리 |

### 3.3 새 영상 만들기 · 3단계 스마트 제작 (S03)
| Method | Endpoint | 권한 | 설명 / 핵심 Payload |
| --- | --- | --- | --- |
| `POST` | `/requests` | REQUESTER, ADMIN | 요청 생성(`DRAFT` / `PROPOSAL_READY` / `QUEUED`). `title`, `dept`, `purpose`, `durationSec(15|20|30)`, `scriptMode`, `scriptText`, `ttsVoice`, `subtitleStyle`, `showAiWatermark`, `desiredPublishDate` |
| `PUT` | `/requests/{id}` | 본인(DRAFT/PROPOSAL_READY/REJECTED), ADMIN | 요청 수정 및 반려 건 재제출 |
| `POST` | `/requests/{id}/duplicate` | REQUESTER, ADMIN | 기존 요청을 복제해 새 `DRAFT` 생성 후 반환 |
| `POST` | `/requests/{id}/documents` | 본인, ADMIN | `multipart/form-data` (필드명 **`file`**, `PDF/DOCX/HWP/HWPX/TXT`, ≤15MB) → `{ id, name, sizeLabel, facts: string[] }` |
| `DELETE` | `/requests/{id}/documents/{docId}` | 본인, ADMIN | 첨부 문서 삭제 (`204`) |
| `POST` | `/uploads/presign` | REQUESTER, ADMIN | Req: `{ fileName, contentType, sizeBytes }` → Res: `{ uploadUrl, publicUrl, fileKey?, headers? }` (프론트가 `uploadUrl`로 직접 `PUT`) |
| `POST` | `/requests/{id}/clarify` | 본인, ADMIN | Req: `{ title, dept, purpose, durationSec, documentIds }` → Res: `{ extractedSummary?, extractedFacts?, questions: [{ id, question, mode, maxSelect, hint, chips }] }` |
| `POST` | `/requests/{id}/proposals` | 본인, ADMIN | Req: `{ title, dept, purpose, durationSec, scriptMode, scriptText, selectedFacts, clarifyAnswers }` → Res: `{ status: "PROPOSAL_READY", proposals: ProposalVariant[], generationCostUsd? }` |
| `PATCH` | `/requests/{id}/proposals/{proposalId}` | 본인, ADMIN | Req: `{ scenes: [{ sceneNo, narrationKo, photoId }] }` — 컷별 대본 수정 · 사용자 사진 매핑 |
| `POST` | `/requests/{id}/proposals/{proposalId}/select` | 본인, ADMIN | 최종 시안 확정 → `ContentRequestItem` 반환 (`status = QUEUED`, 파이프라인 잡 등록) |

### 3.4 제작 현황 · 자동 생성 규칙 (S04)
| Method | Endpoint | 권한 | 설명 |
| --- | --- | --- | --- |
| `GET` | `/requests` | 로그인 | 쿼리: `q`, `dept`, `status`, `sort(latest|date|cost)`, `page`, `size(10|20|50)` (`REQUESTER`는 본인 요청만 반환) |
| `GET` | `/requests/{id}` | 본인 / REVIEWER / ADMIN | 요청 단건 상세 (단계·버전·자막·검수이력 포함, **REQUESTER 타인 요청 403 차단 필수**) |
| `DELETE` | `/requests/bulk` | 본인(삭제가능상태), ADMIN | Req: `{ ids: number[] }` — `GENERATING`, `PUBLISH_SCHEDULED`, `PUBLISHED`는 삭제 차단 |
| `POST` | `/requests/{id}/cancel` | 본인, ADMIN | `QUEUED` 상태 요청 취소 → `CANCELED` |
| `GET` / `POST` / `PUT` / `DELETE` | `/triggers`, `/triggers/{id}` | ADMIN | 입시일정 기준 `D-n` 자동 생성 규칙 CRUD |
| `PATCH` | `/triggers/{id}/toggle` | ADMIN | Req: `{ active: boolean }` → 자동 생성 규칙 ON/OFF 토글 |

### 3.5 진행 현황 · 파이프라인 추적 (S05)
| Method | Endpoint | 권한 | 설명 |
| --- | --- | --- | --- |
| `GET` | `/requests/{id}/progress` | 본인 / REVIEWER / ADMIN | 5초 폴링 대상. `status`, `totalCostUsd`, `steps[5]`(`step`, `status`, `attempts`, `costUsd`, `durationSec`, `log`, `previewText`, `error`, `audioPreviewUrl?`) |
| `POST` | `/requests/{id}/retry` | ADMIN | `FAILED` 단계부터 수동 재시도 (`costLimitUsd` 초과 시 400 차단) |

### 3.6 검수실 (S06)
| Method | Endpoint | 권한 | 설명 |
| --- | --- | --- | --- |
| `PATCH` | `/requests/{id}/versions/{version}/subtitles` | REVIEWER, ADMIN | 자막 오타 수정 후 `$0` 경량 재합성 (`cues: SubtitleCue[]`) |
| `POST` | `/requests/{id}/review` | REVIEWER, ADMIN | Req: `{ decision: "APPROVED" | "REJECTED", reasonCode?, comment? }` → 승인 시 `PUBLISH_PENDING`, 반려 시 `REJECTED` |
| `POST` | `/requests/{id}/regenerate` | REVIEWER, ADMIN | Req: `{ target: "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE", comment? }` → 비용 상한 체크 후 `QUEUED` |
| `GET` | `/requests/{id}/versions/{version}/download` | 본인 / REVIEWER / ADMIN | Res: `{ downloadUrl: string, filename?: string }` — 최종 MP4 Presigned Download URL |

### 3.7 배포 관리 (S07)
| Method | Endpoint | 권한 | 설명 |
| --- | --- | --- | --- |
| `GET` | `/publications` | ADMIN | 배포 이력 (`q`, `page`, `size`) |
| `POST` | `/publications` | ADMIN | Req: `{ requestId, mode: "IMMEDIATE" | "SCHEDULED", scheduledAt? }` → 즉시 시 `PUBLISHED` + 게시용 `externalUrl` 발급, 예약 시 `PUBLISH_SCHEDULED` |
| `POST` | `/publications/{id}/cancel` | ADMIN | 예약 배포 취소 → 요청 상태를 `PUBLISH_PENDING`으로 복귀 |

### 3.8 시스템 설정 (S08)
| Method | Endpoint | 권한 | 설명 |
| --- | --- | --- | --- |
| `GET` / `POST` / `PATCH` | `/admin/users`, `/admin/users/{id}` | ADMIN | 사용자 목록·등록·정보 수정 |
| `PATCH` | `/admin/users/{id}/status` | ADMIN | Req: `{ status: "ACTIVE" \| "INACTIVE" }` — 계정 활성/비활성 전환 |
| `POST` | `/admin/users/{id}/unlock` | ADMIN | 5회 실패 잠금 해제 |
| `POST` | `/admin/users/{id}/reset-password` | ADMIN | 1회용 임시 비밀번호 발급 (응답에 1회만 반환 + `mustChangePassword=true`) |
| `GET` / `POST` / `PUT` / `DELETE` | `/admin/schedules`, `/admin/schedules/{id}` | ADMIN | 입시 일정 마스터 CRUD (연결된 자동 트리거가 있으면 삭제 차단) |
| `GET` / `PUT` | `/admin/policy` | ADMIN | `costLimitUsd`, `monthlyBudgetUsd`, `aiWatermarkEnabled`, `enforceAiWatermark`, `aiWatermarkText` |
| `GET` | `/admin/audit-logs` | ADMIN | 감사 로그 조회 (`q`, `page`, `size`) |

---

## 4. DB(Flyway) 및 AI 영상 생성 파이프라인 설계 제안

1. **Flyway 마이그레이션 (`src/main/resources/db/migration/V1__init.sql`)**
   - 핵심 테이블: `users`, `content_requests`, `request_documents`, `request_assets`, `request_proposals`, `pipeline_jobs`, `job_steps`, `video_versions`, `reviews`, `publications`, `admission_schedules`, `auto_triggers`, `notifications`, `system_policies`, `audit_logs`
2. **비동기 AI 영상 렌더링 처리 구조 (추천)**
   - **방식 1 (단일 Spring Boot)**: PostgreSQL `pipeline_jobs` 테이블을 큐로 사용해 `@Scheduled` + `SELECT ... FOR UPDATE SKIP LOCKED`로 폴링 → Spring `RestClient`로 LLM(OpenAI/Gemini) · TTS(Google Chirp3/CLOVA) · 영상(fal.ai Kling 3.0) 호출 → FFmpeg CLI(`ProcessBuilder`)로 최종 합성 후 S3 업로드.
   - **방식 2 (하이브리드 — 권장)**: Spring Boot는 인증·권한·CRUD·예약 스케줄러·비용 가드레일·DB 상태 관리를 전담하고, 무거운 FFmpeg/AI 파이프라인만 별도 Python 워커 프로세스(같은 PostgreSQL + S3 공유)로 실행하면 개발 속도와 안정성이 모두 높습니다.

---

## 5. 추천 협업 구현 순서 (프론트엔드 단계적 연동)

| 단계 | 백엔드 구현 목표 | 프론트엔드 연동 확인 |
| --- | --- | --- |
| **1단계 (핵심 MVP)** | Flyway 스키마 + `Security/JWT/CORS` + `/auth/*` + `/requests` CRUD + `/dashboard/summary` | Vercel/로컬 프론트에서 실 로그인 및 요청 생성·목록·필터 연동 |
| **2단계 (AI 제작 & 검수)** | S3 Presigned 업로드 + `/documents`, `/clarify`, `/proposals` + 5단계 파이프라인 워커 + `/progress`, `/review` | 3단계 스마트 제작 → 5초 폴링 → 검수실 실제 MP4 재생·승인 연동 |
| **3단계 (배포 & 운영)** | `/publications` (즉시/예약) + `/triggers` 스케줄러 + `/admin/*` + 감사 로그 | 홈페이지 URL 발행, 예산 경고, 계정 잠금 해제 등 전 기능 완성 |

> **프론트엔드 실서버 연동 방법 (하드코딩 0건 전환)**  
> 프론트엔드 저장소의 [`src/lib/api/`](../src/lib/api/) 모듈(`client.ts`, `types.ts`, `auth.ts`, `requests.ts`, `publications.ts`, `admin.ts`)에 위 모든 엔드포인트 호출 코드가 이미 구현되어 있습니다.  
> - 기본값(`NEXT_PUBLIC_USE_MOCK=true`): Vercel 미리보기·시연용 단독 모드  
> - 실서버 연동(`NEXT_PUBLIC_USE_MOCK=false` + `NEXT_PUBLIC_API_BASE_URL=http://localhost:8080/api/v1` 또는 운영 API 주소): 하드코딩 더미 데이터 없이 100% 실제 Spring Boot API 요청/응답으로 즉시 작동합니다.
