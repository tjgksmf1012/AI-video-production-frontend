/**
 * REST API 전송 계층 DTO(요청 페이로드 · 쿼리 · 응답) 타입 정의 모듈
 *
 * 역할:
 * - Spring Boot 백엔드 컨트롤러와 프론트엔드 API 호출 모듈(`auth.ts`, `requests.ts`,
 *   `publications.ts`, `admin.ts`) 사이의 HTTP JSON 계약을 타입 안전하게 명세합니다.
 * - `src/types/domain.ts`가 포털 내부 핵심 도메인 모델과 비즈니스 상수를 담당한다면,
 *   이 파일은 각 엔드포인트 입출력 전용 스키마와 페이징 목록 래퍼 정규화를 담당합니다.
 */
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
  SubtitleCue,
  SubtitleStyleCode,
  TvcfMotionSpec,
  TvcfTemplateCode,
  UserRole,
  UserSummary,
  VideoDurationSec,
  VideoResolution,
} from "@/types/domain";

// ==========================================================================
// 1. 목록 응답 공통 래퍼 및 배열 정규화 유틸
// ==========================================================================

/**
 * Spring Data `Page<T>` 기본 페이징 응답 포맷
 * (커스텀 `{ items: T[] }`, 순수 배열 `T[]`와 함께 `ListApiResponse<T>`로 호환 처리)
 */
export interface SpringPageResponse<T> {
  content: T[];
  totalElements?: number;
  totalPages?: number;
  number?: number;
  size?: number;
}

/** 커스텀 `{ items, total }` 목록 응답 포맷 */
export interface ItemsResponse<T> {
  items: T[];
  total?: number;
}

/** 백엔드 버전·컨트롤러마다 다를 수 있는 3가지 목록 응답 형태를 포괄하는 유니온 타입 */
export type ListApiResponse<T> = T[] | SpringPageResponse<T> | ItemsResponse<T>;

/** 어떤 형태의 목록 응답(`T[]`, `Page<T>`, `{ items }`, `null/undefined`)이든 안전하게 배열 `T[]`로 추출합니다. */
export function unwrapListResponse<T>(res: ListApiResponse<T> | null | undefined): T[] {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  if ("content" in res && Array.isArray(res.content)) return res.content;
  if ("items" in res && Array.isArray(res.items)) return res.items;
  return [];
}

// ==========================================================================
// 2. S01 인증 API DTO (`/api/v1/auth/*`)
// ==========================================================================

/** 로그인 요청 본문 (`POST /auth/login`) */
export interface LoginPayload {
  email: string;
  password: string;
  /** true이면 localStorage에 토큰을 유지, false이면 현재 탭 sessionStorage만 사용 */
  remember?: boolean;
}

/** 로그인 성공 응답 (`accessToken`은 HttpOnly 쿠키 전용 구성 시 생략 가능) */
export interface LoginResponse {
  user: UserSummary;
  accessToken?: string;
}

/** 비밀번호 변경 요청 본문 (`POST /auth/change-password`) */
export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

// ==========================================================================
// 3. S02 대시보드 요약 DTO (`/api/v1/dashboard/summary`)
// ==========================================================================

/** 대시보드 KPI 카드(상태별 건수 · 월간 비용/예산) 및 최근 요청 요약 응답 */
export interface DashboardSummaryResponse {
  /** 제작 진행 중(`QUEUED` + `GENERATING`) 건수 */
  generating: number;
  /** 검수 대기(`REVIEW_PENDING`) 건수 */
  reviewPending: number;
  /** 배포 대기(`PUBLISH_PENDING`) 건수 */
  publishPending: number;
  /** 배포 완료(`PUBLISHED`) 건수 */
  published: number;
  /** 생성 실패(`FAILED`) 건수 */
  failed: number;
  /** 이번 달 누적 AI 생성 비용 (USD) */
  monthlySpentUsd: number;
  /** 시스템 정책에 설정된 월간 예산 한도 (USD) */
  monthlyBudgetUsd: number;
  recentRequests?: ContentRequestItem[];
}

// ==========================================================================
// 4. S03~S06 영상 제작 요청 · 업로드 · AI 인터뷰 · 3안 시안 · 진행 · 검수 DTO
// ==========================================================================

/** S04 요청 목록 검색/필터/정렬 쿼리 파라미터 */
export interface RequestListQuery {
  q?: string;
  dept?: string;
  status?: RequestStatus | "ALL";
  sort?: "latest" | "date" | "cost";
  page?: number;
  size?: number;
}

