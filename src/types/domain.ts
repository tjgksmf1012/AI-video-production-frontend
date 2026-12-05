export type UserRole = "REQUESTER" | "REVIEWER" | "ADMIN";
export type UserStatus = "ACTIVE" | "INACTIVE" | "LOCKED";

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

export type PipelineStep = "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE" | "COMPOSE";
export type StepStatus = "PENDING" | "RUNNING" | "DONE" | "FAILED";
export type ScriptMode = "AI" | "MANUAL";
export type VideoDurationSec = 15 | 20 | 30;
export type VideoResolution = "720p" | "1080p";
export type AspectRatioCode = "16:9" | "9:16";
export type BgmPresetCode = "campus_bright" | "acoustic_calm" | "trendy_beat" | "none";
export type SubtitleStyleCode = "clean_white" | "highlight_yellow" | "navy_bar";

export type RejectReasonCode =
  | "SCRIPT_ERROR"
  | "VOICE_UNNATURAL"
  | "SUBTITLE_SYNC"
  | "VIDEO_QUALITY"
  | "OTHER";

/**
 * 영상 AI(12/4 확정: Kling 울트라+ 영상·립싱크 통합) 기준 예상 초당 API 단가 (USD)
 * - 720p 표준: $0.084 / 초 (Kling 3.0 Standard 오디오 Off 조사 기준, 30초 약 $2.52)
 * - 1080p 고화질: $0.118 / 초 (고화질 추정 단가, 실제 학교 지원 결제 확정 시 조정)
 * - 기획/장면 분할 LLM (Claude Pro / ChatGPT): 약 $0.01 / 요청
 */
export const VIDEO_AI_RATES_USD_PER_SEC = {
  preview360p: 0.023,
  "720p": 0.084,
  "1080p": 0.118,
} as const;

export const OMNI_RATES_USD_PER_SEC = VIDEO_AI_RATES_USD_PER_SEC;

export const VIDEO_CUT_SEC = 5;
export const OMNI_CUT_SEC = VIDEO_CUT_SEC;

/** 12/3 비교 테스트 반영: 대학생 교복 오출력 및 화면 속 한글 깨짐 방지 공통 영문 프롬프트 */
export const VIDEO_COMMON_PROMPT_SUFFIX =
  "Korean university campus, college students in casual clothes, no school uniforms, warm golden-hour sunlight, natural cinematic color grading, realistic live-action, shallow depth of field, soft ambient sound only, no music, no text on screen, no logos, no captions, no watermark.";
export const OMNI_COMMON_PROMPT_SUFFIX = VIDEO_COMMON_PROMPT_SUFFIX;

/** 영상 총 길이(15/20/30초)를 5초 단위 장면 컷 수(3/4/6컷)로 변환 */
export function getCutCountForDuration(durationSec: VideoDurationSec): 3 | 4 | 6 {
  if (durationSec === 15) return 3;
  if (durationSec === 20) return 4;
  return 6;
}

/** 확정 영상 AI(Kling 기준) 최종 클립 생성 예상 비용(USD) 계산 */
export function calcVideoClipsCostUsd(
  durationSec: number,
  resolution: VideoResolution = "720p",
): number {
  return +(durationSec * VIDEO_AI_RATES_USD_PER_SEC[resolution]).toFixed(2);
}

export const calcOmniClipsCostUsd = calcVideoClipsCostUsd;

/** 저해상도 시안 프리뷰 추정 비용(USD) 계산 */
export function calcOmniPreview360pCostUsd(durationSec: number): number {
  return +(durationSec * VIDEO_AI_RATES_USD_PER_SEC.preview360p).toFixed(2);
}

export const VIDEO_RESOLUTIONS: {
  code: VideoResolution;
  label: string;
  ratePerSecUsd: number;
  desc: string;
}[] = [
  { code: "720p", label: "720p 표준 (추천)", ratePerSecUsd: 0.084, desc: "약 $0.084/초 · Kling 표준" },
  { code: "1080p", label: "1080p 고화질", ratePerSecUsd: 0.118, desc: "약 $0.118/초 · 고화질 추정" },
];

