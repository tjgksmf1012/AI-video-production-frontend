/**
 * 충남도립대학교 AI 홍보영상 제작 포털 핵심 도메인 모델 및 단일 기준 상수 모듈
 *
 * 역할:
 * - 프론트엔드 전역(스토어 · API 레이어 · S01~S08 화면 · 공개 `/shorts` 뷰어)이 공통으로 사용하는
 *   핵심 도메인 타입, 상태 메타정보, 비용/발화량 계산 공식, 캠퍼스 사진 라이브러리, 기본 시나리오 프리셋을 정의합니다.
 *
 * 백엔드 동기화 주의사항:
 * - `RequestStatus`, `PipelineStep`, `RejectReasonCode`, `RoleFeatureKey` 문자열 값은
 *   Spring Boot 백엔드 Enum 및 DB 컬럼 값과 1:1 매핑되므로 임의 변경을 금지합니다.
 * - `VIDEO_AI_RATES_USD_PER_SEC`과 `calcVideoClipsCostUsd()`는 백엔드 `BigDecimal HALF_UP` 정산 금액과
 *   센트($0.01) 단위까지 일치하도록 정수 밀리달러 반올림 방식을 유지해야 합니다.
 * - `SCRIPT_CHARS_PER_SEC`(초당 4.2자) 및 `SCRIPT_CHAR_LIMITS`는 S03 대본 검증과 백엔드 컷 분할 규격의 단일 기준입니다.
 */

// ==========================================================================
// 1. 계정 · 요청 수명주기 · 파이프라인 · 영상 옵션 핵심 열거형
// ==========================================================================

/** 포털 역할(RBAC): 요청자(학과/팀 담당) · 검수자(입학홍보처 승인/배포) · 시스템 관리자 */
export type UserRole = "REQUESTER" | "REVIEWER" | "ADMIN";
/** 계정 상태: 정상 활성 · 관리자 비활성화 · 로그인 연속 실패 잠금 */
export type UserStatus = "ACTIVE" | "INACTIVE" | "LOCKED";

/**
 * 영상 제작 요청 상태 머신 (DB `content_requests.status`와 1:1 일치):
 * `DRAFT`(임시저장) → `PROPOSAL_READY`(3안 시안 대기) → `QUEUED`(파이프라인 대기) → `GENERATING`(제작 중)
 * → `REVIEW_PENDING`(검수 대기) → (`REJECTED` 수정 요청 또는 `PUBLISH_PENDING` 배포 대기)
 * → `PUBLISH_SCHEDULED`(예약) / `PUBLISHED`(배포 완료) | 예외: `FAILED`(생성 실패), `CANCELED`(취소)
 */
export type RequestStatus =
  | "DRAFT"
  | "PROPOSAL_READY"
  | "QUEUED"
  | "GENERATING"
  | "REVIEW_PENDING"
  | "REJECTED"
  | "FAILED"
  | "PUBLISH_PENDING"
  | "PUBLISH_SCHEDULED"
  | "PUBLISHED"
  | "CANCELED";

/** 5단계 AI 영상 제작 파이프라인 단계 코드 (대본 분할 → 음성 → 영상 클립 → 자막 정렬 → 최종 합성) */
export type PipelineStep = "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE" | "COMPOSE";
/** 각 파이프라인 단계의 실행 상태 */
export type StepStatus = "PENDING" | "RUNNING" | "DONE" | "FAILED";
/** 대본 작성 방식: AI 자동 기획(`AI`) 또는 담당자 직접 입력(`MANUAL`) */
export type ScriptMode = "AI" | "MANUAL";
/** 지원하는 영상 총 길이(초, 5초 단위 2~6컷 구성) */
export type VideoDurationSec = 10 | 15 | 20 | 25 | 30;
/** UI 선택 버튼 렌더링용 영상 길이 목록 상수 */
export const VIDEO_DURATIONS: readonly VideoDurationSec[] = [10, 15, 20, 25, 30] as const;
/** 출력 영상 해상도 (Kling 720p 표준 / 1080p 고화질) */
export type VideoResolution = "720p" | "1080p";
/** 화면 비율 (홈페이지·유튜브 가로형 16:9 / 쇼츠·릴스 세로형 9:16) */
export type AspectRatioCode = "16:9" | "9:16";
/** FFmpeg 합성 시 믹싱할 내장 배경음악 프리셋 코드 */
export type BgmPresetCode = "campus_bright" | "acoustic_calm" | "trendy_beat" | "none";
/** FFmpeg ASS v4+ 자막 번인 및 플레이어 오버레이 자막 스타일 코드 (9종 시네마·TVCF + 레거시 별칭 2종) */
export type SubtitleStyleCode =
  | "cinema_white"
  | "cinema_serif"
  | "cinema_gradient"
  | "glass_pill"
  | "cnsu_badge"
  | "shorts_pop"
  | "highlight_yellow"
  | "dual_speaker"
  | "none"
  | "clean_white"
  | "navy_bar";

/** 레거시 자막 코드(clean_white/navy_bar)를 v2.0 정식 코드(cinema_white/cnsu_badge)로 정규화 */
export function normalizeSubtitleStyleCode(code?: SubtitleStyleCode | string | null): SubtitleStyleCode {
  if (!code) return "cinema_white";
  if (code === "clean_white") return "cinema_white";
  if (code === "navy_bar") return "cnsu_badge";
  return code as SubtitleStyleCode;
}

/** Step 2 TVCF 3-Layer 모션그래픽 템플릿 코드 (Remotion + 학교 RTX 4090 RVM + SFX · $0 로컬) */
export type TvcfTemplateCode =
  | "none"
  | "neon_pop"
  | "studio_frame"
  | "relay_game"
  | "cinema_trailer";

export interface TvcfBeatSpec {
  startSec: number;
  endSec: number;
  headline: string;
  subline?: string;
  accentWord?: string;
}

/** v3.0 FFmpeg 원패스 시네마 컬러 그레이딩 & 35mm 미세 필름 텍스처 룩 코드 ($0) */
export type CinemaColorLookCode =
  | "auto"
  | "clean_campus"
  | "warm_golden"
  | "cinema_2383"
  | "vibrant_pop"
  | "none";

export interface TvcfMotionSpec {
  template?: TvcfTemplateCode;
  deptBadge?: string;
  brandTitle?: string;
  accentColor?: string;
  sfxEnabled?: boolean;
  /** v3.0 시네마 색감 룩 프리셋 */
  colorLook?: CinemaColorLookCode;
  /** v3.0 720p 원본 → 1080p Lanczos+CAS 고선명 업스케일 마스터링 여부 */
  upscaleTo1080p?: boolean;
  /** v5.0 RTX 4090 MMAudio 현장 Foley 합성 여부 */
  foleyEnabled?: boolean;
  /** v5.0 커스텀 엔딩카드 문구 오버라이드 */
  endingCard?: {
    badgeLine?: string;
    headline?: string;
    subline?: string;
    ctaLine?: string;
  };
  /** v5.0 멀티포맷 변환 버전의 화면비 */
  aspectRatio?: AspectRatioCode;
  reframedFromVersion?: number;
  beats?: TvcfBeatSpec[];
  [key: string]: unknown;
}

export const TVCF_TEMPLATES: {
  code: TvcfTemplateCode;
  label: string;
  badge: string;
  desc: string;
  accent: string;
  usesRvm: boolean;
}[] = [
  {
    code: "none",
    label: "클린 풀스크린 (추천)",
    badge: "추천",
    desc: "테두리·배지 없이 실사 영상·자막·공식 엔딩카드에 집중",
    accent: "#38BDF8",
    usesRvm: false,
  },
  {
    code: "neon_pop",
    label: "네온 임팩트",
    badge: "쇼츠·릴스",
    desc: "인물 뒤로 지나가는 굵은 네온 타이틀 + 강조 배지",
    accent: "#B4FF00",
    usesRvm: true,
  },
  {
    code: "studio_frame",
    label: "스튜디오 프레임",
    badge: "테두리형 (선택)",
    desc: "얇은 프레임 테두리 + 상단 학과·키워드 배지 표시",
    accent: "#38BDF8",
    usesRvm: true,
  },
  {
    code: "relay_game",
    label: "챌린지 스테이지",
    badge: "숏폼·릴스",
    desc: "상단 진행 바 + 입체 단계 타이틀 + 경쾌한 효과음",
    accent: "#F59E0B",
    usesRvm: true,
  },
  {
    code: "cinema_trailer",
    label: "영화 예고편 톤",
    badge: "시네마",
    desc: "영화관 화면비 + 감성 명조 헤드라인 타이틀",
    accent: "#E8D28A",
    usesRvm: false,
  },
];

