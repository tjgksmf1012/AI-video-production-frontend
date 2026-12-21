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
export type VideoDurationSec = 10 | 15 | 20 | 25 | 30;
export const VIDEO_DURATIONS: readonly VideoDurationSec[] = [10, 15, 20, 25, 30] as const;
export type VideoResolution = "720p" | "1080p";
export type AspectRatioCode = "16:9" | "9:16";
export type BgmPresetCode = "campus_bright" | "acoustic_calm" | "trendy_beat" | "none";
export type SubtitleStyleCode = "clean_white" | "highlight_yellow" | "navy_bar" | "none";
export type PhotoSceneTag =
  | "CAMPUS_AERIAL"
  | "CLASSROOM_LAB"
  | "FACILITY"
  | "CHARACTER"
  | "EVENT";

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

export function getPhotoSceneTagLabel(tag?: PhotoSceneTag | string | null): string {
  if (!tag) return "캠퍼스 참조";
  const found = PHOTO_SCENE_TAGS.find((t) => t.code === tag);
  return found ? found.short : "캠퍼스 참조";
}

export type RejectReasonCode =
  | "SCRIPT_ERROR"
  | "VOICE_UNNATURAL"
  | "SUBTITLE_SYNC"
  | "VIDEO_QUALITY"
  | "OTHER";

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

export const VIDEO_CUT_SEC = 5;

/**
 * 12/3 비교 테스트 + 12/6 노션 가이드(#02-rev) 반영 공통 영문 프롬프트 생성기
 * - 화면비율(16:9 / 9:16) 동적 치환
 * - 대학생 사복·과잠(college varsity jackets) 허용 및 고교 교복(no high school uniforms) 차단
 * - 주인공 등장 씬에만 same character as the reference image 부착 (전경 드론 컷 얼굴 환각 방지)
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

/** 확정 영상 AI(Kling 기준) 최종 클립 생성 예상 비용(USD) 계산 — 백엔드 BigDecimal HALF_UP과 일치하는 정수 밀리달러 반올림 */
export function calcVideoClipsCostUsd(
  durationSec: number,
  resolution: VideoResolution = "720p",
): number {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  const rate = VIDEO_AI_RATES_USD_PER_SEC[resolution] ?? VIDEO_AI_RATES_USD_PER_SEC["720p"];
  const rateMilliUsd = Math.round(rate * 1000);
  const totalMilliUsd = Math.round(safeDuration * rateMilliUsd);
  const totalCents = Math.floor((totalMilliUsd + 5) / 10);
  return totalCents / 100;
}

export const VIDEO_RESOLUTIONS: {
  code: VideoResolution;
  label: string;
  ratePerSecUsd: number;
  desc: string;
}[] = [
  { code: "720p", label: "표준 (720p)", ratePerSecUsd: 0.157, desc: "720p · $0.157/초 (Flash $0.094)" },
  { code: "1080p", label: "고화질 (1080p)", ratePerSecUsd: 0.235, desc: "1080p · $0.235/초 (Kling 4.0)" },
];

export const ASPECT_RATIOS: { code: AspectRatioCode; label: string; short: string }[] = [
  { code: "16:9", label: "16:9 가로형 (홈페이지·유튜브)", short: "16:9 가로" },
  { code: "9:16", label: "9:16 세로형 (쇼츠·릴스)", short: "9:16 세로" },
];

export const BGM_PRESETS: { code: BgmPresetCode; label: string }[] = [
  { code: "campus_bright", label: "밝은 캠퍼스 배경음악" },
  { code: "acoustic_calm", label: "차분한 어쿠스틱" },
  { code: "trendy_beat", label: "경쾌한 숏폼 음악" },
  { code: "none", label: "배경음악 없음" },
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
  { key: "SCRIPT", label: "1. 장면별 대본 나누기", short: "기획" },
  { key: "TTS", label: "2. AI 한국어 음성 설정", short: "음성" },
  { key: "CLIPS", label: "3. AI 장면 영상 만들기", short: "영상" },
  { key: "SUBTITLE", label: "4. 한글 자막 시간 맞추기", short: "자막" },
  { key: "COMPOSE", label: "5. 배경음악·자막 하나로 합치기", short: "완성" },
];

/** 공백 제외 한국어 발화 속도 기준 (노션 가이드·프론트·백엔드 단일 규격: 초당 4.2자, 5초 1컷 권장 16~20자) */
export const SCRIPT_CHARS_PER_SEC = 4.2;
export const SCRIPT_CUT_RECOMMENDED_MIN = 16;
export const SCRIPT_CUT_RECOMMENDED_MAX = 20;
export const SCRIPT_CUT_WARN_MAX = 24;

/** 공백(스페이스·줄바꿈)을 제외한 실제 발화 글자수(그래핌 단위) 계산 */
export function countSpeechChars(text: string): number {
  return Array.from(String(text ?? "").replace(/\s+/g, "")).length;
}