export const ASPECT_RATIOS: { code: AspectRatioCode; label: string; short: string }[] = [
  { code: "16:9", label: "16:9 가로형 (홈페이지·유튜브)", short: "16:9 가로" },
  { code: "9:16", label: "9:16 세로형 (쇼츠·릴스)", short: "9:16 세로" },
];

export const BGM_PRESETS: { code: BgmPresetCode; label: string }[] = [
  { code: "campus_bright", label: "밝은 캠퍼스 팝 (통 BGM)" },
  { code: "acoustic_calm", label: "차분한 어쿠스틱 (신뢰 톤)" },
  { code: "trendy_beat", label: "경쾌한 숏폼 비트" },
  { code: "none", label: "배경음악 없음 (내레이션만)" },
];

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
  PUBLISH_PENDING: { label: "배포 대기", dotColor: "#0D9488" },
  PUBLISH_SCHEDULED: { label: "배포 예약", dotColor: "#0F3D75" },
  PUBLISHED: { label: "배포 완료", dotColor: "#157347" },
  CANCELED: { label: "취소", dotColor: "#9CA3AF" },
};

export const ROLE_LABEL: Record<UserRole, string> = {
  REQUESTER: "요청자",
  REVIEWER: "검수자",
  ADMIN: "관리자",
};

export const PIPELINE_STEPS: { key: PipelineStep; label: string; short: string }[] = [
  { key: "SCRIPT", label: "1. 장면 분할 · 영문 프롬프트", short: "대본·프롬프트" },
  { key: "TTS", label: "2. 한국어 음성 · 립싱크 준비", short: "음성" },
  { key: "CLIPS", label: "3. Kling 영상 · 립싱크 생성", short: "영상·립싱크" },
  { key: "SUBTITLE", label: "4. 한글 자막 타임코드 정렬", short: "자막" },
  { key: "COMPOSE", label: "5. FFmpeg 조립 · 통 BGM 합성", short: "최종 합성" },
];

export const SCRIPT_CHAR_LIMITS: Record<
  VideoDurationSec,
  { recommendedMin: number; recommendedMax: number; hardMax: number }
> = {
  15: { recommendedMin: 65, recommendedMax: 85, hardMax: 100 },
  20: { recommendedMin: 90, recommendedMax: 115, hardMax: 130 },
  30: { recommendedMin: 135, recommendedMax: 175, hardMax: 200 },
};

export const TTS_VOICES = [
  { code: "ko_female_bright", name: "서연 · 밝은 톤", freq: 523.25 },
  { code: "ko_male_trust", name: "민준 · 차분한 톤", freq: 329.63 },
  { code: "ko_female_anchor", name: "지우 · 아나운서 톤", freq: 440.0 },
] as const;

export const SUBTITLE_STYLES: { code: SubtitleStyleCode; label: string }[] = [
  { code: "clean_white", label: "화이트" },
  { code: "highlight_yellow", label: "옐로" },
  { code: "navy_bar", label: "충남 블루" },
];

export const REJECT_REASONS: { code: RejectReasonCode; label: string }[] = [
  { code: "SCRIPT_ERROR", label: "대본·정보 오류" },
  { code: "VOICE_UNNATURAL", label: "음성·발음 어색" },
  { code: "SUBTITLE_SYNC", label: "자막 오타·싱크" },
  { code: "VIDEO_QUALITY", label: "특정 컷 영상 품질 미흡" },
  { code: "OTHER", label: "기타" },
];

export const CNSU_DEPARTMENTS = [
  "입학홍보처",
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
] as const;