/** v1.0.5 음성 방식 옵션 (RTX 4090 Qwen3-TTS 1.7B GPU 성우 기본 추천 $0 · Kling 네이티브 립싱크 선택) */
export interface VoiceModeOption {
  code: string;
  label: string;
  shortLabel: string;
  group: "VOICEOVER" | "LIPSYNC";
  desc: string;
  recommended?: boolean;
}

export const VOICE_MODES: readonly VoiceModeOption[] = [
  {
    code: "supertonic_f1",
    label: "AI 방송 성우 · 밝은 여성 (추천)",
    shortLabel: "AI 성우 · 밝은 여성",
    group: "VOICEOVER",
    desc: "자연스러운 호흡·감정의 Qwen3-TTS GPU 성우 + 99% 정확한 한국어 발음 · 검수실 무료 재녹음",
    recommended: true,
  },
  {
    code: "supertonic_f2",
    label: "AI 방송 성우 · 차분한 여성",
    shortLabel: "AI 성우 · 차분한 여성",
    group: "VOICEOVER",
    desc: "다정한 선배·캠퍼스 다큐 톤의 따뜻한 여성 성우 내레이션 (무료)",
  },
  {
    code: "supertonic_m1",
    label: "AI 방송 성우 · 신뢰감 남성",
    shortLabel: "AI 성우 · 신뢰감 남성",
    group: "VOICEOVER",
    desc: "안정적이고 차분한 대학·학과 공식 홍보 남성 아나운서 톤 (무료)",
  },
  {
    code: "supertonic_m2",
    label: "AI 방송 성우 · 에너제틱 남성",
    shortLabel: "AI 성우 · 에너제틱 남성",
    group: "VOICEOVER",
    desc: "활기차고 힘 있는 숏폼·실습 소개 남성 성우 톤 (무료)",
  },
  {
    code: "kling_native",
    label: "영상 속 인물 직접 말하기 (Kling 립싱크·현장음)",
    shortLabel: "인물 직접 말하기",
    group: "LIPSYNC",
    desc: "화면 속 인물이 실제 입모양과 현장 효과음까지 한 번에 말하는 인터뷰·연기 스타일",
  },
] as const;

export function isBroadcastVoiceoverCode(code?: string | null): boolean {
  if (!code) return false;
  const norm = code.trim().toLowerCase();
  return norm.startsWith("supertonic_") || norm.startsWith("qwen_") || norm.startsWith("studio_vo_");
}

export function getVoiceModeLabel(code?: string | null): string {
  if (!code) return VOICE_MODES[0].shortLabel;
  const found = VOICE_MODES.find((v) => v.code === code);
  if (found) return found.shortLabel;
  if (isBroadcastVoiceoverCode(code)) return VOICE_MODES[0].shortLabel;
  return "인물 직접 말하기";
}

/** v7.0 스튜디오 1클릭 3대 영상 장르 스타일 프리셋 */
export interface StudioGenrePreset {
  id: "cinema" | "shorts" | "interview";
  title: string;
  badge: string;
  desc: string;
  durationSec: VideoDurationSec;
  aspectRatio: AspectRatioCode;
  ttsVoice: string;
  tvcfTemplate: TvcfTemplateCode;
  subtitleStyle: SubtitleStyleCode;
  colorLook: CinemaColorLookCode;
  bgmPreset: BgmPresetCode;
}

export const STUDIO_GENRE_PRESETS: readonly StudioGenrePreset[] = [
  {
    id: "cinema",
    title: "클린 시네마 홍보형",
    badge: "추천",
    desc: "테두리 없는 30초 풀스크린 스토리 · 방송 성우 · 유튜브·홈페이지 가로형",
    durationSec: 30,
    aspectRatio: "16:9",
    ttsVoice: "supertonic_f1",
    tvcfTemplate: "none",
    subtitleStyle: "cinema_white",
    colorLook: "clean_campus",
    bgmPreset: "campus_bright",
  },
  {
    id: "shorts",
    title: "숏폼 임팩트형",
    badge: "쇼츠·릴스",
    desc: "경쾌한 20초 리듬 + 또렷한 강조 자막 · 세로형 SNS용",
    durationSec: 20,
    aspectRatio: "9:16",
    ttsVoice: "supertonic_f1",
    tvcfTemplate: "none",
    subtitleStyle: "shorts_pop",
    colorLook: "vibrant_pop",
    bgmPreset: "trendy_beat",
  },
  {
    id: "interview",
    title: "재학생 인터뷰형",
    badge: "직접 말하기",
    desc: "화면 속 인물이 직접 이야기하는 자연스러운 안내형",
    durationSec: 20,
    aspectRatio: "16:9",
    ttsVoice: "kling_native",
    tvcfTemplate: "none",
    subtitleStyle: "cinema_white",
    colorLook: "clean_campus",
    bgmPreset: "none",
  },
] as const;

/** 충남도립대학교 공식 사진함 (`www.cnsu.ac.kr` 동기화 자산) 단건 모델 */
export interface CampusMediaAsset {
  id: string;
  scope: "UNIVERSITY" | "DEPARTMENT";
  deptSlug?: string | null;
  deptName: string;
  title: string;
  description: string;
  sceneTag: PhotoSceneTag;
  imageUrl: string;
  thumbUrl: string;
  sourcePageUrl?: string | null;
  width: number;
  height: number;
  qualityScore: number;
  cleanRecommended: boolean;
  hasBannerText: boolean;
  sourceType: string;
  active: boolean;
  syncedAt?: string | null;
}

export interface CampusMediaDepartmentCount {
  slug: string;
  name: string;
  count: number;
}

export interface CampusMediaListResponse {
  items: CampusMediaAsset[];
  totalCount: number;
  universityCount: number;
  departmentCount: number;
  departmentCounts: CampusMediaDepartmentCount[];
  lastSyncedAt?: string | null;
}

export interface CampusMediaSyncResult {
  importedCount: number;
  updatedCount: number;
  skippedLowResOrPoster: number;
  rejectedExternalOrCnu: number;
  failedCount: number;
  departmentsSynced: string[];
  summary: string;
}

/** v5.0 S03 1클릭 학과 추천 공식 화보 응답 모델 */
export interface CampusPhotoRecommendedResponse {
  deptName: string;
  items: CampusMediaAsset[];
  deptMatchedCount: number;
  fallbackUsed: boolean;
  notice: string;
}

/** v5.0 충남도립대학교 14개 학과 스토리텔링 DNA 응답 모델 */
export interface DepartmentDnaResponse {
  deptName: string;
  teenHookKo: string;
  misconceptionTwistKo: string;
  careerPayoffKo: string;
  verifiedDeptFactKo: string;
  universityKillerFactsKo: string;
  practiceAttireArcNote: string;
  suggestedTitle: string;
  suggestedPurpose: string;
  suggestedScript: string;
}
/** 참조 사진의 장면 역할 태그 (AI 시안 생성 시 어느 컷에 어떤 사진을 자동 매칭할지 판단하는 기준) */
export type PhotoSceneTag =
  | "CAMPUS_AERIAL"
  | "CLASSROOM_LAB"
  | "FACILITY"
  | "CHARACTER"
  | "EVENT";

