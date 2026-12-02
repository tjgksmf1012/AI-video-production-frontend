# AI 영상생성 API 리서치 및 모노레포 기술 가이드 (v1.2 · 2026년 12월)

본 문서는 **영상 생성 AI(`fal.ai · Kling 3.0`), 한국어 TTS, LLM, 2026년 한국 AI 기본법 대응** 리서치 결과와 **FastAPI + Next.js 모노레포 구현 가이드**를 정리한 문서다.

---

## 1. 영상 생성 AI 리서치: "클론(Clone)" vs "클링(Kling)"

> **용어 확인**: 기획서에 명시된 모델은 **「클링(Kling AI)」(`fal.ai · Kling 3.0 Standard`)** 이다. 만약 구상했던 기술이 가상 아나운서/목소리 복제(클론)였다면 **HeyGen(아바타 클론)** 계열과 성격이 다르다.

| 구분 | **Kling 3.0 Standard (via fal.ai)** — *MVP 채택* | **HeyGen (AI Avatar Clone API)** — *아바타 클론형* |
| --- | --- | --- |
| **핵심 용도** | 캠퍼스 풍경, 학생 생활, 실험실·학과 분위기 등 **시네마틱 B-roll 홍보 영상** 생성 | 가상 아나운서/홍보대사가 카메라를 보고 대본을 말하는 **프레젠터형 브리핑 영상** |
| **API 가격 (2026.12)** | **\$0.084 / 초** (오디오 OFF 기준)<br>15초 \$1.26 / 20초 \$1.68 / 30초 \$2.52 | Avatar III ~\$0.017/초, Avatar 6 Turbo ~\$0.05/초, Pro ~\$0.07~\$0.10+/초 |
| **결론** | **MVP 채택 유지 강력 권장** (3~6씬 + 한국어 TTS + FFmpeg 구조와 완벽 일치) | 2차 고도화 시 "입학처 홍보대사 아바타 브리핑" 옵션으로 검토 가능 |

### 1.1 fal.ai · Kling 3.0 Standard 검증 결과
- **엔드포인트**:
  - Text-to-Video: `fal-ai/kling-video/v3/standard/text-to-video`
  - Image-to-Video: `fal-ai/kling-video/v3/standard/image-to-video`
- **가격**: `generate_audio: false` **초당 \$0.084** 확인 (오디오 ON은 \$0.126/초, 영어·중국어 중심이므로 한국어 TTS 별도 합성 + `audio: false`가 최적). 실패 실행은 미과금.
- **지원 길이 / 비율**: **3~15초 정수 단위 가변 길이** (`3..15`초), `16:9` / `9:16` / `1:1` 모두 지원.
- **일관성 강화 기능**: `multi_prompt`(최대 15초 멀티샷 스토리보딩) 및 `elements`(`@Element1` 레퍼런스 이미지 고정) 지원.
- **동시성 & URL 만료**: 신규 계정 기본 동시성 **2건**(크레딧 충전 시 최대 40건 자동 확장, 초과 시 429 대신 `IN_QUEUE` 자동 대기). 결과 CDN URL은 **약 1시간 임시 만료** → 완료 즉시 자체 S3/MinIO로 이관 필수.

### 1.2 대체 영상 생성 모델 비교 (2026.12 fal.ai 기준)
| 모델 | 단가 (USD/초) | 30초 원가 | 평가 |
| --- | --- | --- | --- |
| **Kling 3.0 Standard (Audio OFF)** | **\$0.084** | **\$2.52** | **MVP 1순위 추천** (가성비·3~15초 가변길이·멀티샷 최상) |
| **Wan 3.0 / 3.0 Prime** | \$0.10~\$0.14 | \$3.00~\$4.20 | 백업 대안 1순위 (Reference-to-Video 강점) |
| **MiniMax Hailuo 03 / H3** | ~\$0.13 | ~\$3.90 | 시네마틱 2K 강점 |
| **Kling O3 / 4.0 Standard** | \$0.11~\$0.16 | \$3.30~\$4.80 | 최신 세대이나 비용 30~90% 상승 |
| **Google Veo 3.1 (Fast/Std)** | \$0.15~\$0.40 | \$4.50~\$12.00 | 최고 실사 품질이나 단가 2~5배 |
| **ByteDance Seedance 2.0/2.5** | \$0.30~\$0.47 | \$9.00~\$14.10 | 고가 |
| **OpenAI Sora / Sora 2** | *서비스 종료* | - | API 철수, 검토 제외 |

