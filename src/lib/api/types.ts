import type {
  AspectRatioCode,
  BgmPresetCode,
  ContentRequestItem,
  ProposalScene,
  ProposalVariant,
  RejectReasonCode,
  RequestDocument,
  RequestPhoto,
  RequestStatus,
  ScriptMode,
  StepState,
  SubtitleStyleCode,
  UserRole,
  UserSummary,
  VideoDurationSec,
  VideoResolution,
} from "@/types/domain";

/**
 * Spring Data Page<T>, 커스텀 { items: T[] }, 순수 배열 T[] 응답을 모두 호환하는 목록 타입
 */
export interface SpringPageResponse<T> {
  content: T[];
  totalElements?: number;
  totalPages?: number;
  number?: number;
  size?: number;
}

export interface ItemsResponse<T> {
  items: T[];
  total?: number;
}

export type ListApiResponse<T> = T[] | SpringPageResponse<T> | ItemsResponse<T>;

export function unwrapListResponse<T>(res: ListApiResponse<T> | null | undefined): T[] {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  if ("content" in res && Array.isArray(res.content)) return res.content;
  if ("items" in res && Array.isArray(res.items)) return res.items;
  return [];
}

// ---------- Auth ----------
export interface LoginPayload {
  email: string;
  password: string;
  remember?: boolean;
}