/** 참조 사진 장면 태그별 한국어 라벨 및 매칭 가이드 메타데이터 */
export const PHOTO_SCENE_TAGS: {
  code: PhotoSceneTag;
  label: string;
  short: string;
  hint: string;
}[] = [
  {
    code: "CAMPUS_AERIAL",
    label: "캠퍼스 전경(드론)",
    short: "캠퍼스 전경",
    hint: "본관·운동장·항공 전경 (오프닝/엔딩)",
  },
  {
    code: "CLASSROOM_LAB",
    label: "강의실·실습실",
    short: "강의실·실습실",
    hint: "전공 수업·컴퓨터/장비 실습 현장",
  },
  {
    code: "FACILITY",
    label: "기숙사·시설",
    short: "기숙사·시설",
    hint: "생활관·도서관·복지·학생공간",
  },
  {
    code: "CHARACTER",
    label: "등장인물(선배)",
    short: "등장인물",
    hint: "전 장면 동일 인물 유지",
  },
  {
    code: "EVENT",
    label: "행사·특강",
    short: "행사·특강",
    hint: "입시설명회·특강·캠퍼스 행사",
  },
];

/** 사진 장면 태그 코드를 짧은 한국어 배지 문구로 변환합니다(미지정 시 `"캠퍼스 참조"`). */
export function getPhotoSceneTagLabel(tag?: PhotoSceneTag | string | null): string {
  if (!tag) return "캠퍼스 참조";
  const found = PHOTO_SCENE_TAGS.find((t) => t.code === tag);
  return found ? found.short : "캠퍼스 참조";
}

/** S06 검수 반려 시 선택하는 표준 사유 코드 */
export type RejectReasonCode =
  | "SCRIPT_ERROR"
  | "VOICE_UNNATURAL"
  | "SUBTITLE_SYNC"
  | "VIDEO_QUALITY"
  | "OTHER";

// ==========================================================================
// 2. 영상 AI 단가 · 컷 수 계산 · 공통 영문 프롬프트 규격
// ==========================================================================

/**
 * 영상 AI(Kling 4.0 / 4.0 Flash 공식 글로벌 API · 네이티브 한국어 음성 통합) 기준 초당 API 단가 (USD)
 * - Kling 4.0 720p: 1.0 Unit/초 ($0.157/초, 15초 약 $2.36 / 30초 약 $4.71)
 * - Kling 4.0 1080p: 1.5 Units/초 ($0.235/초, 15초 약 $3.53 / 30초 약 $7.05)
 * - Kling 4.0 Flash 720p (저비용 테스트): 0.6 Units/초 ($0.094/초, 15초 약 $1.41)
 * - 프롬프트 코치(로컬 GPU Ollama exaone3.5:7.8b) · 한국어 음성(Kling 네이티브) = $0
 */
export const VIDEO_AI_RATES_USD_PER_SEC = {
  preview360p: 0.094,
  "720p": 0.157,
  "1080p": 0.235,
} as const;

/** Kling 표준 단일 클립 기본 길이(초) */
export const VIDEO_CUT_SEC = 5;

/**
 * 12/3 비교 테스트 + 12/6 노션 가이드(#02-rev) 반영 공통 영문 프롬프트 생성기
 * - 화면비율(16:9 / 9:16) 동적 치환
 * - 대학생 사복·과잠(college varsity jackets) 허용 및 고교 교복(no high school uniforms) 차단
 * - 주인공 등장 씬에만 `same character as the reference image` 부착 (전경 드론 컷 얼굴 환각 방지)
 * - AI 영상 내 깨진 한글/숫자/로고 생성 방지를 위해 `no text on screen`, `no letters` 등을 강제 포함
 */
export function buildVideoCommonPromptSuffix(
  aspectRatio: AspectRatioCode = "16:9",
  includeCharacterRef = false,
): string {
  const aspectDesc = aspectRatio === "9:16" ? "vertical 9:16" : "widescreen 16:9";
  const charRef = includeCharacterRef ? ", same character as the reference image" : "";
  return `Korean university campus, ${aspectDesc}, college students in casual clothes or college varsity jackets, no high school uniforms, warm golden-hour sunlight, natural cinematic color grading, realistic live-action, shallow depth of field, soft ambient sound only, no music, no text on screen, no letters, no numbers on screens or signs, no logos, no captions, no watermark${charRef}.`;
}

/** 12/3 비교 테스트 + 12/6 노션 가이드 반영 기본 공통 영문 프롬프트 */
export const VIDEO_COMMON_PROMPT_SUFFIX = buildVideoCommonPromptSuffix("16:9", false);

/** 영상 총 길이(10/15/20/25/30초)를 5초 단위 장면 컷 수(2/3/4/5/6컷)로 변환 */
export function getCutCountForDuration(durationSec: VideoDurationSec): 2 | 3 | 4 | 5 | 6 {
  const cuts = Math.max(2, Math.min(6, Math.round(durationSec / 5)));
  return cuts as 2 | 3 | 4 | 5 | 6;
}

/** v1.1.0 요청별 선택 가능한 영상 생성 AI 모델 코드 (Flagship 패키지 지원 3대 모델 + 480p 초안) */
export type VideoModelCode =
  | "kling-4.0"
  | "kling-4.0-flash"
  | "kling-4.5-preview"
  | "kling-4.5-preview-draft";

export interface VideoModelOption {
  code: VideoModelCode;
  label: string;
  shortLabel: string;
  badge: string;
  /** 초당 Kling 유닛(720p 또는 고정 해상도 기준) */
  unitsPerSec: number;
  /** 초당 USD 단가(720p 또는 고정 해상도 기준) */
  ratePerSecUsd: number;
  /** 모델이 단일 해상도로 고정되는 경우 (예: 480p / 720p / 1080p), null이면 720p/1080p 선택 가능 */
  fixedResolutionLabel: string | null;
  maxSinglePassSec: number;
  desc: string;
  recommended?: boolean;
}

export const VIDEO_MODELS: readonly VideoModelOption[] = [
  {
    code: "kling-4.0",
    label: "Kling 4.0 표준 (추천 · 균형형)",
    shortLabel: "Kling 4.0 표준",
    badge: "추천",
    unitsPerSec: 1.0,
    ratePerSecUsd: 0.157,
    fixedResolutionLabel: null,
    maxSinglePassSec: 30,
    desc: "캠퍼스 실사 사진 최대 10장 정밀 반영 · 720p(1.0U/초) 생성 후 무료 1080p 보정",
    recommended: true,
  },
  {
    code: "kling-4.0-flash",
    label: "Kling 4.0 Flash (가성비 · -40%)",
    shortLabel: "Kling 4.0 Flash",
    badge: "-40%",
    unitsPerSec: 0.6,
    ratePerSecUsd: 0.094,
    fixedResolutionLabel: "720p",
    maxSinglePassSec: 20,
    desc: "비용 40% 절감(0.6U/초) · 720p 실전 제작 + 무료 1080p 보정 (30초는 15초×2막)",
  },
  {
    code: "kling-4.5-preview-draft",
    label: "Kling 4.5 초안 (480p · -58%)",
    shortLabel: "Kling 4.5 초안",
    badge: "최저가",
    unitsPerSec: 0.42,
    ratePerSecUsd: 0.066,
    fixedResolutionLabel: "480p 초안",
    maxSinglePassSec: 45,
    desc: "가장 저렴한 시안·동작 테스트(0.42U/초) · Kling 4.5 최신 연출을 480p 초안으로 빠른 확인",
  },
  {
    code: "kling-4.5-preview",
    label: "Kling 4.5 Preview (최고화질 1080p)",
    shortLabel: "Kling 4.5 Preview",
    badge: "최고화질",
    unitsPerSec: 1.57,
    ratePerSecUsd: 0.246,
    fixedResolutionLabel: "1080p",
    maxSinglePassSec: 45,
    desc: "최신 세대 물리·표정·네이티브 1080p(1.57U/초) · 대표 홍보영상용 (대기열 다소 소요)",
  },
] as const;

export function normalizeVideoModelCode(code?: string | null): VideoModelCode {
  if (!code) return "kling-4.0";
  const norm = code.trim().toLowerCase();
  if (
    norm === "kling-4.0" ||
    norm === "kling-4.0-flash" ||
    norm === "kling-4.5-preview" ||
    norm === "kling-4.5-preview-draft"
  ) {
    return norm;
  }
  return "kling-4.0";
}

export function getVideoModelOption(code?: string | null): VideoModelOption {
  const norm = normalizeVideoModelCode(code);
  return VIDEO_MODELS.find((m) => m.code === norm) ?? VIDEO_MODELS[0];
}

/**
 * 확정 영상 AI(Kling 4.0 / 4.0 Flash / 4.5 Preview 기준) 초당 단가(USD) 조회.
 */