export const CAMPUS_PHOTO_LIBRARY = [
  {
    id: "lib-campus-autumn",
    name: "칠갑산_캠퍼스_전경.jpg",
    category: "캠퍼스",
    color: "#1B365D",
    imageUrl: "/samples/campus/campus-autumn.jpg",
  },
  {
    id: "lib-dormitory",
    name: "신축_학생생활관.jpg",
    category: "기숙사",
    color: "#2B3A4A",
    imageUrl: "/samples/campus/dormitory.jpg",
  },
  {
    id: "lib-ai-lab",
    name: "AI_소프트웨어_실습실.jpg",
    category: "실습실",
    color: "#1E4337",
    imageUrl: "/samples/campus/ai-lab.jpg",
  },
  {
    id: "lib-library",
    name: "중앙도서관_열람실.jpg",
    category: "캠퍼스",
    color: "#2D3E50",
    imageUrl: "/samples/campus/library.jpg",
  },
  {
    id: "lib-kitchen",
    name: "호텔조리_베이커리실습실.jpg",
    category: "실습실",
    color: "#4A3F35",
    imageUrl: "/samples/campus/culinary-lab.jpg",
  },
  {
    id: "lib-lecture",
    name: "자치행정_세미나강의실.jpg",
    category: "강의실",
    color: "#1E3A5F",
    imageUrl: "/samples/campus/lecture-hall.jpg",
  },
] as const;

export interface UserSummary {
  id: number;
  name: string;
  dept: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  failedLoginCount: number;
  lastLoginAt: string;
  mustChangePassword?: boolean;
}

export interface RequestPhoto {
  id: string;
  name: string;
  color: string;
  dataUrl?: string;
  imageUrl?: string;
  role: "I2V_REF" | "ENDING_CARD";
}

export interface RequestDocument {
  id: string;
  name: string;
  sizeLabel: string;
  facts: string[];
}

export interface ProposalScene {
  sceneNo: number;
  durationSec?: number;
  timeRangeLabel?: string;
  label: string;
  bg: string;
  imageUrl?: string;
  narrationKo: string;
  visualPromptEn?: string;
  photoId: string | null;
}

export interface ProposalVariant {
  id: string;
  code: "A" | "B" | "C";
  name: string;
  tone: string;
  scenes: ProposalScene[];
}

export interface SubtitleCue {
  index: number;
  startSec: number;
  endSec: number;
  sceneLabel: string;
  text: string;
}

export interface VideoVersion {
  version: number;
  createdAt: string;
  videoUrl: string | null;
  resolution?: VideoResolution;
  cues: SubtitleCue[];
  note?: string;
}

export interface ReviewEntry {
  id: string;
  version: number;
  reviewerName: string;
  decision: "APPROVED" | "REJECTED" | "PARTIAL_REGEN";
  reasonCode?: RejectReasonCode;
  comment: string;
  createdAt: string;
}

export interface StepState {
  step: PipelineStep;
  status: StepStatus;
  attempts: number;
  costUsd: number;
  durationSec?: number;
  log: string;
  previewText?: string;
  error?: string;
}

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
  steps: StepState[];
  versions: VideoVersion[];
  reviews: ReviewEntry[];
}

export interface AdmissionSchedule {
  id: number;
  name: string;
  baseDate: string;
}

export interface AutoTrigger {
  id: number;
  name: string;
  scheduleId: number;
  offsetDays: number;
  durationSec: VideoDurationSec;
  ttsVoice: string;
  active: boolean;
  lastTriggeredAt: string | null;
}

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

export interface NotificationItem {
  id: number;
  message: string;
  targetUrl: string;
  createdAt: string;
  read: boolean;
  audienceRoles?: UserRole[];
  targetUserId?: number;
}

export interface SystemPolicy {
  costLimitUsd: number;
  monthlyBudgetUsd: number;
  aiWatermarkEnabled: boolean;
  enforceAiWatermark: boolean;
  aiWatermarkText: string;
}

export interface AuditLogItem {
  id: number;
  actor: string;
  action: string;
  target: string;
  createdAt: string;
}