/** 영상 제작 요청 생성(`POST /requests`) 및 수정(`PUT /requests/{id}`) 본문 */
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
  ttsVoice?: string;
  subtitleStyle: SubtitleStyleCode;
  tvcfTemplate?: TvcfTemplateCode;
  motionSpec?: TvcfMotionSpec;
  /** V18 요청별 선택 영상 AI 모델 코드 */
  videoModel?: string;
  showAiWatermark: boolean;
  /** 희망 배포일 (`YYYY-MM-DD`) */
  desiredPublishDate: string;
  documents: RequestDocument[];
  photos: RequestPhoto[];
  proposals: ProposalVariant[];
  selectedProposalId: string | null;
  clarifyAnswers?: Record<string, string[]>;
  selectedFacts?: string[];
  status: RequestStatus;
  /** 영상 마지막에 충남도립대 로고·연락처 엔딩카드(약 2.5초) 합성 여부 */
  includeEndingCard?: boolean;
}

/** 사진 Presigned PUT URL 발급 요청 (`POST /uploads/presign`) */
export interface PresignPhotoPayload {
  fileName: string;
  contentType: string;
  sizeBytes: number;
  /** 인물 사진 업로드 시 초상권·활용 동의 확인 체크 여부(감사 기록용) */
  portraitConsentConfirmed?: boolean;
}

/** 사진 Presigned PUT URL 발급 응답 */
export interface PresignPhotoResponse {
  /** 브라우저가 바이너리 `PUT`을 직접 보낼 서명 URL */
  uploadUrl: string;
  /** 업로드 완료 후 요청 데이터에 저장·미리보기할 접근 URL */
  publicUrl: string;
  /** 스토리지 내부 오브젝트 키 */
  fileKey?: string;
  /** PUT 요청 시 서명 일치를 위해 반드시 포함해야 하는 추가 헤더 */
  headers?: Record<string, string>;
}

/** S03 Step 2 AI 프롬프트 인터뷰의 슬롯 분류 영역(기획 · 화자/음성 · 비주얼 · 스펙/안전) */
export type PromptSlotCategory = "PLAN" | "CAST_AUDIO" | "VISUAL" | "SPEC_SAFETY";

/** AI 프롬프트 코치가 추적하는 개별 기획 슬롯의 채움 상태 */
export interface PromptSlotStatus {
  key: string;
  category: PromptSlotCategory;
  label: string;
  required: boolean;
  filled: boolean;
  value: string;
  hint: string;
}

/** AI 프롬프트 코치 멀티턴 대화 기록 1턴 */
export interface PromptInterviewTurn {
  role: "assistant" | "user";
  content: string;
}

/** AI 프롬프트 코치가 사용자에게 제시하는 객관식/다중선택 질문 카드 DTO */
export interface ClarifyQuestionDto {
  id: string;
  question: string;
  mode: "single" | "multi";
  maxSelect: number;
  hint: string;
  /** 클릭만으로 답변을 채울 수 있는 추천 선택지 칩 목록 */
  chips: string[];
}

/** S03 Step 2 AI 프롬프트 인터뷰 질의 요청 본문 (`POST /requests/{id}/clarify`) */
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
  /** true이면 사용자가 답변하지 않은 나머지 슬롯을 AI가 추천값으로 자동 채움 */
  autoFillRemaining?: boolean;
  currentSlots?: Record<string, string>;
  conversation?: PromptInterviewTurn[];
  photos?: RequestPhoto[];
}

/** AI 프롬프트 인터뷰 응답 (추출된 핵심 팩트 · 후속 질문 · 슬롯 완성도 점수 · 정제 프롬프트 미리보기) */
export interface ClarifyResponse {
  extractedSummary?: string;
  extractedFacts?: string[];
  questions: ClarifyQuestionDto[];
  turn?: number;
  maxTurns?: number;
  /** 전체 기획 슬롯 완성도 백분율 (0~100) */
  completionScore?: number;
  /** 시안 3안 생성을 시작할 만큼 필수 정보가 충족되었는지 여부 */
  readyForGeneration?: boolean;
  assistantMessage?: string;
  slots?: PromptSlotStatus[];
  refinedPromptPreview?: string;
}

/** S03 Step 3 3안 시안(A/B/C) 생성 요청 본문 (`POST /requests/{id}/proposals`) */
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

/** 3안 시안 생성 응답 */
export interface GenerateProposalsResponse {
  status: RequestStatus;
  proposals: ProposalVariant[];
  generationCostUsd?: number;
}

/** 특정 시안의 컷별 내레이션·영문 프롬프트·매칭 사진·화자 모드(L-Cut/정면 발화) 부분 수정 요청 본문 (v5.0) */
export interface UpdateProposalPayload {
  scenes: (Pick<ProposalScene, "sceneNo" | "narrationKo" | "visualPromptEn" | "photoId"> & {
    speaker?: "NARRATOR" | "A" | "B";
    speakerLabel?: string | null;
  })[];
}