export function resolveVideoModelRatePerSecUsd(
  resolution: VideoResolution = "720p",
  videoModel: VideoModelCode | string = "kling-4.0",
): number {
  const norm = normalizeVideoModelCode(videoModel);
  if (norm === "kling-4.5-preview-draft") return 0.066;
  if (norm === "kling-4.5-preview") return 0.246;
  if (norm === "kling-4.0-flash") return 0.094;
  return VIDEO_AI_RATES_USD_PER_SEC[resolution] ?? VIDEO_AI_RATES_USD_PER_SEC["720p"];
}

/** 선택 모델·해상도·길이 기준 예상 소모 Kling 유닛 수(소수점 1자리) 계산 */
export function calcVideoClipsUnits(
  durationSec: number,
  resolution: VideoResolution = "720p",
  videoModel: VideoModelCode | string = "kling-4.0",
): number {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  const norm = normalizeVideoModelCode(videoModel);
  const unitsPerSec =
    norm === "kling-4.5-preview-draft"
      ? 0.42
      : norm === "kling-4.5-preview"
        ? 1.57
        : norm === "kling-4.0-flash"
          ? 0.6
          : resolution === "1080p"
            ? 1.5
            : 1.0;
  return +(safeDuration * unitsPerSec).toFixed(1);
}

/**
 * 확정 영상 AI(Kling 기준) 최종 클립 생성 예상 비용(USD) 계산.
 * - 부동소수점 오차(`0.157 * 15 = 2.3549999...`) 때문에 JavaScript `toFixed`가
 *   백엔드 Java `BigDecimal.setScale(2, RoundingMode.HALF_UP)`와 1센트 어긋나는 문제를 막기 위해
 *   정수 밀리달러(`rate * 1000`) 연산 후 `+5 / 10` 사사오입을 수행합니다.
 */
export function calcVideoClipsCostUsd(
  durationSec: number,
  resolution: VideoResolution = "720p",
  videoModel: VideoModelCode | string = "kling-4.0",
): number {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  const rate = resolveVideoModelRatePerSecUsd(resolution, videoModel);
  const rateMilliUsd = Math.round(rate * 1000);
  const totalMilliUsd = Math.round(safeDuration * rateMilliUsd);
  const totalCents = Math.floor((totalMilliUsd + 5) / 10);
  return totalCents / 100;
}

// ==========================================================================
// 3. UI 표시용 마스터 상수 및 한국어 발화량(초당 4.2자) 검증 규격
// ==========================================================================

/** S03 화질 선택 UI 옵션 목록 */
export const VIDEO_RESOLUTIONS: {
  code: VideoResolution;
  label: string;
  ratePerSecUsd: number;
  desc: string;
}[] = [
  { code: "720p", label: "표준 화질 (추천)", ratePerSecUsd: 0.157, desc: "720p 생성 후 자동 1080p 고선명 보정 (무료)" },
  { code: "1080p", label: "최고 화질 (1080p)", ratePerSecUsd: 0.235, desc: "처음부터 네이티브 1080p 생성" },
];

/** S03 화면 비율 선택 UI 옵션 목록 */
export const ASPECT_RATIOS: { code: AspectRatioCode; label: string; short: string }[] = [
  { code: "16:9", label: "16:9 가로형 (홈페이지·유튜브)", short: "16:9 가로" },
  { code: "9:16", label: "9:16 세로형 (쇼츠·릴스)", short: "9:16 세로" },
];

/** S03 배경음악 선택 UI 옵션 목록 (기본값: 없음 — Kling 영상 자체 배경음·환경음 사용) */
export const BGM_PRESETS: { code: BgmPresetCode; label: string }[] = [
  { code: "none", label: "배경음악 없음" },
  { code: "campus_bright", label: "밝은 캠퍼스 배경음악" },
  { code: "acoustic_calm", label: "차분한 어쿠스틱" },
  { code: "trendy_beat", label: "경쾌한 숏폼 음악" },
];

/** 요청 상태별 한국어 배지 라벨 · 상태 점 색상 · 진행 중 펄스 애니메이션 여부 */
export const REQUEST_STATUS_META: Record<
  RequestStatus,
  { label: string; dotColor: string; pulse?: boolean }
> = {
  DRAFT: { label: "임시저장", dotColor: "#6B7280" },
  PROPOSAL_READY: { label: "시안 선택", dotColor: "#0F3D75" },
  QUEUED: { label: "대기", dotColor: "#0284C7" },
  GENERATING: { label: "만드는 중", dotColor: "#0F3D75", pulse: true },
  REVIEW_PENDING: { label: "검수 대기", dotColor: "#B45309" },
  REJECTED: { label: "수정 요청", dotColor: "#C81E1E" },
  FAILED: { label: "생성 실패", dotColor: "#C81E1E" },
  PUBLISH_PENDING: { label: "승인 완료", dotColor: "#157347" },
  PUBLISH_SCHEDULED: { label: "승인 완료", dotColor: "#157347" },
  PUBLISHED: { label: "승인 완료", dotColor: "#157347" },
  CANCELED: { label: "취소", dotColor: "#9CA3AF" },
};

/** 사용자 역할 코드 → 한국어 표시 라벨 맵 */
export const ROLE_LABEL: Record<UserRole, string> = {
  REQUESTER: "요청자",
  REVIEWER: "검수자",
  ADMIN: "관리자",
};

/** S05 진행 현황 타임라인 단계 라벨 정의 */
export const PIPELINE_STEPS: { key: PipelineStep; label: string; short: string }[] = [
  { key: "SCRIPT", label: "1. 장면별 대본 나누기", short: "기획" },
  { key: "CLIPS", label: "2. AI 장면 영상·음성 만들기", short: "영상" },
  { key: "SUBTITLE", label: "3. 한글 자막 시간 맞추기", short: "자막" },
  { key: "COMPOSE", label: "4. 최종 영상 편집 완성", short: "완성" },
];

/** 공백 제외 한국어 발화 속도 기준 (노션 가이드·프론트·백엔드 단일 규격: 초당 4.2자, 5초 1컷 권장 16~20자) */
export const SCRIPT_CHARS_PER_SEC = 4.2;
/** 5초 1컷 기준 권장 최소 발화 글자수 */
export const SCRIPT_CUT_RECOMMENDED_MIN = 16;
/** 5초 1컷 기준 권장 최대 발화 글자수 */
export const SCRIPT_CUT_RECOMMENDED_MAX = 20;
/** 5초 1컷 기준 경고 상한 글자수 (초과 시 발화가 5초를 넘어 잘릴 위험 안내) */
export const SCRIPT_CUT_WARN_MAX = 24;

/** 공백(스페이스·줄바꿈)을 제외한 실제 발화 글자수(유니코드 코드포인트 단위) 계산 */
export function countSpeechChars(text: string): number {
  return Array.from(String(text ?? "").replace(/\s+/g, "")).length;
}

/** 공백 제외 글자수 기반 예상 한국어 발화 시간(초, 소수점 1자리) 계산 */
export function estimateSpeechSec(text: string): number {
  return +(countSpeechChars(text) / SCRIPT_CHARS_PER_SEC).toFixed(1);
}

/** 영상 길이별 공백 제외 발화 글자수 권장·상한 규격 (10~30초, 5초 단위 2~6컷) */
export const SCRIPT_CHAR_LIMITS: Record<
  VideoDurationSec,
  { recommendedMin: number; recommendedMax: number; hardMax: number }
> = {
  10: { recommendedMin: 32, recommendedMax: 40, hardMax: 48 },
  15: { recommendedMin: 48, recommendedMax: 60, hardMax: 72 },
  20: { recommendedMin: 64, recommendedMax: 80, hardMax: 96 },
  25: { recommendedMin: 80, recommendedMax: 100, hardMax: 120 },
  30: { recommendedMin: 96, recommendedMax: 120, hardMax: 144 },
};