export interface LoginResponse {
  user: UserSummary;
  accessToken?: string;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

// ---------- Dashboard ----------
export interface DashboardSummaryResponse {
  generating: number;
  reviewPending: number;
  publishPending: number;
  published: number;
  failed: number;
  monthlySpentUsd: number;
  monthlyBudgetUsd: number;
  recentRequests?: ContentRequestItem[];
}

// ---------- Requests & 3-Step Smart Studio ----------
export interface RequestListQuery {
  q?: string;
  dept?: string;
  status?: RequestStatus | "ALL";
  sort?: "latest" | "date" | "cost";
  page?: number;
  size?: number;
}

export interface RequestUpsertPayload {
  title: string;
  dept: string;
  purpose: string;
  durationSec: VideoDurationSec;
  resolution: VideoResolution;
  aspectRatio: AspectRatioCode;
  bgmPreset: BgmPresetCode;
  scriptMode: ScriptMode;
  scriptText: string;
  ttsVoice: string;
  subtitleStyle: SubtitleStyleCode;
  showAiWatermark: boolean;
  desiredPublishDate: string;
  documents: RequestDocument[];
  photos: RequestPhoto[];
  proposals: ProposalVariant[];
  selectedProposalId: string | null;
  clarifyAnswers?: Record<string, string[]>;
  selectedFacts?: string[];
  status: RequestStatus;
  includeEndingCard?: boolean;
}

export interface PresignPhotoPayload {
  fileName: string;
  contentType: string;
  sizeBytes: number;
  portraitConsentConfirmed?: boolean;
}

export interface PresignPhotoResponse {
  uploadUrl: string;
  publicUrl: string;
  fileKey?: string;
  headers?: Record<string, string>;
}

export type PromptSlotCategory = "PLAN" | "CAST_AUDIO" | "VISUAL" | "SPEC_SAFETY";

export interface PromptSlotStatus {
  key: string;
  category: PromptSlotCategory;
  label: string;
  required: boolean;
  filled: boolean;
  value: string;
  hint: string;
}

export interface PromptInterviewTurn {
  role: "assistant" | "user";
  content: string;
}

export interface ClarifyQuestionDto {
  id: string;
  question: string;
  mode: "single" | "multi";
  maxSelect: number;
  hint: string;
  chips: string[];
}

export interface ClarifyRequestPayload {
  title: string;
  dept: string;
  purpose: string;
  durationSec: VideoDurationSec;
  documentIds: string[];
  draftPrompt?: string;
  aspectRatio?: AspectRatioCode;
  resolution?: VideoResolution;
  bgmPreset?: BgmPresetCode;
  subtitleStyle?: SubtitleStyleCode;
  photoCount?: number;
  autoFillRemaining?: boolean;
  currentSlots?: Record<string, string>;
  conversation?: PromptInterviewTurn[];
  photos?: RequestPhoto[];
}

export interface ClarifyResponse {
  extractedSummary?: string;
  extractedFacts?: string[];
  questions: ClarifyQuestionDto[];
  turn?: number;
  maxTurns?: number;
  completionScore?: number;
  readyForGeneration?: boolean;
  assistantMessage?: string;
  slots?: PromptSlotStatus[];
  refinedPromptPreview?: string;
}

export interface GenerateProposalsPayload {
  title: string;
  dept: string;
  purpose: string;
  durationSec: VideoDurationSec;
  resolution?: VideoResolution;
  aspectRatio?: AspectRatioCode;
  bgmPreset?: BgmPresetCode;
  scriptMode: ScriptMode;
  scriptText: string;
  selectedFacts: string[];
  clarifyAnswers: Record<string, string[]>;
  photos?: RequestPhoto[];
}

export interface GenerateProposalsResponse {
  status: RequestStatus;
  proposals: ProposalVariant[];
  generationCostUsd?: number;
}

export interface UpdateProposalPayload {
  scenes: Pick<ProposalScene, "sceneNo" | "narrationKo" | "visualPromptEn" | "photoId">[];
}

export interface SelectProposalPayload {
  resolution?: VideoResolution;
  aspectRatio?: AspectRatioCode;
  bgmPreset?: BgmPresetCode;
}

export interface RequestProgressResponse {
  id: number;
  status: RequestStatus;
  totalCostUsd: number;
  currentVersion?: number;
  updatedAt?: string;
  steps: StepState[];
}

export interface SubmitReviewPayload {
  decision: "APPROVED" | "REJECTED";
  reasonCode?: RejectReasonCode;
  comment?: string;
}

/**
 * 부분 재생성 요청:
 * - target === "CLIPS" 이고 sceneNos(예: [2, 5])가 주어지면 해당 컷들만 Kling(울트라+)으로 단독 재생성 후 FFmpeg 재합성
 * - sceneNos가 비어 있으면 전체 컷 재생성
 */
export interface PartialRegenPayload {
  target: "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE";
  sceneNos?: number[];
  resolution?: VideoResolution;
  comment?: string;
  cutPrompts?: Record<number, string>;
  revisionPrompt?: string;
  keepProtagonist?: boolean;
}

export interface DownloadUrlResponse {
  downloadUrl: string;
  filename?: string;
}

// ---------- Publications ----------
export interface PublicationListQuery {
  q?: string;
  page?: number;
  size?: number;
}

export interface CreatePublicationPayload {
  requestId: number;
  mode: "IMMEDIATE" | "SCHEDULED";
  scheduledAt: string | null;
}

export interface PublicPublicationDetail {
  publicationId: number;
  requestId: number;
  title: string;
  dept: string;
  aspectRatio: AspectRatioCode;
  resolution: VideoResolution;
  durationSec: number;
  version: number;
  publishedAt: string | null;
  externalUrl: string | null;
  videoUrl: string | null;
  thumbnailUrl: string | null;
  subtitleStyle: SubtitleStyleCode;
  cues: {
    id?: number;
    index?: number;
    startSec: number;
    endSec: number;
    sceneLabel: string;
    text: string;
    speaker?: string | null;
  }[];
  showAiWatermark: boolean;
  aiWatermarkText: string;
}

// ---------- Admin ----------
/** GET /admin/system-status/kling-quota — Kling 리소스 패키지 남은 유닛 (최대 12시간 늦게 반영) */
export interface KlingQuotaPack {
  name: string;
  tier: string;
  applicableModels: string;
  totalQuantity: number;
  remainingQuantity: number;
  status: string;
  expiresAtKst: string;
}

export interface KlingQuota {
  state: "OK" | "NOT_CONFIGURED" | "ERROR";
  remainingUnits: number;
  totalUnits: number;
  packs: KlingQuotaPack[];
  checkedAtKst: string;
  message: string;
}

export interface SystemRuntimeStatus {
  appVersion: string;
  serverTimeKst: string;
  javaVersion: string;
  aiMode: string;
  lipsyncMode: string;
  providers: {
    llmProvider: string;
    llmModel: string;
    llmConfigured: boolean;
    llmMode?: string;
    klingConfigured: boolean;
    klingAuthMode: "jwt" | "bearer" | "none" | string;
    klingModel: string;
    nativeAudioMode: string;
    klingContinuousMode?: boolean;
    klingMaxSingleClipSec?: number;
  };
  ffmpeg: {
    available: boolean;
    binary: string;
    version: string | null;
    fontPath: string;
    fontExists: boolean;
    subtitleAlignMode?: string;
    whisperModelReady?: boolean;
  };
  storage: {
    backend: string;
    location: string;
    totalBytes: number;
    usableBytes: number;
    uploadsBytes: number;
    bgmReadyCount: number;
  };
  scheduler: {
    enabled: boolean;
    queuedJobs: number;
    runningJobs: number;
    failedJobs: number;
    doneJobs: number;
  };
}
export interface CreateUserPayload {
  name: string;
  dept: string;
  email: string;
  role: UserRole;
}

export interface UpdateUserPayload {
  name: string;
  dept: string;
  role: UserRole;
}

export interface TempPasswordResponse {
  tempPassword: string;
  name: string;
  email: string;
}

/**
 * POST /admin/users 응답: 사용자 요약 + 1회용 임시 비밀번호.
 * 임시 비밀번호는 이 응답에서만 한 번 받을 수 있습니다(구버전 서버는 보내지 않을 수 있어 선택값).
 */
export type CreatedUserResponse = import("@/types/domain").UserSummary & {
  tempPassword?: string;
};

export interface AuditListQuery {
  q?: string;
  page?: number;
  size?: number;
}