/** 최종 시안 확정 및 제작 시작 시 덮어쓸 최종 출력 스펙 옵션 */
export interface SelectProposalPayload {
  resolution?: VideoResolution;
  aspectRatio?: AspectRatioCode;
  bgmPreset?: BgmPresetCode;
  videoModel?: string;
}

/** v6.0 Step 3 결제 전 $0 Pre-Flight 수험생·공모전 심사위원 스토리 사전 진단 응답 */
export interface ProposalAppealAuditResponse {
  proposalId: string;
  model: string;
  appealScore: number;
  grade: string;
  hookPower: number;
  storyEmotion: number;
  visualAction: number;
  enrollDesire: number;
  schoolIdentity: number;
  lcutActionCount: number;
  totalSceneCount: number;
  wardrobeLocked: boolean;
  brochureWarnings: string[];
  teenReaction: string;
  judgeVerdict: string;
  topImprovements: string[];
}

/** v6.0 Step 3 결제 전 $0 1클릭 대상급 스토리 자동 강화 응답 */
export interface ProposalStoryBoostResponse {
  proposal: ProposalVariant;
  beforeAudit: ProposalAppealAuditResponse;
  afterAudit: ProposalAppealAuditResponse;
}

/** S05 진행 현황 폴링 응답 (`GET /requests/{id}/progress`) */
export interface RequestProgressResponse {
  id: number;
  status: RequestStatus;
  totalCostUsd: number;
  currentVersion?: number;
  updatedAt?: string;
  steps: StepState[];
}

/** S06 검수 승인/반려 제출 요청 본문 (`POST /requests/{id}/review`) */
export interface SubmitReviewPayload {
  decision: "APPROVED" | "REJECTED";
  reasonCode?: RejectReasonCode;
  comment?: string;
}

/**
 * S06 검수실 부분 재생성 요청 본문 (`POST /requests/{id}/regenerate`):
 * - `target === "CLIPS"`이고 `sceneNos`(예: `[2, 5]`)가 주어지면 해당 컷들만 Kling으로 단독 재생성 후 FFmpeg 재합성
 * - `sceneNos`가 비어 있으면 전체 컷 재생성
 */
export interface PartialRegenPayload {
  target: "SCRIPT" | "CLIPS" | "SUBTITLE";
  /** 재제작할 1-based 컷 번호 목록 (`CLIPS` 타깃 전용) */
  sceneNos?: number[];
  resolution?: VideoResolution;
  comment?: string;
  /** 컷 번호별 수정된 영문/한글 연출 프롬프트 맵 */
  cutPrompts?: Record<number, string>;
  /** 전체 톤/수정 지시사항 프롬프트 */
  revisionPrompt?: string;
  /** 부분 재생성 시 기존 주인공 외형 일관성 유지(참조 이미지 고정) 여부 */
  keepProtagonist?: boolean;
}

/** S06 검수실 $0 TVCF 모션그래픽·자막·SFX·AI덕킹BGM 즉시 재합성 요청 본문 (`POST /requests/{id}/versions/{version}/recompose-motion`) */
export interface RecomposeMotionPayload {
  tvcfTemplate?: TvcfTemplateCode;
  motionSpec?: TvcfMotionSpec;
  subtitleStyle?: SubtitleStyleCode;
  sfxEnabled?: boolean;
  includeEndingCard?: boolean;
  refreshMatte?: boolean;
  bgmPreset?: BgmPresetCode;
  /** v5.0 통합 원자적 리마스터: 자막 큐·자동 싱크·엔딩카드 커스텀·MMAudio Foley 동시 반영 */
  cues?: SubtitleCue[];
  autoAlignTiming?: boolean;
  endingCard?: {
    badgeLine?: string;
    headline?: string;
    subline?: string;
    ctaLine?: string;
  };
  foleyEnabled?: boolean;
  /** v7.0 검수실 $0 방송 성우 보이스오버 재녹음 옵션 */
  reRecordVoiceover?: boolean;
  ttsVoice?: string;
}

/** v5.0 $0 1클릭 멀티포맷 마스터 변환 요청 본문 (`POST /requests/{id}/versions/{version}/export-aspect`) */
export interface ExportAspectPayload {
  targetAspectRatio: AspectRatioCode;
  upscaleTo1080p?: boolean;
}

/** v5.0 1클릭 학과 시리즈 복제 요청 본문 (`POST /requests/{id}/clone-for-department`) */
export interface CloneDepartmentPayload {
  targetDept: string;
  autoSwapOfficialPhotos?: boolean;
  autoAdaptScript?: boolean;
}