/** 공백 제외 글자수 기반 예상 한국어 발화 시간(초) 계산 */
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

export const TTS_VOICES = [
  { code: "ko_female_bright", name: "서연 · 밝은 톤", freq: 523.25 },
  { code: "ko_male_trust", name: "민준 · 차분한 톤", freq: 329.63 },
  { code: "ko_female_anchor", name: "지우 · 아나운서 톤", freq: 440.0 },
] as const;

export const SUBTITLE_STYLES: { code: SubtitleStyleCode; label: string }[] = [
  { code: "clean_white", label: "화이트" },
  { code: "highlight_yellow", label: "옐로" },
  { code: "navy_bar", label: "충남 블루" },
  { code: "none", label: "자막 없음" },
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
] as const;

export interface CampusPhotoLibraryItem {
  id: string;
  name: string;
  category: string;
  color: string;
  imageUrl: string;
  sceneTag: PhotoSceneTag;
  description: string;
  official: boolean;
}

export const CAMPUS_PHOTO_LIBRARY: readonly CampusPhotoLibraryItem[] = [
  {
    id: "lib-cnsu-summer",
    name: "충남도립대 본관·학생회관 (여름 항공).jpg",
    category: "공식 캠퍼스",
    color: "#1B365D",
    imageUrl: "/samples/campus/cnsu-campus-summer.jpg",
    sceneTag: "CAMPUS_AERIAL",
    description:
      "담쟁이 덩굴이 덮인 붉은 벽돌 본관, 학생회관, 푸른 산자락의 충남도립대학교 간판이 선명한 여름 캠퍼스 항공 전경",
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
      "깔끔한 대형 모니터가 배치된 예지관 2211호 컴퓨터 실습실의 IoT·아두이노 기초 실습 특강 현장",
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
  sceneTag?: PhotoSceneTag;
  description?: string;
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
  speaker?: string | null;
}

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

export interface VideoVersion {
  version: number;
  createdAt: string;
  videoUrl: string | null;
  thumbnailUrl?: string | null;
  resolution?: VideoResolution;
  cues: SubtitleCue[];
  note?: string;
  planSnapshot?: VideoVersionPlanSnapshot | null;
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
  audioPreviewUrl?: string | null;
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
  clarifyAnswers?: Record<string, string[]>;
  selectedFacts?: string[];
  steps: StepState[];
  versions: VideoVersion[];
  reviews: ReviewEntry[];
  includeEndingCard?: boolean;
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

export type RoleFeatureKey =
  | "createRequest"
  | "downloadMp4"
  | "manageTriggers"
  | "retryFailed"
  | "reviewVideo"
  | "publishVideo"
  | "manageSettings";

export type RoleFeatureFlags = Record<RoleFeatureKey, boolean>;

export type RolePermissionsMatrix = Record<UserRole, RoleFeatureFlags>;

export interface SystemPolicy {
  costLimitUsd: number;
  monthlyBudgetUsd: number;
  aiWatermarkEnabled: boolean;
  enforceAiWatermark: boolean;
  aiWatermarkText: string;
  rolePermissions?: RolePermissionsMatrix;
}

export interface AuditLogItem {
  id: number;
  actor: string;
  action: string;
  target: string;
  createdAt: string;
}

export type ScenarioPresetCategory = "STORY" | "DEPT" | "ADMISSION" | "CUSTOM";

export const SCENARIO_PRESET_CATEGORIES: { code: ScenarioPresetCategory; label: string }[] = [
  { code: "STORY", label: "스토리·대화형" },
  { code: "ADMISSION", label: "입시·장학 안내" },
  { code: "DEPT", label: "학과 홍보" },
  { code: "CUSTOM", label: "사용자 지정" },
];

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
  sortOrder: number;
  active: boolean;
  updatedAt?: string;
}

export const DEFAULT_SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: 1,
    code: "admission-early-scholarship",
    label: "수시 1차 전액장학금",
    category: "ADMISSION",
    dept: "입학홍보처",
    title: "2027 수시 1차 전액장학금 안내",
    purpose: "수시 1차 원서접수 일정과 전액장학금·기숙사 혜택을 수험생에게 안내",
    durationSec: 20,
    scriptText:
      "전국 최초 전액장학금으로 꿈을 키우는 충남도립대학교! 2027 수시 1차 원서접수가 9월 8일부터 시작됩니다. 등록금 걱정 없이 내일을 준비하세요.",
    voicePreset: "1컷 전경 무음 + 본론 1인 독백 직접 말하기 (밝고 경쾌한 톤)",
    charPreset: "대학생(여) · 캐주얼 사복/과잠",
    autoOfficialPhotos: false,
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
    sortOrder: 70,
    active: true,
  },
];
