# Admission Shorts Studio — AI기반 입시홍보영상 자동 생성 시스템

입시 홍보쇼츠 영상(16:9, 15~30초)의 **요청/자동트리거 → 5단계 AI 생성 파이프라인(LLM · 한국어 TTS · fal.ai Kling 3.0 · 자막 · FFmpeg) → 웹 검수/미리보기 → 배포 관리**를 자동화하는 풀스택 모노레포입니다.

## 아키텍처 요약

- **Frontend (`frontend/`)**: Next.js 16 (App Router, TypeScript), Tailwind CSS v4, shadcn/ui, TanStack Query v5, React Hook Form + Zod, MSW
- **Backend API & Scheduler (`backend/app/api`, `scheduler/`)**: FastAPI (Python 3.12), SQLAlchemy 2.0, Alembic, Pydantic v2, JWT + RBAC
- **DB 경량 큐 & Worker (`backend/app/worker/`)**: PostgreSQL 16 `jobs` 테이블 + `SELECT ... FOR UPDATE SKIP LOCKED` (별도 Redis/SQS 없음)
- **AI Pipeline (`backend/app/pipeline/`)**:
  1. `SCRIPT` — LLM 대본 + 영문 비주얼 프롬프트 + 3~6씬 JSON 생성
  2. `TTS` — 한국어 음성 합성 및 씬별 길이(ms) 측정
  3. `CLIPS` — `fal.ai` Kling 3.0 Standard (`generate_audio: false`, 3~15초 가변 길이) 클립 생성 및 S3/MinIO 즉시 이관
  4. `SUBTITLE` — 문장 길이 기반 SRT / WebVTT 생성
  5. `COMPOSE` — FFmpeg 클립 연결·음성 믹스·자막 번인·AI 생성 표기 워터마크·`faststart` MP4 출력
- **Storage (`infra/minio/`)**: S3 호환 오브젝트 스토리지 (로컬 MinIO + CORS/Range 설정)

## 디렉터리 구조

```text
admission-shorts-studio/
├── .github/workflows/ci.yml        # FE(typecheck/lint) + BE(ruff/pytest) CI
├── docs/                           # 기획 검토 리포트, 개정 계획서·WBS, 화면/API 명세, AI 리서치
├── frontend/                       # [C 담당] Next.js 16 포털 (S01~S08)
├── backend/                        # [A·B 담당] FastAPI API + DB 큐 워커 + 5단계 AI 파이프라인
│   ├── app/
│   │   ├── core/                   # config, database, security, storage
│   │   ├── models/                 # SQLAlchemy ORM 12개 테이블
│   │   ├── schemas/                # Pydantic v2 DTO (OpenAPI 자동 생성)
│   │   ├── api/v1/                 # 화면별 REST API 라우터 (S01~S08)
│   │   ├── services/               # 비즈니스 로직·상태 전이·비용 상한
│   │   ├── scheduler/              # 입시일정 D-n 자동트리거 & 예약배포 스케줄러
│   │   ├── worker/                 # PostgreSQL SKIP LOCKED 경량 큐 워커
│   │   └── pipeline/               # [B 담당] 독립 실행·테스트 가능한 5단계 AI 핸들러
│   ├── alembic/                    # DB 마이그레이션
│   └── tests/                      # pytest 단위/통합 테스트
├── infra/minio/                    # 로컬 MinIO 버킷·CORS 초기화
├── scripts/                        # OpenAPI → TypeScript 타입 동기화 스크립트
└── docker-compose.yml              # PostgreSQL + MinIO + API + Worker + Frontend 원클릭 실행
```

## 팀 역할 및 협업 경계 (3명 · 16영업일)

| 담당 | 역할 | 주요 작업 디렉터리 |
| --- | --- | --- |
| **A** | 백엔드 · 인프라 (리드) | `backend/app/{core,models,schemas,api,services,scheduler,worker}/`, `backend/alembic/`, `infra/`, `docker-compose.yml` |
| **B** | AI 파이프라인 | `backend/app/pipeline/`, `backend/tests/test_pipeline/` |
| **C** | 프론트엔드 (QA 보조) | `frontend/` |

## 빠른 시작 (로컬 개발)

```bash
# 1. 환경변수 준비
cp .env.example .env

# 2. 전체 스택 실행 (PostgreSQL + MinIO + FastAPI + Worker + Next.js)
docker compose up -d --build

# 3. 서비스 접속
# - Frontend Portal : http://localhost:3000
# - FastAPI Swagger : http://localhost:8000/docs
# - MinIO Console   : http://localhost:9001 (minioadmin / minioadmin)
```

### OpenAPI → Frontend TypeScript 타입 동기화

```powershell
# 백엔드 실행 후 프론트엔드 API 타입 자동 생성
./scripts/sync-openapi.ps1
```

## 문서 목록

- [01. 초안 문서 검토 및 수정사항 리포트](./docs/01_문서_검토_및_수정사항_리포트.md)
- [02. 3주 개발계획서 및 WBS (v1.2)](./docs/02_3주_개발계획서_및_WBS.md)
- [03. 개정 기능정의·화면설계 및 API 명세 (v1.2)](./docs/03_기능정의_화면설계_및_API명세.md)
- [04. AI 영상생성 API 리서치 및 모노레포 기술 가이드](./docs/04_AI_영상생성_API_리서치_및_기술가이드.md)