/** 최종 MP4 파일 서명 다운로드 URL 응답 */
export interface DownloadUrlResponse {
  downloadUrl: string;
  filename?: string;
}

// ==========================================================================
// 5. S07 배포 관리 및 공개 쇼츠 DTO (`/api/v1/publications/*`, `/public/*`)
// ==========================================================================

/** S07 배포 목록 조회 쿼리 */
export interface PublicationListQuery {
  q?: string;
  page?: number;
  size?: number;
}

/** 즉시/예약 배포 등록 요청 본문 (`POST /publications`) */
export interface CreatePublicationPayload {
  requestId: number;
  mode: "IMMEDIATE" | "SCHEDULED";
  /** 예약 배포 시 ISO-8601 KST/UTC 일시 문자열(즉시 배포는 `null`) */
  scheduledAt: string | null;
}

/** 비인증 공개 쇼츠 페이지(`/shorts`, `/shorts/[id]`)에 내려주는 공개 영상 상세 DTO */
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

// ==========================================================================
// 6. S08 관리자 설정 · 시스템 진단 · Kling 쿼터 DTO (`/api/v1/admin/*`)
// ==========================================================================

/** GET /admin/system-status/kling-quota — 개별 Kling 리소스 패키지 잔여 유닛 정보 (최대 12시간 늦게 반영) */
export interface KlingQuotaPack {
  name: string;
  tier: string;
  applicableModels: string;
  totalQuantity: number;
  remainingQuantity: number;
  status: string;
  expiresAtKst: string;
}

/** Kling 계정 전체 잔여 유닛 집계 응답 */
export interface KlingQuota {
  state: "OK" | "NOT_CONFIGURED" | "ERROR";
  remainingUnits: number;
  totalUnits: number;
  packs: KlingQuotaPack[];
  checkedAtKst: string;
  message: string;
}

/** S08 시스템 상태 진단 탭에서 표시하는 백엔드 런타임·AI·FFmpeg·스토리지·스케줄러 상태 스냅샷 */
export interface SystemRuntimeStatus {
  appVersion: string;
  serverTimeKst: string;
  javaVersion: string;
  /** 백엔드 영상 AI 동작 모드 (예: `real`, `mock`) */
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
    /** Kling 멀티샷/연속 클립 생성 모드 활성화 여부 */
    klingContinuousMode?: boolean;
    /** 단일 Kling API 호출 최대 클립 초수 */
    klingMaxSingleClipSec?: number;
  };
  ffmpeg: {
    available: boolean;
    binary: string;
    version: string | null;
    fontPath: string;
    /** 한글 자막 번인용 폰트 파일 존재 여부 */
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
    /** 사용 가능한 내장 BGM 프리셋 파일 수 */
    bgmReadyCount: number;
    /** 활성 BGM 생성 방식 (`musicgen-gpu` | `custom-dir` | `procedural`) */
    bgmGenerationMode?: string;
    /** 로컬 GPU MusicGen 사이드카 준비 완료 여부 */
    bgmAiReady?: boolean;
  };
  scheduler: {
    enabled: boolean;
    queuedJobs: number;
    runningJobs: number;
    failedJobs: number;
    doneJobs: number;
  };
  /** v4.1 RTX 4090 무료($0) 시네마 TVCF 스튜디오 엔진 실시간 상태 (구버전 서버 호환 선택값) */
  studio?: {
    remotionConfigured: boolean;
    remotionReady: boolean;
    rvmConfigured: boolean;
    rvmReady: boolean;
    foleyConfigured: boolean;
    foleyReady: boolean;
    foleyEnabled: boolean;
    visionQaEnabled: boolean;
    visionQaReady: boolean;
    visionModel: string;
    upscale1080pEnabled: boolean;
    defaultColorLook: string;
    sfxEnabled: boolean;
    contestPresetCount: number;
    ttsVoiceoverConfigured?: boolean;
    ttsVoiceoverReady?: boolean;
  };
}

/** 관리자 신규 사용자 등록 요청 본문 (`POST /admin/users`) */
export interface CreateUserPayload {
  name: string;
  dept: string;
  email: string;
  role: UserRole;
}

/** 관리자 사용자 기본 정보/권한 수정 요청 본문 (`PATCH /admin/users/{id}`) */
export interface UpdateUserPayload {
  name: string;
  dept: string;
  role: UserRole;
}

/** 비밀번호 초기화 시 1회 발급되는 임시 비밀번호 응답 (`POST /admin/users/{id}/reset-password`) */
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

/** S08 감사 로그 검색·페이징 쿼리 */
export interface AuditListQuery {
  q?: string;
  page?: number;
  size?: number;
}
