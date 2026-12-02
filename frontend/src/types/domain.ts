export type UserRole = "REQUESTER" | "REVIEWER" | "ADMIN";
export type UserStatus = "ACTIVE" | "INACTIVE" | "LOCKED";

export type RequestStatus =
  | "DRAFT"
  | "QUEUED"
  | "GENERATING"
  | "REVIEW_PENDING"
  | "REJECTED"
  | "FAILED"
  | "PUBLISH_PENDING"
  | "PUBLISHED"
  | "CANCELED";

export type PipelineStep = "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE" | "COMPOSE";
export type ScriptMode = "AI" | "MANUAL";
export type VideoDurationSec = 15 | 20 | 30;

export type RejectReasonCode =
  | "SCRIPT_ERROR"
  | "VOICE_UNNATURAL"
  | "SUBTITLE_SYNC"
  | "VIDEO_QUALITY"
  | "OTHER";

export const REQUEST_STATUS_META: Record<
  RequestStatus,
  { label: string; badgeClass: string }
> = {
  DRAFT: { label: "임시저장", badgeClass: "bg-slate-100 text-slate-700" },
  QUEUED: { label: "대기", badgeClass: "bg-sky-100 text-sky-800" },
  GENERATING: { label: "생성중", badgeClass: "bg-indigo-100 text-indigo-800" },
  REVIEW_PENDING: { label: "검수대기", badgeClass: "bg-amber-100 text-amber-800" },
  REJECTED: { label: "반려", badgeClass: "bg-rose-100 text-rose-800" },
  FAILED: { label: "생성실패", badgeClass: "bg-red-100 text-red-800" },
  PUBLISH_PENDING: { label: "배포대기", badgeClass: "bg-teal-100 text-teal-800" },
  PUBLISHED: { label: "배포완료", badgeClass: "bg-emerald-100 text-emerald-800" },
  CANCELED: { label: "취소됨", badgeClass: "bg-zinc-100 text-zinc-600" },
};

export const PIPELINE_STEPS: { key: PipelineStep; label: string; description: string }[] = [
  { key: "SCRIPT", label: "1. 대본·씬 생성", description: "LLM 대본 및 영문 비주얼 프롬프트" },
  { key: "TTS", label: "2. 한국어 음성 합성", description: "씬별 TTS 합성 및 길이 측정" },
  { key: "CLIPS", label: "3. AI 영상 클립", description: "fal.ai Kling 3.0 Standard 생성" },
  { key: "SUBTITLE", label: "4. 자막 동기화", description: "음성 길이 기반 SRT/WebVTT 생성" },
  { key: "COMPOSE", label: "5. 최종 합성", description: "FFmpeg 16:9 MP4 · AI 표기 삽입" },
];

export const SCRIPT_CHAR_LIMITS: Record<
  VideoDurationSec,
  { recommendedMin: number; recommendedMax: number; hardMax: number }
> = {
  15: { recommendedMin: 65, recommendedMax: 85, hardMax: 100 },
  20: { recommendedMin: 90, recommendedMax: 115, hardMax: 130 },
  30: { recommendedMin: 135, recommendedMax: 175, hardMax: 200 },
};

export interface UserSummary {
  id: number;
  name: string;
  dept: string;
  email: string;
  role: UserRole;
  status: UserStatus;
}