/** 자막 시각 스타일 9종 선택지 목록 */
export const SUBTITLE_STYLES: { code: SubtitleStyleCode; label: string }[] = [
  { code: "cinema_white", label: "시네마 화이트" },
  { code: "cinema_serif", label: "시네마 명조" },
  { code: "cinema_gradient", label: "시네마 그라데이션" },
  { code: "glass_pill", label: "글래스 필" },
  { code: "cnsu_badge", label: "충남도립대 공식" },
  { code: "shorts_pop", label: "쇼츠 팝 강조" },
  { code: "highlight_yellow", label: "옐로 하이라이트" },
  { code: "dual_speaker", label: "2인 대화 뱃지" },
  { code: "none", label: "자막 없음" },
];

/** S06 검수 반려 사유 선택지 목록 */
export const REJECT_REASONS: { code: RejectReasonCode; label: string }[] = [
  { code: "SCRIPT_ERROR", label: "대본·정보 오류" },
  { code: "VOICE_UNNATURAL", label: "음성·발음 어색" },
  { code: "SUBTITLE_SYNC", label: "자막 오타·싱크" },
  { code: "VIDEO_QUALITY", label: "특정 컷 영상 품질 미흡" },
  { code: "OTHER", label: "기타" },
];

/** 충남도립대학교 전체 및 14개 학과 목록 (요청 생성·필터·사용자 관리 드롭다운 공용) */
export const CNSU_DEPARTMENTS = [
  "충남도립대학교",
  "홍보전략팀",
  "컴퓨터공학과",
  "자치행정학과",
  "경찰행정학과",
  "소방안전관리학과",
  "건설안전방재학과",
  "환경에너지학과",
  "전기전자공학과",
  "건축인테리어학과",
  "토지행정학과",
  "호텔조리제빵학과",
  "뷰티코디네이션학과",
  "작업치료학과",
  "스마트농생명학과",
  "첨단기술융합학부",
] as const;

// ==========================================================================
// 4. 캠퍼스 공식·샘플 사진 라이브러리 (S03 원클릭 첨부용 정적 자산)
// ==========================================================================

/** 내장 캠퍼스 참조 사진 라이브러리 항목 모델 (`public/samples/campus/*` 매핑) */
export interface CampusPhotoLibraryItem {
  id: string;
  name: string;
  category: string;
  /** 이미지 로딩 전 표시할 대표 배경색 (Hex) */
  color: string;
  imageUrl: string;
  sceneTag: PhotoSceneTag;
  /** AI 프롬프트 생성 시 참고할 사진 장면 설명 */
  description: string;
  /** 대학 공식 촬영본 여부 (`true`인 항목은 프리셋의 "공식 사진 자동 첨부" 대상) */
  official: boolean;
}

/** S03 스마트 제작에서 별도 업로드 없이 바로 첨부할 수 있는 충남도립대 공식·샘플 캠퍼스 사진 카탈로그 */
export const CAMPUS_PHOTO_LIBRARY: readonly CampusPhotoLibraryItem[] = [
  {
    id: "lib-cnsu-summer",
    name: "충남도립대 본관·학생회관 (여름 항공).jpg",
    category: "공식 캠퍼스",
    color: "#1B365D",
    imageUrl: "/samples/campus/cnsu-campus-summer.jpg",
    sceneTag: "CAMPUS_AERIAL",
    description:
      "담쟁이 덩굴이 덮인 붉은 벽돌 본관, 학생회관, 푸른 산자락이 어우러진 충남도립대학교 여름 캠퍼스 항공 전경",
    official: true,
  },
  {
    id: "lib-cnsu-spring",
    name: "충남도립대 전체 캠퍼스 (봄 항공).jpg",
    category: "공식 캠퍼스",
    color: "#224468",
    imageUrl: "/samples/campus/cnsu-campus-spring.jpg",
    sceneTag: "CAMPUS_AERIAL",
    description:
      "벚꽃 핀 교정, 넓은 운동장, 기숙사, 해오름관, 칠갑산 자락이 한눈에 담긴 충남도립대학교 봄 전체 항공 전경",
    official: true,
  },
  {
    id: "lib-cnsu-game-lab",
    name: "컴퓨터·게임 3D 실습실.jpg",
    category: "공식 실습실",
    color: "#1E4337",
    imageUrl: "/samples/campus/cnsu-game-lab.jpg",
    sceneTag: "CLASSROOM_LAB",
    description:
      "대형 모니터로 게임 디자인·3D 모델링을 실습하는 학생들과 교수님 수업 현장",
    official: true,
  },
  {
    id: "lib-cnsu-iot-lab",
    name: "예지관 2211호 IoT·아두이노 실습실.jpg",
    category: "공식 실습실",
    color: "#1F3B4D",
    imageUrl: "/samples/campus/cnsu-iot-lab.jpg",
    sceneTag: "CLASSROOM_LAB",
    description:
      "깔끔한 대형 모니터가 배치된 예지관 2211호 컴퓨터·IoT 실습실 수업 현장",
    official: true,
  },
  {
    id: "lib-campus-autumn",
    name: "칠갑산_캠퍼스_전경.jpg",
    category: "캠퍼스",
    color: "#1B365D",
    imageUrl: "/samples/campus/campus-autumn.jpg",
    sceneTag: "CAMPUS_AERIAL",
    description: "가을 단풍이 어우러진 칠갑산 자락 캠퍼스 전경 샘플",
    official: false,
  },
  {
    id: "lib-dormitory",
    name: "신축_학생생활관.jpg",
    category: "기숙사",
    color: "#2B3A4A",
    imageUrl: "/samples/campus/dormitory.jpg",
    sceneTag: "FACILITY",
    description: "쾌적한 신축 학생생활관(기숙사) 외관 및 휴식 공간",
    official: false,
  },
  {
    id: "lib-ai-lab",
    name: "AI_소프트웨어_실습실.jpg",
    category: "실습실",
    color: "#1E4337",
    imageUrl: "/samples/campus/ai-lab.jpg",
    sceneTag: "CLASSROOM_LAB",
    description: "최신 워크스테이션이 구비된 AI·소프트웨어 실습실",
    official: false,
  },
  {
    id: "lib-library",
    name: "중앙도서관_열람실.jpg",
    category: "시설",
    color: "#2D3E50",
    imageUrl: "/samples/campus/library.jpg",
    sceneTag: "FACILITY",
    description: "따뜻한 채광의 중앙도서관 열람실 및 팀 스터디 공간",
    official: false,
  },
  {
    id: "lib-kitchen",
    name: "호텔조리_베이커리실습실.jpg",
    category: "실습실",
    color: "#4A3F35",
    imageUrl: "/samples/campus/culinary-lab.jpg",
    sceneTag: "CLASSROOM_LAB",
    description: "전문 조리·베이커리 장비를 갖춘 호텔조리제빵학과 실습실",
    official: false,
  },
  {
    id: "lib-lecture",
    name: "자치행정_세미나강의실.jpg",
    category: "강의실",
    color: "#1E3A5F",
    imageUrl: "/samples/campus/lecture-hall.jpg",
    sceneTag: "CLASSROOM_LAB",
    description: "토론식 세미나와 멘토링 수업이 이루어지는 강의실",
    official: false,
  },
] as const;

// ==========================================================================
// 5. 핵심 도메인 엔티티 모델 (사용자 · 요청 · 시안 · 버전 · 검수 · 파이프라인)
// ==========================================================================

/** 포털 사용자 요약 모델 (로그인 세션 및 S08 사용자 관리 테이블 공용) */
export interface UserSummary {
  id: number;
  name: string;
  dept: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  /** 연속 로그인 실패 횟수 (정책 임계치 도달 시 `LOCKED` 전환) */
  failedLoginCount: number;
  lastLoginAt: string;
  /** 임시 비밀번호 최초 로그인 상태 — `true`이면 비밀번호 변경 전까지 포털 기능 이용 제한 */
  mustChangePassword?: boolean;
}

/** 요청에 첨부된 참조 사진 모델 (Image-to-Video 참조용 `I2V_REF` 또는 엔딩카드용 `ENDING_CARD`) */
export interface RequestPhoto {
  id: string;
  name: string;
  color: string;
  /** 로컬 미리보기용 임시 Base64 Data URL(서버 업로드 전) */
  dataUrl?: string;
  /** 서버 스토리지 또는 정적 `/samples/...` 이미지 경로 */
  imageUrl?: string;
  role: "I2V_REF" | "ENDING_CARD";
  sceneTag?: PhotoSceneTag;
  description?: string;
}