---

## 2. 한국어 TTS · LLM · 원가 시뮬레이션

### 2.1 한국어 TTS 비교 (12/4 PoC 비교 대상: Google Chirp 3 HD vs Naver Clova Voice)
| 서비스 | 가격 (2026.12) | 한국어 품질 | 추천도 |
| --- | --- | --- | --- |
| **Google Cloud TTS (Chirp 3: HD)** | **월 100만자 무료**, 초과 \$30/100만자 | 최신 자연스러운 한국어(`ko-KR`) | **★★★★★ (가성비 1위)** |
| **Naver Clova Voice** | 프리미엄 월 9만원(100만자), 초과 1천자당 100원 | **대학·학과명·존댓말 발음 최강** | **★★★★★ (발음 1위)** |
| **OpenAI TTS (`tts-1-hd`)** | 종량 \$30/100만자 (`tts-1` \$15) | 무난하나 고유명사 억양 다소 열세 | ★★★☆☆ |
| **ElevenLabs / Typecast** | 구독형 + 크레딧 | 감정/보이스 클로닝·캐릭터 특화 | ★★★☆☆ (2차 검토) |

### 2.2 30초 영상 1편 원가 시뮬레이션
- LLM 대본+영문 비주얼 프롬프트 JSON: ~\$0.003
- 한국어 TTS (200자): \$0.000 ~ \$0.02
- Kling 3.0 Standard (30초, audio OFF): **\$2.52** (전체 원가의 99%)
- FFmpeg 합성: \$0 (자체 CPU)
- **합계**: 1회 약 **\$2.53** (15초 \$1.27 / 20초 \$1.69) → 반려·재시도 대비 **요청당 상한 \$10.00** 기본 적용 권장.

---

## 3. 법적·약관 검토 (2026년 한국 AI 기본법 제31조)
- `fal.ai` 유료 API로 생성한 Kling 영상은 상업적·홍보 프로젝트 사용 가능(단, 초상권/저작권 무단 이미지 입력 주의).
- **2026년 1월 22일 시행 「AI 기본법」 제31조**에 따라 생성형 AI 영상 결과물의 표시 의무(워터마크/안내 문구)가 적용됨 → 대학 공식 홍보 신뢰도를 위해 FFmpeg 합성 시 `"본 영상은 AI 기술을 활용하여 제작되었습니다"` 표기를 기본 포함(S08 설정 토글).

---

## 4. 모노레포 개발 가이드 (FastAPI + Next.js 16)

### 4.1 백엔드(`backend/`) 핵심 규칙
- `backend/app/pipeline/base.py`의 `StepInput` / `StepOutput` 계약을 12/4 확정하면, **B(AI)** 는 `pytest`로 `step1~step5`를 큐 없이 단독 개발하고 **A(백엔드)** 는 `worker/runner.py`(`SKIP LOCKED`)에 바로 연결 가능.
- FastAPI `CORSMiddleware`에 `http://localhost:3000` + `allow_credentials=True` 설정.
- FFmpeg 최종 출력 시 `-movflags +faststart -c:v libx264 -pix_fmt yuv420p -c:a aac` 고정으로 브라우저 스트리밍·탐색 호환성 보장.

### 4.2 프론트엔드(`frontend/`) 핵심 규칙
- **스택**: Next.js 16 (App Router, TypeScript), Tailwind CSS v4, shadcn/ui, TanStack Query v5, React Hook Form + Zod, MSW.
- **OpenAPI 타입 동기화**: 백엔드 기동 후 `./scripts/sync-openapi.ps1` 실행 → `frontend/src/lib/api/schema.d.ts` 자동 갱신.
- **Presigned PUT 업로드**: `POST /api/v1/uploads/presign`으로 받은 `uploadUrl`에 `PUT` 시 `Authorization` 헤더를 반드시 제거해야 S3/MinIO 서명이 깨지지 않음.
- **S05 5초 폴링**: `QUEUED`/`GENERATING`일 때만 `refetchInterval: 5000`, `refetchIntervalInBackground: false`.
- **S06 플레이어 자막 싱크**: `<video crossOrigin="anonymous">` + WebVTT `<track>` + `onTimeUpdate`로 우측 자막 타임라인 자동 하이라이트 및 클릭 시 seek.
