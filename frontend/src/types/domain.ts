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
export type SubtitleStyleCode = "clean_white" | "highlight_yellow" | "navy_bar";

export type RejectReasonCode =
  | "SCRIPT_ERROR"
  | "VOICE_UNNATURAL"
  | "SUBTITLE_SYNC"
  | "VIDEO_QUALITY"
  | "OTHER";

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
  { key: "SCRIPT", label: "1. 대본 작성", short: "대본" },
  { key: "TTS", label: "2. 음성 합성", short: "음성" },
  { key: "CLIPS", label: "3. 영상 클립", short: "클립" },
  { key: "SUBTITLE", label: "4. 자막 정렬", short: "자막" },
  { key: "COMPOSE", label: "5. 최종 합성", short: "합성" },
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
  { code: "VIDEO_QUALITY", label: "영상 품질 미흡" },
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
  label: string;
  bg: string;
  imageUrl?: string;
  narrationKo: string;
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
