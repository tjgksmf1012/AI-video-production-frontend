# Admission Shorts Studio — 충남도립대학교 입시 홍보영상 자동 제작 포털 (Frontend)

충남도립대학교 입학홍보처 및 학과 담당자가 입시 홍보영상(기본 **30초 연속 멀티샷 · 5초 단위 2~6장면 편집**, `10·15·20·25·30초` 5단계 가로 슬라이더 · `16:9` 가로형 / `9:16` 쇼츠형 · `표준 720p` / `고화질 1080p`)을 **DB 시나리오 프리셋(프리셋별 맞춤 사진 최대 6장) · 공식 캠퍼스 사진함 → 로컬 GPU AI 기획 도우미(`Ollama exaone3.5:7.8b`, `무료 0원`) → 3안 시안(반전 스토리·캠퍼스 체험 · 1인 독백/2인 대화) 비교·장면별 실사 자동 매핑 → `Kling 4.0 / 4.0 Flash` 연속 멀티샷 영상·네이티브 한국어 음성 + 로컬 GPU `MusicGen` 프롬프트 맞춤 AI 배경음악(`무료 0원`) → 검수(`v1↔v2` 상단 변경 요약 · 화자별 자막 편집 · `무료 0원` 자막 없음/스타일 전환·RTX 4090 Whisper 정밀 음성 싱크·2.5초 공식 엔딩카드 · 주인공 고정 방안 A/B 수정) → 업로드용 MP4·자막(`.srt`)·문구 보관함 및 선택적 홈페이지 임베드**까지 한 곳에서 처리하는 **Next.js 16** 포털입니다. *(현재 버전: 정식 **`v1.0`** — 프론트엔드 **`v1.0`** · 백엔드 API **`v1.0`**)*

- **라이브 미리보기 (Vercel 자동 배포)**: https://admission-shorts-studio.vercel.app

---

## 저장소 분리 구성

| 영역 | 저장소 | 기술 스택 |
| --- | --- | --- |
| **Frontend (본 저장소)** | `https://github.com/tjgksmf1012/AI-video-production-frontend` | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Radix UI, Sonner, Vitest (`44/44` 통과) |
| **Backend API** | `https://github.com/Junyeong0721/AI-video-production-backend` | Spring Boot 4.2.0, Java 21, PostgreSQL `16.16`, Flyway(`V1`~`V15`), Spring Security (JWT), 로컬 GPU LLM(`Ollama qwen2.5:14b` / `exaone3.5:7.8b`) + VLM(`qwen2.5vl:7b` Vision QA + `qwen2.5:14b` 수험생·공모전 심사 QA), GPU `whisper.cpp` CUDA(`0.27s`), GPU `MusicGen` CUDA(`2.6~3.9s` · 사이드체인 덕킹), GPU `RVM` 인물 분리·아트디렉터, GPU `MMAudio` 44.1kHz B-roll Foley, `Remotion v4.1` 16:9/9:16 쇼츠 안전존 TVCF 모션그래픽, `Kling 4.0 / 4.0 Flash`(연속 멀티샷 10~30초 · `L-Cut Action-VO` · 의상 전환 아크 · 3회 CDN 재시도 · 네이티브 음성), FFmpeg(`1080p CAS` + 시네마 색보정 + 방송 성우 EQ · **205/205 통과**) |

---

## 로컬에서 처음부터 실행 · 테스트하는 방법

### 사전 준비물
- **Node.js 20 LTS 이상** (`node -v` 확인)
- **실서버 연동 시 (권장)**: 백엔드 저장소(`AI-video-production-backend`) + Java 21 + PostgreSQL 16 + *(선택/추천)* 로컬 GPU LLM **`Ollama`**(`exaone3.5:7.8b`) + *(선택)* `FFmpeg`

---

### 방법 1) 풀스택 실서버 연동 + 로컬 GPU LLM 무료 테스트 (⭐ 팀원 추천 · 과금 `0원`)

실제 백엔드(PostgreSQL + Spring Boot)와 **로컬 GPU `Ollama`(`exaone3.5:7.8b`) 프롬프트 코치·3안 6컷 기획**은 실연동하면서, 유료 Kling 영상 생성만 무료 스텁으로 돌려 **크레딧 `0 Units`**로 전체 기능을 안전하게 테스트하는 방법입니다.