/** 요청에 첨부된 참고 문서(PDF/DOCX/HWP 등) 및 자동 추출 핵심 팩트 목록 */
export interface RequestDocument {
  id: string;
  name: string;
  sizeLabel: string;
  facts: string[];
}

/** 3안 시안(A/B/C) 내부의 개별 5초 장면 컷 명세 */
export interface ProposalScene {
  sceneNo: number;
  durationSec?: number;
  timeRangeLabel?: string;
  /** 화면에 표시되는 컷 제목 (예: `"1컷 · 캠퍼스 오프닝"`) */
  label: string;
  /** 썸네일 미존재 시 스토리보드 카드 배경색 */
  bg: string;
  imageUrl?: string;
  /** 해당 컷의 한국어 내레이션/대사 */
  narrationKo: string;
  /** 영상 AI(Kling)에 전달할 영문 연출 프롬프트 */
  visualPromptEn?: string;
  /** 이 컷의 I2V 참조로 연결된 `RequestPhoto.id` (없으면 Text-to-Video) */
  photoId: string | null;
  /** V13 구조화 화자 코드 (`NARRATOR` | `A` | `B`) */
  speaker?: string | null;
  /** V13 구조화 화자 표시명 (예: `수험생`, `선배`, `교수님`) */
  speakerLabel?: string | null;
}

/** S03 Step 3에서 제안되는 3가지 톤의 영상 기획 시안 중 1개 */
export interface ProposalVariant {
  id: string;
  code: "A" | "B" | "C";
  name: string;
  tone: string;
  scenes: ProposalScene[];
}

/** 자막 타임라인 1개 구간(큐) — S06 자막 편집기와 공개 `/shorts` 플레이어에서 공용 */
export interface SubtitleCue {
  /** 1-based 순번 (`normalizeSubtitleCues`로 항상 1부터 정규화) */
  index: number;
  startSec: number;
  endSec: number;
  sceneLabel: string;
  text: string;
  /** 2인 대화형 시나리오일 때 화자 구분 라벨(예: `"수험생"`, `"선배"`) */
  speaker?: string | null;
}

/** 특정 영상 버전 생성 당시 확정되어 있던 컷별 기획 스냅샷 항목(버전 비교·부분 재생성 기준) */
export interface VideoVersionPlanSnapshotScene {
  sceneNo: number;
  durationSec?: number | null;
  timeRangeLabel?: string | null;
  label?: string | null;
  narrationKo?: string | null;
  visualPromptEn?: string | null;
  photoId?: string | null;
  bg?: string | null;
}

/** 특정 영상 버전(`v1`, `v2`...) 생성 시점의 전체 기획 스냅샷 */
export interface VideoVersionPlanSnapshot {
  title?: string | null;
  dept?: string | null;
  purpose?: string | null;
  durationSec?: number | null;
  scriptMode?: string | null;
  scriptText?: string | null;
  proposalId?: string | null;
  proposalCode?: string | null;
  proposalName?: string | null;
  tone?: string | null;
  scenes?: VideoVersionPlanSnapshotScene[];
}

/** V14+ 로컬 RTX 4090 멀티모달 Vision QA 리포트 (qwen2.5vl:7b · $0) */
export interface VisualQaReport {
  model?: string;
  visualScore?: number;
  severity?: "OK" | "WARN" | "CRITICAL";
  summary?: string;
  issues?: string[];
  sceneDescriptions?: string[];
  sampledTimestamps?: number[];
}

/** v4.0 수험생 · 공모전 심사위원 관점 냉정 매력도 평가 리포트 ($0 RTX 4090 qwen2.5:14b) */
export interface ViewerAppealReport {
  model?: string;
  appealScore?: number;
  grade?: string;
  hookPower?: number;
  storyEmotion?: number;
  visualAction?: number;
  enrollDesire?: number;
  schoolIdentity?: number;
  teenReaction?: string;
  judgeVerdict?: string;
  topImprovements?: string[];
}

/** V14 Post-Kling 자동 음성·발음·시각컷·화면·수험생 매력도 품질 진단 리포트 ($0 RTX 4090) */
export interface SpeechQaReport {
  severity?: "OK" | "WARN" | "CRITICAL";
  method?: string;
  matchedCuts?: number;
  totalCuts?: number;
  coveragePct?: number;
  schoolNameExpected?: boolean;
  schoolNameHeard?: boolean;
  affectedCuts?: number[];
  visualCutBoundaries?: number[];
  warnings?: string[];
  transcript?: string;
  visualQa?: VisualQaReport | null;
  viewerAppeal?: ViewerAppealReport | null;
}

/** 완성 또는 부분 재생성으로 누적 관리되는 영상 버전 엔티티 (`v1`, `v2`, ...) */
export interface VideoVersion {
  version: number;
  createdAt: string;
  videoUrl: string | null;
  thumbnailUrl?: string | null;
  resolution?: VideoResolution;
  cues: SubtitleCue[];
  /** 버전 생성 사유 요약(예: `"초기 생성"`, `"2컷 부분 재생성"`, `"자막 수정 재합성"`) */
  note?: string;
  planSnapshot?: VideoVersionPlanSnapshot | null;
  /** V13 TVCF 모션 스펙 스냅샷 */
  motionSpec?: TvcfMotionSpec | null;
  /** V14 Post-Kling 자동 음성·발음·시각컷 품질 진단 결과 */
  speechQa?: SpeechQaReport | null;
}

/** S06 검수실에서 남긴 승인·반려·부분 재생성 이력 1건 */
export interface ReviewEntry {
  id: string;
  version: number;
  reviewerName: string;
  decision: "APPROVED" | "REJECTED" | "PARTIAL_REGEN";
  reasonCode?: RejectReasonCode;
  comment: string;
  createdAt: string;
}

/** 파이프라인 5단계 중 개별 단계의 실행 상태 · 재시도 횟수 · 소요 비용 · 로그 */
export interface StepState {
  step: PipelineStep;
  status: StepStatus;
  attempts: number;
  costUsd: number;
  durationSec?: number;
  log: string;
  previewText?: string;
  audioPreviewUrl?: string | null;
  error?: string;
}

/** 포털의 최상위 핵심 집계(Aggregate) 모델 — 영상 제작 요청 1건의 전체 상태와 산출물 */
export interface ContentRequestItem {
  id: number;
  title: string;
  dept: string;
  requesterName: string;
  requesterId: number;
  purpose: string;
  durationSec: VideoDurationSec;
  resolution?: VideoResolution;
  aspectRatio?: AspectRatioCode;
  bgmPreset?: BgmPresetCode;
  scriptMode: ScriptMode;
  scriptText: string;
  ttsVoice: string;
  subtitleStyle: SubtitleStyleCode;
  /** V13 TVCF 모션그래픽 템플릿 */
  tvcfTemplate?: TvcfTemplateCode;
  /** V13 TVCF 모션 스펙(비트별 카피·강조색·SFX 여부) */
  motionSpec?: TvcfMotionSpec;
  /** V18 요청별 선택 영상 AI 모델 코드 (`kling-4.0` | `kling-4.0-flash` | `kling-4.5-preview` | `kling-4.5-preview-draft`) */
  videoModel?: VideoModelCode;
  showAiWatermark: boolean;
  desiredPublishDate: string;
  status: RequestStatus;
  currentVersion: number;
  totalCostUsd: number;
  thumbColor: string;
  thumbImageUrl?: string | null;
  createdAt: string;
  updatedAt: string;
  documents: RequestDocument[];
  photos: RequestPhoto[];
  proposals: ProposalVariant[];
  selectedProposalId: string | null;
  clarifyAnswers?: Record<string, string[]>;
  selectedFacts?: string[];
  steps: StepState[];
  versions: VideoVersion[];
  reviews: ReviewEntry[];
  includeEndingCard?: boolean;
}

// ==========================================================================
// 6. 입시 일정 · 자동 규칙 · 배포 · 알림 · RBAC 정책 · 감사 로그 모델
// ==========================================================================

/** S08에서 관리하는 대학 입시 기준 일정 (예: 수시 1차 원서접수 시작일) */
export interface AdmissionSchedule {
  id: number;
  name: string;
  /** `YYYY-MM-DD` 기준 날짜 */
  baseDate: string;
}

/** 입시 기준일로부터 `offsetDays`(예: `-14` = D-14) 시점에 영상을 자동 초안/생성하는 규칙 */
export interface AutoTrigger {
  id: number;
  name: string;
  scheduleId: number;
  /** 기준일 대비 오프셋 일수 (음수: D-N일 전, 0: 당일, 양수: D+N일 후) */
  offsetDays: number;
  durationSec: VideoDurationSec;
  ttsVoice: string;
  active: boolean;
  lastTriggeredAt: string | null;
}

/** S07 배포 이력 레코드 */
export interface PublicationRecord {
  id: number;
  requestId: number;
  requestTitle: string;
  dept: string;
  channel: "HOMEPAGE" | "YOUTUBE" | "INSTAGRAM";
  mode: "IMMEDIATE" | "SCHEDULED";
  scheduledAt: string | null;
  publishedAt: string | null;
  status: "SCHEDULED" | "PUBLISHED" | "FAILED" | "CANCELED";
  externalUrl: string | null;
}

/** 상단 헤더 알림 벨에 표시되는 사용자 알림 항목 */
export interface NotificationItem {
  id: number;
  message: string;
  /** 알림 클릭 시 이동할 포털 내부 경로 (`sanitizeInternalPath` 검증 대상) */
  targetUrl: string;
  createdAt: string;
  read: boolean;
  audienceRoles?: UserRole[];
  targetUserId?: number;
}

/** S08 역할별 기능 권한 매트릭스의 개별 기능 식별 키 */
export type RoleFeatureKey =
  | "createRequest"
  | "downloadMp4"
  | "manageTriggers"
  | "retryFailed"
  | "reviewVideo"
  | "publishVideo"
  | "manageSettings";

/** 단일 역할의 기능별 허용 여부 맵 */
export type RoleFeatureFlags = Record<RoleFeatureKey, boolean>;

/** 3개 역할(`REQUESTER`, `REVIEWER`, `ADMIN`) 전체의 기능 권한 매트릭스 */
export type RolePermissionsMatrix = Record<UserRole, RoleFeatureFlags>;

/** S08 시스템 운영 정책 모델 (단건/월간 비용 상한 · AI 생성 표시 워터마크 정책 · RBAC 매트릭스) */
export interface SystemPolicy {
  /** 영상 1건당 허용 최대 API 비용 한도 (USD) */
  costLimitUsd: number;
  /** 월간 전체 AI 제작 예산 한도 (USD) */
  monthlyBudgetUsd: number;
  /** 새 요청 생성 시 AI 워터마크 기본 체크 여부 */
  aiWatermarkEnabled: boolean;
  /** true이면 요청자가 워터마크 옵션을 끌 수 없도록 강제 (AI 기본법 투명성 준수 모드) */
  enforceAiWatermark: boolean;
  /** 영상 모서리에 표시될 AI 생성 고지 문구 */
  aiWatermarkText: string;
  rolePermissions?: RolePermissionsMatrix;
}

/** S08 보안 감사 로그 단건 항목 */
export interface AuditLogItem {
  id: number;
  actor: string;
  action: string;
  target: string;
  createdAt: string;
}

// ==========================================================================
// 7. 시나리오 프리셋 모델 및 기본 프리셋 폴백 데이터 (S03 원클릭 기획 템플릿)
// ==========================================================================

/** 시나리오 프리셋 분류 코드 */
export type ScenarioPresetCategory = "STORY" | "DEPT" | "ADMISSION" | "CUSTOM";

/** S03/S08 시나리오 프리셋 탭/배지 분류 라벨 목록 */
export const SCENARIO_PRESET_CATEGORIES: { code: ScenarioPresetCategory; label: string }[] = [
  { code: "STORY", label: "스토리·대화형" },
  { code: "ADMISSION", label: "입시·장학 안내" },
  { code: "DEPT", label: "학과 홍보" },
  { code: "CUSTOM", label: "사용자 지정" },
];

/** DB V11 `scenario_presets.preset_photos_json` 개별 맞춤 참조 사진 모델 */
export interface ScenarioPresetPhoto {
  name: string;
  imageUrl: string;
  sceneTag: PhotoSceneTag;
  description: string;
  color?: string;
}

/** DB V9/V11/V16 `scenario_presets` 테이블과 매핑되는 원클릭 시나리오 프리셋 풀번들 엔티티 (v5.0) */
export interface ScenarioPreset {
  id: number;
  code: string;
  label: string;
  category: ScenarioPresetCategory;
  dept: string;
  title: string;
  purpose: string;
  durationSec: VideoDurationSec;
  scriptText: string;
  voicePreset?: string | null;
  charPreset?: string | null;
  autoOfficialPhotos: boolean;
  /** 프리셋별로 지정된 맞춤 참조 사진 목록(최대 6장, V11) */
  photos?: ScenarioPresetPhoto[];
  sortOrder: number;
  active: boolean;
  updatedAt?: string;
  /** V16 스튜디오 풀번들 설정 */
  tvcfTemplate?: TvcfTemplateCode;
  subtitleStyle?: SubtitleStyleCode;
  aspectRatio?: AspectRatioCode;
  bgmPreset?: BgmPresetCode;
  colorLook?: CinemaColorLookCode;
}

const PRESET_PHOTO_SUMMER: ScenarioPresetPhoto = {
  name: CAMPUS_PHOTO_LIBRARY[0].name,
  imageUrl: CAMPUS_PHOTO_LIBRARY[0].imageUrl,
  sceneTag: CAMPUS_PHOTO_LIBRARY[0].sceneTag,
  description: CAMPUS_PHOTO_LIBRARY[0].description,
  color: CAMPUS_PHOTO_LIBRARY[0].color,
};
const PRESET_PHOTO_SPRING: ScenarioPresetPhoto = {
  name: CAMPUS_PHOTO_LIBRARY[1].name,
  imageUrl: CAMPUS_PHOTO_LIBRARY[1].imageUrl,
  sceneTag: CAMPUS_PHOTO_LIBRARY[1].sceneTag,
  description: CAMPUS_PHOTO_LIBRARY[1].description,
  color: CAMPUS_PHOTO_LIBRARY[1].color,
};
const PRESET_PHOTO_GAME_LAB: ScenarioPresetPhoto = {
  name: CAMPUS_PHOTO_LIBRARY[2].name,
  imageUrl: CAMPUS_PHOTO_LIBRARY[2].imageUrl,
  sceneTag: CAMPUS_PHOTO_LIBRARY[2].sceneTag,
  description: CAMPUS_PHOTO_LIBRARY[2].description,
  color: CAMPUS_PHOTO_LIBRARY[2].color,
};
const PRESET_PHOTO_IOT_LAB: ScenarioPresetPhoto = {
  name: CAMPUS_PHOTO_LIBRARY[3].name,
  imageUrl: CAMPUS_PHOTO_LIBRARY[3].imageUrl,
  sceneTag: CAMPUS_PHOTO_LIBRARY[3].sceneTag,
  description: CAMPUS_PHOTO_LIBRARY[3].description,
  color: CAMPUS_PHOTO_LIBRARY[3].color,
};

/**
 * 백엔드 프리셋 API가 아직 초기화되지 않았거나 목업 모드일 때 사용하는 기본 시나리오 프리셋 7종.
 * - 입시·장학, 대표 학과 홍보, 기승전결/반전/2인 대화형 30초 스토리 템플릿을 포함합니다.
 */