#### ① 로컬 GPU LLM (`Ollama` + `exaone3.5:7.8b`) 설치 (최초 1회)
- **Windows (PowerShell)**: `winget install Ollama.Ollama` *(또는 https://ollama.com/download)*
- **macOS**: `brew install ollama`
- **Ubuntu / Linux**: `curl -fsSL https://ollama.com/install.sh | sh`
- **기본 모델 다운로드 (약 4.8 GB · VRAM 8GB GPU 권장)**:
  ```bash
  ollama pull exaone3.5:7.8b
  ```
  *(외장 GPU가 없다면 `ollama pull exaone3.5:2.4b` 또는 백엔드 `.env`에서 `APP_LLM_MODE=stub` 사용)*
- **로컬호스트 전용 실행 확인** *(30초 6컷×3안 안정 생성을 위해 `OLLAMA_CONTEXT_LENGTH=8192` 권장)*:
  ```bash
  # Windows(PowerShell): $env:OLLAMA_HOST="127.0.0.1:11434"; $env:OLLAMA_CONTEXT_LENGTH="8192"; ollama serve
  # macOS/Linux:         OLLAMA_HOST=127.0.0.1:11434 OLLAMA_CONTEXT_LENGTH=8192 ollama serve
  curl http://127.0.0.1:11434/api/tags
  ```

#### ② 백엔드 서버 실행 (`http://localhost:8080`)
자세한 PostgreSQL·FFmpeg·`.env` 설정은 **[백엔드 README](https://github.com/Junyeong0721/AI-video-production-backend#로컬-테스트-빠른-시작-가이드-처음부터-실행하기)**를, **학교 리눅스(Ubuntu) SSH 통합 서버 · DB(SQL) 설치 절차**는 **[`docs/sql/README.md`](./docs/sql/README.md)** 및 **[`docs/05_학교서버_배포_및_운영_가이드.md`](./docs/05_학교서버_배포_및_운영_가이드.md)**를 참고하세요.
```bash
git clone https://github.com/Junyeong0721/AI-video-production-backend.git
cd AI-video-production-backend
cp .env.example .env
# .env에 DB_PASSWORD, JWT_SECRET(32자+), APP_SEED_ENABLED=true, APP_SEED_PASSWORD,
# APP_AI_MODE=stub, APP_LLM_MODE=live 설정 후 실행:
./gradlew bootRun    # Windows: .\gradlew.bat bootRun
```
*(실제 Kling 4.0 영상을 생성해 보고 싶을 때만 백엔드 `.env`에서 `APP_AI_MODE=live`, `KLING_API_KEY=<발급키>`, `KLING_MODEL=kling-4.0-flash`로 전환하세요 — 실제 유닛이 차감됩니다.)*

#### ③ 프론트엔드 실행 (`http://localhost:3000`)
```bash
git clone https://github.com/tjgksmf1012/AI-video-production-frontend.git
cd AI-video-production-frontend
cp .env.example .env.local
npm install
npm run dev
```
`.env.local` 확인 (기본값이 실서버 연동 Fail-Closed):
```env
NEXT_PUBLIC_USE_MOCK=false
NEXT_PUBLIC_API_BASE_URL=http://localhost:8080/api/v1
NEXT_PUBLIC_DEMO_MODE=false
```
브라우저에서 **`http://localhost:3000`**에 접속해 백엔드 최초 시드 계정(`admin@cnsu.ac.kr` 등 — 비밀번호는 백엔드 `.env`의 `APP_SEED_PASSWORD` 또는 백엔드 최초 시작 로그에 1회 출력된 랜덤 비밀번호)으로 로그인합니다.

- **권장 첫 테스트 동선**:
  1. **S08 시스템 설정 (`/admin/settings` → `진단 · 이력` 탭 `?tab=diagnostics` / `시나리오 프리셋` 탭)**: `AI · 서버 런타임 진단` 카드에서 **`API v1.0`** · 프론트 **`v1.0`** · `대본 코치 (로컬 GPU): 연결됨` · `연속 멀티샷` · `자막 자동 정렬` (`Whisper GPU 정렬` 또는 `음성 구간 정렬`) · `AI 맞춤 배경음악` (`MusicGen GPU 작곡`) · `Kling 남은 유닛` · `FFmpeg` 상태 및 DB 시나리오 프리셋 7종(프리셋별 맞춤 사진 최대 6장 편집) 확인
  2. **S03 새 영상 만들기 (`/requests/new`)**: `10·15·20·25·30초` 5초 간격 가로 슬라이더(`DurationSlider`), 색상 미리보기 자막 드롭다운(`SubtitleStyleSelect`), **7종 프리셋**(스토리·대본 + 각 프리셋 전용 맞춤 사진만 자동 연동 · 사용자 업로드 사진 보존), 기본값 `'배경음악 없음'`(Kling 4.0 자체 배경음·환경음 자동 생성, 별도 분위기 선택 시 로컬 GPU `MusicGen` 맞춤 작곡 · `무료 0원`), `공식 엔딩카드 (2.5초 · 무료)` → 2단계 **AI 기획 도우미** → 3단계 **3안 시안 · 장면별 실사 매핑 · 최종 제작 확인 모달** 확인
  3. **S06 검수실 (`/requests/[id]/review`)**: 상단 슬림 `v1 → v2` 변경 요약 · 경량 Sticky 플레이어 + 하단 2열 참조 정보(`대본·장면 구성` + `요청 정보`) · 2탭 작업 공간(**`자막 · 엔딩카드 (무료)`** | **`영상 재생성 · 수정`**)에서 `자막 없음` 전환 · `음성 싱크 자동 맞춤 (무료)` · `변경사항 무료 적용 (0원)` · `끝부분 공식 충남도립대 엔딩카드(2.5초) 합성` 및 **`방안 A · 5초 장면 교체` / `방안 B · 전체 2차 개편`** · 최종 승인 확인 모달 확인

---

### 방법 2) 백엔드 없이 UI만 단독 미리보기 (Mock 모드)

Java·PostgreSQL·Ollama를 설치하지 않고 화면 레이아웃과 인터랙션만 빠르게 둘러볼 때 사용합니다.
```bash
cp .env.example .env.local
# .env.local에서 아래 두 줄을 true로 수정:
# NEXT_PUBLIC_USE_MOCK=true
# NEXT_PUBLIC_DEMO_MODE=true
npm install
npm run dev
```
- 로컬 접속: `http://localhost:3000`
- Mock 모드 전용 테스트 계정:
  - 관리자: `admin@cnsu.ac.kr` / `cnsu2027!`
  - 요청자: `requester@cnsu.ac.kr` / `cnsu2027!`
  - 검수자: `reviewer@cnsu.ac.kr` / `cnsu2027!`

---

### 자주 겪는 문제 해결 (Troubleshooting)
- **로그인 화면에서 서버 연결 오류가 뜰 때**: 백엔드(`http://localhost:8080/api/v1/health`)가 켜져 있는지 확인하세요. 백엔드 포트를 바꿨다면 `.env.local`의 `NEXT_PUBLIC_API_BASE_URL`도 함께 맞추고 `npm run dev`를 재시작하세요.
- **2단계 AI 프롬프트 코치에서 504 시간 초과가 뜰 때**: 로컬 PC에 `ollama serve`가 켜져 있고 `ollama list`에 `exaone3.5:7.8b`가 있는지 확인하세요. 외장 GPU가 없는 PC라면 백엔드 `.env`에서 `APP_LLM_MODE=stub`으로 테스트할 수 있습니다.
- **프로덕션 빌드로 로컬 확인하고 싶을 때**: `npm run build && npm run start`

---

## 주요 화면 (S01 ~ S08)

- **S01 로그인 (`/login`)**: 교내 이메일(`@cnsu.ac.kr`) 로그인, 비밀번호 표시 토글, Caps Lock 경고, 5회 실패 시 15분 자동 잠금(`V3`) 및 초기화 요청, 최초 로그인 강제 비밀번호 변경, 딥링크(`/login?next=`) 복귀
- **S02 홈 대시보드 (`/`)**: 작업 현황 KPI 바(대기열·예약 건수 분리), 2027 입시 일정, 원화 우선 월간 AI 예산 트래커(80%/100% 경고), 최근 영상 풀블리드 썸네일/목록 뷰
- **S03 새 영상 만들기 (`/requests/new`, `/requests/[id]/edit`)**:
  - **기본 30초(5초×6장면)** 및 **`10·15·20·25·30초` 5초 간격 가로 슬라이더(`DurationSlider`)**, **자막 색상 미리보기 드롭다운(`SubtitleStyleSelect`)**, **7종 학과·시나리오 프리셋**(스토리·대본 + 프리셋별 맞춤 사진 최대 6장 개별 관리), **AI 맞춤 배경음악(`MusicGen` GPU 작곡 · `$0`)**, 14개 학과, Drag & Drop 참고 문서(PDF/DOCX/HWP/HWPX/TXT·MS949/UTF-16 지원 · 삭제 확인 모달)·사진 업로드(초상권 동의 확인 + 무손실 EXIF/GPS 자동 제거), `공식 엔딩카드 (2.5초 · 무료)` 토글
  - **충남도립대 공식 사진함** (실제 여름·봄 캠퍼스 항공샷 · 게임 3D 실습실 · 예지관 2211호 IoT 실습실 공식 실사 4장 내장), 사진별 역할 태그(5종)·한 줄 설명 편집 · 수동 순서 보존
  - **2단계 10항목 다중 턴 로컬 GPU AI 프롬프트 코치** (상단 사진 스트립 실시간 연동 · 오류 시 재시도 카드 · 자유 입력 자동 보존 · `남은 항목 AI 추천으로 자동 완성`)
  - **3단계 3안 시안 비교 · 컷별 실사 사진 자동 매핑 · 영문 연출 편집 · 최종 제작 확인 모달** 및 3초 자동 임시저장, `?duplicate=` 복제 진입
- **S04 제작 현황 (`/requests`)**: 전 역할·홈 KPI와 1:1 일치하는 6단계 빠른 칩(`전체 · 작성·수정 중 · 만드는 중 · 검수 대기 · 배포 대기 · 배포 완료`, 검수 대기 배지 연동), 14개 학과/11개 상태 상호배타 필터, 컬럼 헤더 `↑↓` 정렬, 250ms 디바운스 검색, 요청 복제, 목록 CSV, 일괄 삭제
- **S05 진행 현황 (`/requests/[id]/progress`)**: 5단계 연결 수평 스텝퍼 + 수직 타임라인, 5초 자동 폴링, 4~6분 백그라운드 안심 안내, 3병렬 컷 생성 진행·재시도(작업 ID 이어받기로 이중 과금 방지)·취소
- **S06 검수실 (`/requests/[id]/review`)**: 상단 슬림 `v1→v2` 변경 요약 배너, 경량 Sticky `16:9`·`9:16` 다크 플레이어(`44dvh` 상한 · 하단 스크롤 시 헤더 겹침/이중 스크롤 0건) + 현재 장면 빠른 수정 바, 키보드 단축키(`Space`, `←`/`→`), `v1↔v2` 단어 단위 인라인 Diff, 평탄화 **2탭 작업 공간(`자막 · 엔딩카드 (무료)` | `영상 재생성 · 수정`)**, 하단 2열 참조 영역(`V8` 대본·장면 구성 + 요청 정보), `방안 A · 5초 장면 교체` / `방안 B · 전체 2차 개편`, **최종 승인·유료 재생성 안전 확인 모달**(자가 승인 방지)
- **S07 배포 관리 · 공개 뷰어 (`/publications`, `/shorts/[id]`, `/shorts/[id]?embed=1`)**: 즉시/예약 배포, 게시 내리기(`unpublish`), 검수자(`REVIEWER`) 읽기 전용 배포 현황 열람, 대학 홈페이지 공유 URL 발행, 비인증 공개 영상 뷰어(`/shorts/[id]` · 동적 SSR OG 메타데이터 · `"다른 입시 홍보영상 이어보기"` 공개 카탈로그 · 크롬리스 **`?embed=1` iframe 임베드 전용 플레이어** · 자막 토글 · 2026 AI 기본법 표기), MP4 다운로드(기본 `ADMIN` 전용), 이력 CSV
- **S08 시스템 설정 (`/admin/settings` — 5탭 콘솔)**: 상단 2행 컴팩트 운영·예산·잠금 계정 상시 알림 배너, **① 사용자**(`@cnsu.ac.kr` 전용 · 검색/역할/상태 필터 · 계정별 1회용 임시 비밀번호 모달 · 본인/마지막 관리자 보호 · 잠금 해제 · `LOCKED` 계정 즉시 비활성화), **② 입시 일정 · 예약**(`?tab=schedules`, 입시 일정·자동 초안 예약 통합), **③ 시나리오 프리셋**(`?tab=presets`, DB CRUD · V15 공모전 추천 4종 포함 11종), **④ 비용 · 정책 · 권한**(`?tab=policy`, 비용 가드레일·AI 기본법 필수 표기·체크박스 권한 매트릭스·미저장 탭 이탈 가드), **⑤ 진단 · 이력**(`?tab=diagnostics`, AI·Kling 남은 유닛(`/kling-quota`)·`whisper-gpu` 자막 정렬·FFmpeg·스토리지·워커 + **RTX 4090 TVCF 무료 스튜디오 엔진 4종(`Remotion`·`RVM`·`MMAudio`·`Vision+수험생 QA`) 및 `1080p CAS`·공모전 프리셋 수 실시간 진단** + 감사 로그)

---

## 검증 명령

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

---

## 최근 변경 사항

| 날짜 | 버전 / 범위 | 내용 |
| --- | --- | --- |
| 2026-12-24 | **`v4.0 ~ v4.0.1`** | **S06 검수실 "수험생 · 공모전 심사위원 냉정 평가(`viewerAppeal`)" 리포트 UI + S03 스튜디오 공모전 추천 프리셋·`L-Cut` 액션 배지 연동 (`BE v4.0.2` 연동)** — ① S06 검수실 AI 자동 검수 영역에 5대 매력도 지표(첫 3초 훅·스토리 공감·행동 연출·입학 욕구·대학 정체성 100점)·등급 배지(`대상급 S`~`안내문 수준 C`)·고3 수험생 솔직 반응·공모전 심사평·원클릭 **`"심사 피드백으로 2차 개편 채우기 →"`** 버튼 탑재 · ② S03 스튜디오 상단에 `V15` **`공모전 추천`** 20초 4컷 프리셋 4종 전용 줄 분리 + Step 3 시안 카드에 **`몰입 액션 · L-Cut`** / **`정면 발화`** 연출 배지 표시 · Vitest **43/43** + JUnit **204/204** 통과 |
| 2026-12-24 | **`v3.0`** | **S06 검수실 `$0` 시네마 색보정 룩(5종) + `720p→1080p CAS` 무료 마스터링 제어 추가 (`BE v3.0~v3.1.2` 연동)** — 검수실 TVCF 모션 스튜디오에 시네마 색보정 프리셋(`자동 추천`/`클린 캠퍼스`/`골든아워`/`시네마 2383`/`비비드 팝`/`원본 유지`) 셀렉터와 `720p→1080p CAS` 무료 고화질 마스터링 토글 연동 · 백엔드 Remotion v3(숫자 카운트업·10Hz 오디오 펄스·광학 라이트리크)·RVM 아트디렉터 자동 배치·방송 성우 EQ·로컬 RTX 4090 `MMAudio` B-roll Foley 완전 연동 · Vitest **43/43** + JUnit **200/200** 통과 |
| 2026-12-24 | **`v2.2`** | **TVCF 방송 모션 스튜디오 & RTX 4090 로컬 `$0` AI 자동 검수(Whisper + Vision QA) + 사이드체인 덕킹 BGM 고도화** — S03 스튜디오 1클릭 TVCF 자동 덕킹 BGM 추천 배너 · S06 검수실 TVCF 4종 템플릿(`NeonPop`/`StudioFrame`/`RelayGame`/`CinemaTrailer`) + AI 자동 덕킹 배경음악 선택 + `$0` `"AI 음성·화면 정밀 검수"` 1클릭 버튼 및 `qwen2.5vl:7b` 컷별 시각 묘사·점수·경고 카드 + Video-Aware v2 수정 연동 · 공식 실습실 샘플(`cnsu-game-lab.jpg`) 책상 잡동사니 완전 정제 · Vitest **43/43** + JUnit **191/191** 통과 |
| 2026-12-22 | **`v2.41`** | **실무 중심 `S07 영상 보관 · 배포` 재정비 — 유튜브·SNS·공식 홈페이지 업로드용 MP4 · 자막(`.srt`) · 업로드 문구 보관함 전면화** — `downloadSubtitleSrt` · `buildUploadCaptionText`(AI 기본법 제31조 고지 + 해시태그) · `buildIframeEmbedHtml` 추가 · `S07` 상단을 완성 영상 보관함(`전체 완성`/`승인 완료`/`검수 대기`)으로 재편하고 학교 홈페이지 직접 삽입 링크/`<iframe>`는 선택 기능 접이식 패널로 분리 · 홈/제작 현황/검수실/GNB/권한 매트릭스 용어(`승인 완료`·`링크 공개`·`영상 · 배포`) 전수 통일 · Vitest **49/49** + JUnit **171/171** = **220건 통과** |
| 2026-12-22 | `v2.40` | **심층 풀스택 보안·성능·신뢰성 감사 패치 (`BE v2.35` 연동 · 학교 서버 컨테이너/백업 하드닝)** — `VideoThumbnail` 9:16 이중 블러 `<img>` 제거 + 대시보드 상위 4장 `priority` 즉시 로딩 · S08 배너/진단 카드 `Whisper GPU 정렬` 라벨 통일·모바일 클릭 이동·`API v2.35` 명확화 · 검수실 자막 `endSec`(+0.6초) 백엔드 정합화 · 공개 뷰어 관련 영상 `onError` 폴백 · 백엔드 `v2.35`(Whisper SSRF/BoundedHttpReader · 저메모리 스마트 썸네일 · 재비공개 서명 세대 · 유니코드 자막/화자 · 프리셋 원자 처리) · Vitest **47/47** + JUnit **171/171** = **218건 통과** |
| 2026-12-22 | `v2.39` | **실서버 대표 썸네일 고도화 · RTX 4090 GPU Whisper(`0.27s`) 서버 활성화 · 매일 자동 백업 · 12/24 공식 산출물 4종(`v2.39` docx/pdf/xlsx/pptx) 신규 제작** — 대시보드·제작 현황·배포실 카드에 최신 생성 영상 썸네일 우선 연동(`resolveRequestThumbnailUrl`) · 모바일 compact 썸네일 흑화면 플래시 제거 · 배포 예정 URL 미리보기 개선 · 백엔드 `v2.34`(`thumbnail=n=75` 스마트 프레임 추출 + `APP_WHISPER_API_URL` CUDA 0.27초 정밀 싱크) · Vitest **46/46** + JUnit **171/171** = **217건 통과** |
| 2026-12-22 | `v2.38` | **5차 스트레스 QA(키보드 전용·`360px` 모바일·`200%` 확대) 마감 및 `rem` 폰트 전면 정규화 + 양 저장소 문서 전수 최신화** — 잔여 하드코딩 `text-[...px]` 112건→`0건` `rem` 전환(`화면 크기: 작게/크게`·브라우저 확대 100% 일관 스케일링) · `360×800` 극소 화면 로고/프리셋/미리보기/목록/사용자 추가 `44px` 터치 보강 · FE/BE `README.md` 및 공용 `docs/` 전수 최신화 · Vitest **45/45 통과** |
| 2026-12-22 | `v2.36` ~ `v2.37` | **3~4차 아키텍처·성능·접근성 대수술 및 로컬 풀 E2E 실조작 검증** — `mock-store.tsx` 6슬라이스 컨텍스트 분리 + `useIsomorphicLayoutEffect` 기반 불변 `AppActionsContext`·`currentUserRef` 경합 해소 · `NotificationBell` 독립 분리 · `LOCKED` 계정 비활성화 보안 버그 수정 · 검수실 상단 변경 배너 + 경량 Sticky 플레이어(`44dvh`) + 하단 2열 참조 영역 분리(하단 스크롤 헤더 겹침 0px) · 스튜디오 Step 2 `다시 선택` 실시간 완성도 동기화·자유 입력 덮어쓰기(`prompt-coach.test.ts` 추가)·참고 문서 삭제 확인 모달 · KWCAG 2.2 대비·ARIA·`1024px` 브레이크포인트 정합화 |
| 2026-12-22 | `v2.34` ~ `v2.35.2` | **1~2차 다관점 UX·안전·접근성 전면 보강 및 전 파일 한글 구조 주석(FE 72파일)** — S08 5번째 탭 `진단 · 이력`(`?tab=diagnostics`) 분리 · `/shorts/[id]?embed=1` 크롬리스 iframe 플레이어 · 루트 단일 `<ToastViewport />` · Admin 1-wave 병렬 하이드레이션 & 0ms 로그아웃 · S08 미저장 정책 탭 이탈 가드 · 스튜디오 우측 패널 무스크롤·모바일 사진 순서 변경(`↑/↓`) · 검수실 `↓ 결재` 빠른 이동 및 시간·화자 접기 |
| 2026-12-21 | `v2.33` | **전 화면 IA·논리 일관화 및 `highlight_yellow` 4계층 통일** — 상단 `검수실` 제거 후 `제작 현황` 배지+6단계 칩 통합 · `일정 알림·초안 예약` S08 이관 · `highlight_yellow` 노란 박스 통일 · 스튜디오 제어형 옵션/엔딩 토글/10초 2열 · 검수실 사전단계 가드/브레드크럼/중복 버튼 제거 · 진행현황/배포현황/공개뷰어 화자 정합화 · Vitest **44/44 통과** |
| 2026-12-21 | `v2.31` ~ `v2.32` | **`V8` 스냅샷·화자 + `V9` 시나리오 프리셋 CRUD + `V10` 5초 간격 슬라이더(`10~30초`) & 자막 색상 미리보기 드롭다운** — `DurationSlider`, `SubtitleStyleSelect`, `표준 (720p)` 표기, 스튜디오 우측 패널 3그룹 다이어트 및 프리셋/사진 역할 분리 |
| 2026-12-16 | `v2.26` ~ `v2.30` | **연속 Round 9~18 심층 QA·2차 회귀 감사 전수 해소** — 세션/하이드레이션 세대 분리(`sessionGenRef`) 및 멀티탭 계정 전환 격리 · 운영 빌드 동일 오리진 `/api/v1` 기본 폴백 · 토스트 상단 고정 헤더 회피(`offset.top=76`) · `1024px` `ADMIN` 크게 보기 헤더 1줄 정리 · `320px`~`390px` 전 화면 `0px` 넘침 및 `44px` 터치 영역 전수 충족 · 스튜디오 사진 수동 순서 보존·Step 2 `/clarify` 재시도·자유 입력 전 경로 병합 · 검수실 작업 중 잠금·방안 A 선택 라벨 고대비·새 탭 뒤로가기 폴백 · `REQUESTER` 외부 `?dept=` 폴백 · Vitest **41/41 통과** |
| 2026-12-15 | `v2.20` ~ `v2.25` | **5-페르소나 UX 대수술 및 Round 1~8 풀스택 QA 하드닝** — 원화 우선 한글 UI 카피(`무료 (0원)`) · S06 평탄화 2탭(`자막 · 엔딩카드 (무료)` / `영상 재생성 · 수정`) · S03 최종 제작 확인 모달 & S06 최종 승인 확인 모달(1클릭 오클릭 방지) · `/shorts/[id]` 동적 SSR OG 메타데이터 & `"다른 입시 홍보영상 이어보기"` 카탈로그 · `REVIEWER` 읽기 전용 `/publications` 열람 · S08 상단 운영 알림 배너 & 사용자 필터 · KWCAG 2.2 키보드/ARIA 접근성 · `global-error.tsx` & 프로덕션 CSP 강화 |
| 2026-12-14 | `v2.19` | **2.5초 충남도립대 공식 그래픽 엔딩카드(`$0` S03 기본 ON · S06 무료 토글)** · **교직원 친화 UX 보강**(S05 4~6분 백그라운드 생성/알림 안심 안내 · S06 방안 A vs 방안 B 선택 가이드 · `1080p` 반복수정 `$15` 상한 권장 안내) · 백엔드 30초 6컷 2,400자 무잘림 · 7B 대본 가드 4종 · `FFmpeg 9.1` `whisper.cpp` GPU 정밀 싱크/발음 자동 검수 연동 |
| 2026-12-14 | `v2.18` ~ `v2.18.1` | **4종 시나리오 실측 고도화**(`반전 스토리 (1인 독백 · 30초)` · `캠퍼스 체험 (2인 대화 · 30초)` 프리셋 + 공식 실사 4장 자동 첨부 + 1인/2인 대화 코치 칩) · **S06 검수실 `$0` 자막 제어**(`자막 없음(none)` 전환 · `음성 싱크 자동 맞춤 ($0)` · `0.1초` 타임코드) · **주인공 외형 자동 유지 방안 A(복장 변경 인식) + 방안 B(`1차→2차` 30초 연속 수정)** · 학교 리눅스 SSH/SQL 가이드 & 대표님 30분 시연 대본 동기화 |
| 2026-12-13 | `v2.17` | **Kling 4.0 연속 멀티샷 생성(5초 끊김 해소)** UI·진단 반영 (`연속 · 6구간` / S08 `영상 생성 방식: 연속 멀티샷` 표시) · S03 5번째 프리셋 **`스토리 시나리오 (캠퍼스 드라마)`** 30초 기승전결 템플릿 추가 · 백엔드 `V7` 연속 원본 추적 및 FFmpeg 5초 분할 슬라이스(`$0` 부분재생성) 연동 |
| 2026-12-12 | `v2.16.1` ~ `v2.16.2` (13·14차 QA 패치) | **자율 적대적 풀스택 QA 46건 전수 패치** — Step 1→2 실제 업로드 사진 유실(FE-P0-1) 및 `/clarify` 중복 호출(FE-P0-2) 완전 해소 · `autoDraft` 서명 URL·`photoId` 재동기화 · 72 UTF-8 바이트 비밀번호 가드 · 멀티탭 `localStorage.clear()` 및 `hydrationGenRef` 레이스 차단 · S08 1회용 임시 비밀번호 모달 `preventClose` · CSV 수식 인젝션 방어 확장 · 프로덕션 CSP 강화 · 검수실 자가 승인 버튼·뒤로가기 가드 보강 · 모바일 `390×844` 터치 타깃 개선 · 백엔드 `V6` 업로드 소유권·월 예산 원장 연동 |
| 2026-12-12 | `v2.16` + PR #2·#3 통합 | 신규 제작 기본 길이 **`30초(5초×6컷)`** 상향 · 실제 충남도립대 공식 실사 4장 양쪽 저장소 내장 · `V5` `request_assets(scene_tag, description)` · Step 1 카드별 역할/설명 & **Step 2 코치 사진 스트립** · 30초 6컷 자동 `photoId` 매핑 · Kling 4.0 `omni-video` 다중 참조(`@ref_1` 장소 + `@ref_2` 인물) 및 실습실 `shallow depth of field` 가드 · 사용자 추가 시 1회용 임시 비밀번호 모달(PR #2) · S08 Kling 남은 유닛 표시(PR #3) |
| 2026-12-12 | `v2.15.2` (11차 QA 패치) | P0 1·P1 7·P2 7·P3 7 총 22건 전수 패치: HMAC 서명 오라클·`-raw.mp4` 차단 · S08 권한 매트릭스 풀스택 일관화 · S06 활성 버전 재클릭 이중 자막 제거 · 초상권 서버 강제 · `POST /publications/{id}/unpublish` 게시 내리기 · 테스트 `.env` 격리 |
| 2026-12-12 | `v2.15` ~ `v2.15.1` | Kling 4.0 / 4.0 Flash 공식 글로벌 API(`api-singapore.klingai.com`, Bearer 키, `/omni-video`, `GET /tasks`) 전면 전환 · Kling 4.0 Flash 1호 풀 E2E(`#381`) + `$0` 자막 재합성 + `@ref_1` 1컷 부분재생성 실연동 검증 |
| 2026-12-10 | `v2.14.1` | RTX 4070(8GB) 1:1 실측 벤치마크로 **`exaone3.5:7.8b` 기본 로컬 LLM 확정** · `APP_LLM_MODE=live` 독립 스위치 · S08 하이브리드 배지 |
| 2026-12-09 | `v2.13` ~ `v2.14` | Google TTS 제거(`Kling` 네이티브 단일화) · 로컬 GPU `Ollama` 10항목 프롬프트 코치 · HMAC 서명 URL · 무손실 EXIF 제거 · MP4 관리자 전용 통제 & 체크박스 권한 매트릭스 · S04/S06 UX 개선 · 기능명세서 Excel/보고서·DB 치트시트·STT/VLM 조사보고서 완비 |
| 2026-12-03 ~ 12-07 | `v2.0` ~ `v2.12` | S01~S08 전 화면·API 풀스택 연동 완성 · 1~10차 통합 QA 전수 패치 · 공개 뷰어(`/shorts/[id]`) · S08 런타임 진단 · Vitest CI 편입 · 보안 헤더 6종 & KWCAG 2.2 접근성 |

*(전체 버전별 상세 이력은 [00. 문서 변경 이력 · 패치노트](./docs/00_문서_변경이력_패치노트.md)를 참고하세요.)*

---

## 문서 목록 (총 35종 · 양쪽 저장소 동기화)

### 문서 변경 이력 (패치노트)
- [00. 문서 변경 이력 · 패치노트 (`v1.0` ~ `v2.41`)](./docs/00_문서_변경이력_패치노트.md)

### 최신 12/24 공식 제출 산출물 (4종 · `FE v2.39 / BE v2.34` 최신 기준)
- **[★ 종합 기능명세 및 추진 현황 보고서 — A4 3장 인쇄 최적화 (DOCX)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_기능명세_및_추진보고서_v2.39.docx)** · **[바로 인쇄용 (PDF)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_기능명세_및_추진보고서_v2.39.pdf)**
- **[★ 전체 기능명세서 Excel — 62개 기능 100% · API/Flyway V1~V10 3시트 (XLSX)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_기능명세서_v2.39.xlsx)**
- **[★ 중간시연 및 1차 결과발표 프레젠테이션 — 12슬라이드 · 실영상 비교 증빙 수록 (PPTX)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_중간시연_및_결과발표_v2.39.pptx)**

### 아카이브 프로젝트 산출물 (9종 · `v2.13` / `2026-12-09` 마일스톤 보존본)
- **[인쇄용 기능명세 및 추진 현황 보고서 — A4 5장 (DOCX)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_기능명세_및_추진보고서_v2.13.docx)** · **[바로 인쇄용 (PDF)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_기능명세_및_추진보고서_v2.13.pdf)**
- **[기능명세서 Excel — 48개 기능 · 중요도 · 10항목 코치 · 보안 매트릭스 (XLSX)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_기능명세서_v2.13.xlsx)**
- [3주 개발계획서 (DOCX)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_시스템_3주_개발계획서.docx) · [3주 개발계획서 (PDF)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템__3주_개발계획서.pdf)
- [개발 일정표 WBS (XLSX)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_개발%20일정표%28WBS%29_20251202.xlsx)
- [화면설계서 상세문서 (DOCX)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_화면설계서_상세문서_20261202.docx)
- [화면설계서 화면목록 · 항목정의 (XLSX)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_화면설계서_화면목록_항목정의_20261202.xlsx)
- [화면설계서 와이어프레임 (PPTX)](./docs/AI기반%20입시홍보영상_자동%20생성%20시스템_화면설계서_와이어프레임_20261202.pptx)

### 개발 · 연동 · 운영 기술 문서 (21종)
- [01. Spring Boot 4.2.0 백엔드 연동 요청서](./docs/01_SpringBoot_백엔드_연동_요청서.md)
- [02. PostgreSQL Flyway DDL 및 Spring Boot DTO 가이드](./docs/02_PostgreSQL_Flyway_DDL_및_SpringBoot_DTO_가이드.md)
- [03. AI 영상생성 모델 비교 및 파이프라인 가이드 (`Kling 4.0` · `Ollama exaone3.5:7.8b`)](./docs/03_AI_영상생성_모델비교_및_파이프라인_가이드.md)
- [04. 프롬프트 · 영상 변화 이력 및 유닛 소비량 비교 로그](./docs/04_프롬프트_및_영상_변화이력_로그.md)
- [05. 학교 리눅스(Ubuntu) 통합 서버 배포 및 SSH 원격 운영 가이드](./docs/05_학교서버_배포_및_운영_가이드.md)
- [06. PostgreSQL 핵심 17개 테이블 (+ V6/V8/V9 확장 = 앱 20테이블·1뷰) 1장 요약 치트시트](./docs/06_DB_17개_테이블_1장_요약_치트시트.md)
- [07. 자막 STT · 로컬 VLM 검수 · BM 과금 및 확장 아이디어 조사보고서](./docs/07_자막STT_VLM검수_및_BM확장_조사보고서.md)
- [08. v2.18 4종 시나리오 실측 · 1차→2차 반복 수정 · 무료 음성 싱크 심층 연구 보고서](./docs/08_v218_시나리오_반복수정_자막싱크_심층연구보고서.md)
- [09. 대표님 30분 화상 중간 시연 대본 및 체크리스트](./docs/09_대표님_중간시연_30분_발표대본_및_체크리스트.md)
- **PostgreSQL Flyway DDL (`V1`~`V10`, `V1` 17테이블 무변경) 및 학교 SSH DB 설치·접속 가이드**:
  - **[`docs/sql/README.md` (학교 리눅스 SSH · PostgreSQL 16 설치 및 SQL 적용 가이드)](./docs/sql/README.md)** · **[`docs/sql/DB_SSH_QUICKSTART.md` (공용 DB SSH 터널 · DBeaver 퀵스타트)](./docs/sql/DB_SSH_QUICKSTART.md)**
  - [`V1__init.sql`](./docs/sql/V1__init.sql) · [`V2__system_policy_role_permissions.sql`](./docs/sql/V2__system_policy_role_permissions.sql) · [`V3__users_locked_until.sql`](./docs/sql/V3__users_locked_until.sql) · [`V4__users_token_cutoff.sql`](./docs/sql/V4__users_token_cutoff.sql) · [`V5__request_assets_scene_meta.sql`](./docs/sql/V5__request_assets_scene_meta.sql) · [`V6__security_and_cost_hardening.sql`](./docs/sql/V6__security_and_cost_hardening.sql) · [`V7__continuous_video_source_columns.sql`](./docs/sql/V7__continuous_video_source_columns.sql) · [`V8__video_version_plan_and_dialogue.sql`](./docs/sql/V8__video_version_plan_and_dialogue.sql) · [`V9__scenario_presets.sql`](./docs/sql/V9__scenario_presets.sql) · [`V10__duration_5sec_steps_and_preset_defaults.sql`](./docs/sql/V10__duration_5sec_steps_and_preset_defaults.sql)