export const DEFAULT_SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: 1,
    code: "admission-early-scholarship",
    label: "수시 1차 전액장학금",
    category: "ADMISSION",
    dept: "충남도립대학교",
    title: "2027 수시 1차 전액장학금 안내",
    purpose: "수시 1차 원서접수 일정과 전액장학금·기숙사 혜택을 수험생에게 안내",
    durationSec: 20,
    scriptText:
      "전국 최초 전액장학금으로 꿈을 키우는 충남도립대학교! 2027 수시 1차 원서접수가 9월 8일부터 시작됩니다. 등록금 걱정 없이 내일을 준비하세요.",
    voicePreset: "1컷 전경 무음 + 본론 1인 독백 직접 말하기 (밝고 경쾌한 톤)",
    charPreset: "대학생(여) · 캐주얼 사복/과잠",
    autoOfficialPhotos: false,
    photos: [PRESET_PHOTO_SUMMER, PRESET_PHOTO_SPRING],
    sortOrder: 10,
    active: true,
  },
  {
    id: 2,
    code: "dept-computer-engineering",
    label: "컴퓨터공학과",
    category: "DEPT",
    dept: "컴퓨터공학과",
    title: "컴퓨터공학과 실무 프로젝트 · 면접 40%",
    purpose: "IT·AI 관심 수험생 대상 실무 실습실과 면접 40% 전형 홍보",
    durationSec: 15,
    scriptText:
      "실무 중심 코딩과 AI 프로젝트! 최신 실습실과 면접 40% 전형으로 성장하는 충남도립대학교 컴퓨터공학과에 도전하세요.",
    voicePreset: "1컷 전경 무음 + 본론 1인 독백 직접 말하기 (밝고 경쾌한 톤)",
    charPreset: "대학생(여) · 캐주얼 사복/과잠",
    autoOfficialPhotos: false,
    photos: [PRESET_PHOTO_SUMMER, PRESET_PHOTO_GAME_LAB, PRESET_PHOTO_IOT_LAB],
    sortOrder: 20,
    active: true,
  },
  {
    id: 3,
    code: "dept-public-police-admin",
    label: "자치·경찰행정",
    category: "DEPT",
    dept: "자치행정학과",
    title: "공직 진출 명문, 자치·경찰행정학과",
    purpose: "공무원·공기업 진로 희망 수험생 대상 공립대 공직 지원 프로그램 안내",
    durationSec: 20,
    scriptText:
      "충청남도가 직접 설립한 공립대학의 힘! 체계적인 공무원 시험 합격 지원과 전액장학금, 최신 기숙사 혜택으로 공직의 꿈을 이루는 자치·경찰행정학과입니다.",
    voicePreset: "1컷 전경 무음 + 본론 1인 독백 직접 말하기 (밝고 경쾌한 톤)",
    charPreset: "대학생(남) · 단정한 사복/과잠",
    autoOfficialPhotos: false,
    photos: [PRESET_PHOTO_SUMMER, PRESET_PHOTO_SPRING],
    sortOrder: 30,
    active: true,
  },
  {
    id: 4,
    code: "dept-culinary-therapy-interview80",
    label: "호텔조리·작업치료",
    category: "DEPT",
    dept: "호텔조리제빵학과",
    title: "면접 80%로 나를 보여주다",
    purpose: "면접 비중 80% 학과 특성 및 최신 실습 환경 소개",
    durationSec: 30,
    scriptText:
      "내신보다 열정과 가능성으로 평가받는 기회! 충남도립대학교 호텔조리제빵학과와 작업치료학과는 면접 80%로 여러분의 잠재력을 봅니다. 최신 현장 실습실과 전액장학금 혜택 속에 칠갑산 캠퍼스에서 현장 전문가의 꿈을 시작하세요.",
    voicePreset: "1컷 전경 무음 + 본론 1인 독백 직접 말하기 (밝고 경쾌한 톤)",
    charPreset: "대학생(여) · 캐주얼 사복/과잠",
    autoOfficialPhotos: false,
    photos: [PRESET_PHOTO_SPRING],
    sortOrder: 40,
    active: true,
  },
  {
    id: 5,
    code: "story-campus-drama-30s",
    label: "스토리 시나리오 (캠퍼스 드라마)",
    category: "STORY",
    dept: "컴퓨터공학과",
    title: "등록금 고민 끝, 내 꿈을 찾은 하루 — 캠퍼스 스토리 시나리오",
    purpose:
      "1. 진로와 등록금 때문에 망설이던 수험생의 고민\n2. 충남도립대학교 캠퍼스 투어에서 선배와 첫 만남\n3. 컴퓨터·게임 3D 실습실과 예지관 IoT 실습실 직접 체험\n4. 전국 최초 전액장학금·신축 기숙사로 걱정 해소\n5. 확신에 찬 미소로 2027 수시 지원 결심 (기승전결 단편 드라마 스토리)",
    durationSec: 30,
    scriptText:
      "등록금도, 진로도 막막했던 그날. 충남도립대학교 캠퍼스에서 선배를 만났어요. 최신 3D 게임·IoT 실습실에서 직접 코드를 돌려보며 내 길이 보였죠. 전국 최초 전액장학금까지 든든하니까, 이제 고민 끝! 2027 수시, 충남도립대학교 컴퓨터공학과에서 시작해요.",
    voicePreset: "1컷 전경 무음 + 본론 1인 독백 직접 말하기 (밝고 경쾌한 톤)",
    charPreset: "대학생(여) · 캐주얼 사복/과잠",
    autoOfficialPhotos: false,
    photos: [PRESET_PHOTO_SUMMER, PRESET_PHOTO_GAME_LAB, PRESET_PHOTO_IOT_LAB],
    sortOrder: 50,
    active: true,
  },
  {
    id: 6,
    code: "story-twist-monologue-30s",
    label: "반전 스토리 (1인 독백 · 30초)",
    category: "STORY",
    dept: "컴퓨터공학과",
    title: "여기선 등록금이 0원이라고? — 30초 반전 스토리 (1인 독백)",
    purpose:
      "1. 초반 10초 호기심·긴장감 도입: 대학 등록금·취업 걱정으로 고민하는 수험생\n2. 반전 전환(10~20초): 충남도립대학교 3D 게임·예지관 IoT 실습실 줌인 체험으로 시선 집중\n3. 반전 핵심(20~25초): 전국 최초 전액장학금·신축 기숙사로 등록금 0원 반전 공개\n4. 임팩트 마무리(25~30초): 봄 캠퍼스 전경과 함께 2027 수시 지원 핵심 카피",
    durationSec: 30,
    scriptText:
      "대학 가고 싶은데 등록금이 막막했죠. 그런데 반전이 있었어요! 충남도립대학교 3D 게임·IoT 실습실은 무료고, 전국 최초 전액장학금에 신축 기숙사까지! 2027 수시, 충남도립대학교에서 시작하세요.",
    voicePreset: "1컷 전경 무음 + 본론 1인 독백 직접 말하기 (밝고 경쾌한 톤)",
    charPreset: "대학생(여) · 캐주얼 사복/과잠",
    autoOfficialPhotos: false,
    photos: [PRESET_PHOTO_SUMMER, PRESET_PHOTO_GAME_LAB, PRESET_PHOTO_IOT_LAB],
    sortOrder: 60,
    active: true,
  },
  {
    id: 7,
    code: "story-campus-tour-dialogue-30s",
    label: "캠퍼스 체험 (2인 대화 · 30초)",
    category: "STORY",
    dept: "컴퓨터공학과",
    title: "선배, 여기 진짜 전액장학금이에요? — 30초 캠퍼스 체험 (2인 대화)",
    purpose:
      "1. 캠퍼스 여름 전경 오프닝\n2. 수험생(화자A) 질문: 진로와 등록금 고민을 선배에게 질문\n3. 선배(화자B) 답변: 3D 게임·예지관 IoT 실습실을 함께 둘러보며 실무 교육 안내\n4. 수험생(화자A) 감탄 & 선배(화자B) 전액장학금·취업 지원 확신 전달\n5. 봄 캠퍼스에서 2027 수시 지원 결심 마무리 (2인 대화형)",
    durationSec: 30,
    scriptText:
      "충남도립대학교 캠퍼스 투어 시작! 선배, 코딩이 처음인데 괜찮을까요? 최신 3D·IoT 실습실에서 같이 배워요! 등록금 부담은 어때요? 전국 최초 전액장학금에 취업까지 든든해요! 2027 수시, 꼭 지원할게요!",
    voicePreset: "2인 대화 · 수험생 질문 ↔ 선배 친근한 안내 톤",
    charPreset: "수험생+선배 2인 대화 · 캐주얼 사복/과잠",
    autoOfficialPhotos: false,
    photos: [PRESET_PHOTO_SUMMER, PRESET_PHOTO_GAME_LAB, PRESET_PHOTO_IOT_LAB],
    sortOrder: 70,
    active: true,
  },
];
