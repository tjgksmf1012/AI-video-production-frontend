"use client";

/**
 * ============================================================================
 * S03 영상 제작 스튜디오 (`RequestStudio`)
 * ============================================================================
 * 충남도립대학교 AI 홍보영상 제작 포털의 핵심 작성·편집 화면입니다.
 * 신규 작성(`/requests/new`, `?duplicate={id}` 복제 포함)과 기존 초안·반려건 수정
 * (`/requests/[id]/edit`)을 모두 하나의 3단계 위저드로 처리합니다.
 *
 * [3단계 스튜디오 흐름]
 * - 1단계 (기본 입력 · 자료 · 실시간 미리보기):
 *   시나리오 프리셋, 제목·학과·핵심 내용, 대본(AI 자동 작성 vs 직접 입력),
 *   참고 문서(최대 3건, 핵심 팩트 자동 추출), 학교 사진(최대 6장, 공식 사진함·내 PC)을 입력하고
 *   우측 스티키 패널에서 본편/엔딩카드 실시간 미리보기와 규격·음성·자막·배포 옵션을 조정합니다.
 * - 2단계 (10항목 AI 기획 코치 — 멀티턴 인터뷰):
 *   1단계 입력과 첨부 자료를 진단해 부족한 기획 항목(10개 슬롯)을 최대 5턴 동안
 *   선택 칩·자유 입력·AI 추천 자동 완성으로 보강합니다.
 * - 3단계 (3안 컷별 시안 비교 · 편집 · 최종 제작 요청):
 *   5초 단위 컷으로 나뉜 A/B/C 3가지 스토리보드 시안을 비교하고, 선택한 1안의
 *   컷별 한국어 대본·실사 사진 연결·영문 연출 지시서를 다듬은 뒤 최종 제작을 요청합니다.
 *
 * [핵심 정책 및 안전장치]
 * - 무료 vs 유료 경계:
 *   1단계 입력, 2단계 AI 기획 코치, 3단계 3안 대본 시안 생성, 2.5초 공식 엔딩카드는
 *   모두 무료(0원)입니다. 3단계에서 최종 확인창을 거쳐 '영상 제작 요청'을 확정할 때만
 *   선택한 1안에 대해 AI 영상 렌더링 비용이 발생합니다.
 * - 비용 상한 선제 차단:
 *   기존 누적 비용 + 현재 설정의 예상 제작비가 시스템 정책 건당 한도(`policy.costLimitUsd`)를
 *   초과하면 상단 경고 배너를 띄우고 시안 생성 및 제출을 미리 차단합니다.
 * - 3초 유휴 로컬 자동 임시저장 및 복원:
 *   공용 PC 환경을 고려해 계정 ID + 요청 ID별 `localStorage` 키로 3초 디바운스 자동 저장하며,
 *   재진입 시 서버 데이터와 차이가 있을 때만 복원 배너를 노출합니다.
 * - 사진 보안 · EXIF · 순서 보존:
 *   내 PC 사진 업로드 전 초상권 동의 체크를 강제하며, 실서버 업로드 시 위치정보(EXIF)가
 *   자동 삭제됩니다. 서버 재서명 URL과 정규 DB photoId 병합 시 사용자 정렬 순서를 유지합니다.
 * - 이탈 보호(Navigation Guard):
 *   미저장 변경(`dirty`) 상태에서 탭 닫기, 링크 이동, 커맨드 팔레트 이동, 브라우저 뒤로가기를
 *   가로채 임시저장 여부를 확인합니다.
 *
 * [연결 구성요소]
 * - 스토어/API: `useAppStore()` (`createOrUpdateRequest`, `uploadDocument`, `deleteDocument`,
 *   `uploadPhoto`, `fetchClarifyQuestions`, `generateProposalsForRequest`, `refreshRequest`)
 * - 완료 후 이동: `/requests/[id]/progress` (실시간 제작 진행 화면)
 */

import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  ExternalLink,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  MessageSquare,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";

import { getSmartRequestRoute } from "@/components/layout/command-palette";
import { CampusPhotoHubModal } from "@/components/requests/campus-photo-hub-modal";
import { TvcfTemplatePicker } from "@/components/requests/tvcf-template-picker";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DurationSlider } from "@/components/ui/duration-slider";
import { InfoTip } from "@/components/ui/info-tip";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { SubtitleStyleSelect } from "@/components/ui/subtitle-style-select";
import { VideoThumbnail } from "@/components/ui/video-thumbnail";
import {
  auditProposalAppealApi,
  boostProposalStoryApi,
  getDepartmentDnaApi,
  getRecommendedCampusPhotosApi,
  updateProposalApi,
  type ClarifyQuestionDto,
  type ClarifyResponse,
  type PromptInterviewTurn,
  type PromptSlotStatus,
  type ProposalAppealAuditResponse,
} from "@/lib/api";
import {
  parsePositiveSafeId,
  resolveMediaUrl,
  sanitizeFileName,
  stripMediaSignatureQuery,
} from "@/lib/config";
import {
  canEditRequest,
  canViewRequest,
  useAdminDomain,
  useAppActions,
  useAuthPolicy,
  useRequestsStore,
  useToast,
} from "@/lib/mock-store";
import {
  addDays,
  EXCHANGE_RATE_LABEL,
  formatKrwApprox,
  formatKstTimeOnly,
  getTodayKstStr,
} from "@/lib/utils/date";
import { BEFORE_NAVIGATE_EVENT } from "@/lib/utils/nav-guard";
import { hasRolePermission } from "@/lib/utils/permissions";
import {
  sanitizeClarifyAnswersForApi,
  sanitizeConversationForApi,
  sanitizeCurrentSlotsForApi,
  sanitizeSelectedFactsForApi,
} from "@/lib/utils/prompt-coach";
import {
  ASPECT_RATIOS,
  BGM_PRESETS,
  calcVideoClipsCostUsd,
  CAMPUS_PHOTO_LIBRARY,
  CNSU_DEPARTMENTS,
  countSpeechChars,
  DEFAULT_SCENARIO_PRESETS,
  estimateSpeechSec,
  getCutCountForDuration,
  getPhotoSceneTagLabel,
  normalizeSubtitleStyleCode,
  PHOTO_SCENE_TAGS,
  REJECT_REASONS,
  SCRIPT_CHAR_LIMITS,
  SCRIPT_CHARS_PER_SEC,
  SCRIPT_CUT_WARN_MAX,
  TVCF_TEMPLATES,
  VIDEO_CUT_SEC,
  VIDEO_RESOLUTIONS,
  type AspectRatioCode,
  type BgmPresetCode,
  type CampusMediaAsset,
  type CinemaColorLookCode,
  type ContentRequestItem,
  type DepartmentDnaResponse,
  type PhotoSceneTag,
  type ProposalVariant,
  type RequestDocument,
  type RequestPhoto,
  type ScriptMode,
  type SubtitleStyleCode,
  type TvcfTemplateCode,
  type VideoDurationSec,
  type VideoResolution,
} from "@/types/domain";

// ============================================================================
// 1. 모듈 상수 및 순수 헬퍼 유틸리티
// ============================================================================

/** 업로드 사진에 이미지 로딩 전/실패 시 배경으로 부여할 대표 톤 팔레트 */
const PHOTO_COLORS = ["#1B365D", "#1E4337", "#2B3A4A", "#3A2D42", "#2D3E50", "#4A3F35"];

/** 로컬 Mock 모드에서 2단계 AI 기획 코치 초기 선택값으로 사용하는 기본 답변 셋 */
const DEFAULT_MOCK_QA_SELECTED: Record<string, string[]> = {
  keyStrengths: ["등록금 0원 (전액장학금)"],
  lightingAndMood: ["따뜻한 골든아워 아침 햇살 (시네마틱)"],
  callToAction: ["입학처 홈페이지 확인 유도"],
  voiceAndDialogueStyle: ["1컷 전경 무음 + 본론 1인 독백 직접 말하기 (밝고 경쾌한 톤)"],
  charactersAndOutfit: ["대학생(여) · 캐주얼 사복/과잠"],
};

/** 한글 문서/웹 복사 시 유입되는 비표준 유니코드 공백(NBSP, 전각 공백 등) 탐지 정규식 */
const UNICODE_SPACE_RE = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;

/** 대본 글자수 계산·서버 전송 전 비표준 유니코드 공백을 일반 공백으로 통일 */
function normalizeScriptText(raw: string): string {
  return raw.replace(UNICODE_SPACE_RE, " ");
}

/** 희망 배포일 YYYY-MM-DD 형식 검증용 정규식 */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** 참고 문서 첨부 허용 확장자 (최대 3건, 15MB 이하) */
const ALLOWED_DOC_EXTS = [".pdf", ".docx", ".hwp", ".hwpx", ".txt", ".md"];
/** 사진 업로드 허용 MIME 타입 및 확장자 (최대 6장, 10MB 이하) */
const ALLOWED_PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"];
const ALLOWED_PHOTO_EXTS = [".jpg", ".jpeg", ".png", ".webp"];

/** 파일명에서 소문자 확장자(`.pdf` 등)를 안전하게 추출 (숨김파일·끝 점 제외) */
function extractFileExt(filename: string): string {
  const dotIdx = filename.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === filename.length - 1) return "";
  return filename.slice(dotIdx).toLowerCase();
}

/** 기본 희망 배포일: KST 오늘 기준 7일 뒤 */
function defaultPublishDate(): string {
  return addDays(getTodayKstStr(), 7);
}

/** 업로드 사진 파일명의 키워드로 초기 장면 역할 태그(캠퍼스 전경/실습실/인물/행사/시설)를 자동 추론 */
function inferDefaultSceneTag(fileName: string): PhotoSceneTag {
  const lower = fileName.toLowerCase();
  if (/캠퍼스|전경|본관|항공|드론|교정|campus|aerial|drone/.test(lower)) return "CAMPUS_AERIAL";
  if (/강의실|실습|컴퓨터|랩|iot|아두이노|게임|3d|조리|lab|class/.test(lower))
    return "CLASSROOM_LAB";
  if (/인물|선배|학생|교수|모델|얼굴|person|portrait|char/.test(lower)) return "CHARACTER";
  if (/특강|행사|설명회|축제|event/.test(lower)) return "EVENT";
  return "FACILITY";
}

/**
 * 프론트 사진 목록을 백엔드 API 페이로드 규격으로 정규화합니다.
 * - 최대 6장으로 절단하고, 브라우저 로컬 전용 `blob:` URL은 서버가 접근할 수 없으므로 제거합니다.
 * - 사진 설명은 서버 컬럼 한도(300자)에 맞춰 안전하게 트리밍합니다.
 */
function toApiPhotos(list: RequestPhoto[]): RequestPhoto[] {
  return list.slice(0, 6).map((p) => ({
    id: p.id,
    name: p.name,
    color: p.color,
    imageUrl: p.imageUrl && !p.imageUrl.startsWith("blob:") ? p.imageUrl : undefined,
    role: p.role,
    sceneTag: p.sceneTag,
    description: p.description?.trim() ? p.description.trim().slice(0, 300) : undefined,
  }));
}

/**
 * 시안 장면(`ProposalVariant.scenes`)에 남아 있는 무효 사진 참조(삭제된 `photoId` 또는 `blob:` URL)를 정리합니다.
 * - 로컬 자동 임시저장, 복원, 시안 생성 직후 고아 참조로 인한 깨진 썸네일·서버 검증 오류를 방지합니다.
 */
function sanitizeProposalsPhotoRefs(
  list: ProposalVariant[],
  validPhotoIds: Set<string>,
): ProposalVariant[] {
  return list.map((pr) => ({
    ...pr,
    scenes: pr.scenes.map((sc) => {
      const hadPhotoId = Boolean(sc.photoId);
      const validPhotoId = sc.photoId && validPhotoIds.has(sc.photoId) ? sc.photoId : null;
      const safeImageUrl =
        hadPhotoId && !validPhotoId
          ? undefined
          : sc.imageUrl && !sc.imageUrl.startsWith("blob:")
            ? sc.imageUrl
            : undefined;
      return {
        ...sc,
        photoId: validPhotoId,
        imageUrl: safeImageUrl,
      };
    }),
  }));
}

/** 서버 DRAFT 확보(`ensureServerDraftId`) 이후 동기화된 요청 ID 및 첨부·시안 묶음 */
type EnsuredDraft = {
  id: number;
  documents: RequestDocument[];
  photos: RequestPhoto[];
  proposals: ProposalVariant[];
};

// ============================================================================
// 2. RequestStudio 컴포넌트 진입 및 상태(State) · 참조(Ref) 선언
// ============================================================================

/**
 * S03 영상 제작 스튜디오 메인 컴포넌트.
 * - `existing` 미전달 시 신규 요청 모드, 전달 시 기존 요청(DRAFT/PROPOSAL_READY/REJECTED 등) 수정 모드로 동작합니다.
 * - `initialStep`은 수정 진입 시 바로 열 단계(1~3)를 지정합니다.
 */
export function RequestStudio({
  existing,
  initialStep = 1,
}: {
  existing?: ContentRequestItem;
  initialStep?: 1 | 2 | 3;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { isMockMode, currentUser, policy } = useAuthPolicy();
  const { requests } = useRequestsStore();
  const { scenarioPresets } = useAdminDomain();
  const {
    refreshRequest,
    createOrUpdateRequest,
    uploadDocument,
    deleteDocument,
    uploadPhoto,
    fetchClarifyQuestions,
    generateProposalsForRequest,
  } = useAppActions();
  const { showToast } = useToast();

  const activePresets = useMemo(() => {
    if (scenarioPresets.length === 0) return DEFAULT_SCENARIO_PRESETS;
    return scenarioPresets.filter((p) => p.active);
  }, [scenarioPresets]);

  // --- 2-1. 서버 초안 ID 추적 및 단일 직렬 뮤텍스 Ref ---
  const [draftRequestId, setDraftRequestId] = useState<number | undefined>(existing?.id);
  /** 비동기 콜백 내부에서 React 상태 반영 전에도 최신 서버 요청 ID를 즉시 읽기 위한 미러 Ref */
  const draftRequestIdRef = useRef<number | undefined>(existing?.id);
  /**
   * [WHY: 단일 직렬 Promise 뮤텍스]
   * 신규 작성 상태에서 문서 업로드 · 2단계 진입 · 임시저장 · 시안 생성이 거의 동시에 트리거될 때
   * 각각 `POST /requests`를 쏘아 서버에 중복 DRAFT 레코드가 생기는 레이스 컨디션을 막기 위해
   * 진행 중인 초안 생성 Promise 1개를 공유해 직렬화합니다.
   */
  const draftPromiseRef = useRef<Promise<EnsuredDraft | null> | null>(null);

  // 공용 PC 계정 간 초안 분리 키 (계정 ID + 요청 ID 또는 "new"로 localStorage 네임스페이스 격리)
  const autoDraftKey = `cnsu_studio_autodraft_u${currentUser?.id ?? 0}_${existing?.id ?? "new"}`;

  // --- 2-2. 위저드 진행 단계 · 비동기 작업 플래그 · 로컬 자동저장 복구 상태 ---
  const [step, setStep] = useState<1 | 2 | 3>(existing ? initialStep : 1);
  const [dirty, setDirty] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [pendingDeleteDoc, setPendingDeleteDoc] = useState<RequestDocument | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [loadingClarify, setLoadingClarify] = useState(false);
  const [generatingProposals, setGeneratingProposals] = useState(false);
  const [autoSavedAt, setAutoSavedAt] = useState<string | null>(null);
  /** 재진입 시 `localStorage`에서 발견된 미복원 자동저장 스냅샷 (배너에 표시 후 사용자 선택으로 복원/폐기) */
  const [restorableDraft, setRestorableDraft] = useState<{
    draftRequestId?: number;
    title: string;
    dept: string;
    purpose: string;
    durationSec: VideoDurationSec;
    resolution?: VideoResolution;
    aspectRatio?: AspectRatioCode;
    bgmPreset?: BgmPresetCode;
    scriptMode: ScriptMode;
    scriptText: string;
    ttsVoice?: string;
    subtitleStyle?: SubtitleStyleCode;
    tvcfTemplate?: TvcfTemplateCode;
    colorLook?: CinemaColorLookCode;
    upscaleTo1080p?: boolean;
    desiredPublishDate?: string;
    showAiWatermark?: boolean;
    includeEndingCard?: boolean;
    documents?: RequestDocument[];
    photos?: RequestPhoto[];
    skippedLocalPhotoCount?: number;
    selectedFacts?: string[];
    qaSelected?: Record<string, string[]>;
    proposals?: ProposalVariant[];
    selectedPropId?: string;
    proposalsGenerated?: boolean;
    proposalsStale?: boolean;
    step?: 1 | 2 | 3;
    savedAt: string;
  } | null>(null);

  // --- 2-3. 모달 · 프리셋 · 미리보기 · 시안 유효성 UI 상태 ---
  const [activePresetIdx, setActivePresetIdx] = useState<number | null>(null);
  const [pendingPresetIdx, setPendingPresetIdx] = useState<number | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [pendingLeaveHref, setPendingLeaveHref] = useState("/requests");
  const [photoLibraryOpen, setPhotoLibraryOpen] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<"main" | "ending">("main");
  const [proposalsGenerated, setProposalsGenerated] = useState(Boolean(existing?.proposals?.length));
  /** 1·2단계 핵심 입력이 수정되어 기존 3단계 시안과 어긋났는지 표시 (재생성 안내 배너 트리거) */
  const [proposalsStale, setProposalsStale] = useState(false);
  const [openPromptScenes, setOpenPromptScenes] = useState<Record<number, boolean>>({});

  // 드래그앤드롭 하이라이트 상태
  const [docDragging, setDocDragging] = useState(false);
  const [photoDragging, setPhotoDragging] = useState(false);

  // --- 2-4. 1단계 입력 폼 상태 (v5.0 기본값: 20초 4컷 공모전 포맷 · 시네마 자막 · StudioFrame · 1080p CAS 무료 업스케일) ---
  const [title, setTitle] = useState(existing?.title ?? "");
  const [dept, setDept] = useState(existing?.dept ?? currentUser?.dept ?? "충남도립대학교");
  const [purpose, setPurpose] = useState(existing?.purpose ?? "");
  const [durationSec, setDurationSec] = useState<VideoDurationSec>(existing?.durationSec ?? 20);
  const [resolution, setResolution] = useState<VideoResolution>(existing?.resolution ?? "720p");
  const [aspectRatio, setAspectRatio] = useState<AspectRatioCode>(existing?.aspectRatio ?? "16:9");
  const [bgmPreset, setBgmPreset] = useState<BgmPresetCode>(
    existing?.bgmPreset ?? "none",
  );
  const [scriptMode, setScriptMode] = useState<ScriptMode>(existing?.scriptMode ?? "AI");
  const [scriptText, setScriptText] = useState(existing?.scriptText ?? "");
  const [ttsVoice, setTtsVoice] = useState(existing?.ttsVoice ?? "ko_female_bright");
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyleCode>(
    normalizeSubtitleStyleCode(existing?.subtitleStyle ?? "cinema_gradient"),
  );
  const [tvcfTemplate, setTvcfTemplate] = useState<TvcfTemplateCode>(
    existing?.tvcfTemplate ?? "studio_frame",
  );
  const [colorLook, setColorLook] = useState<CinemaColorLookCode>(
    (existing?.motionSpec?.colorLook as CinemaColorLookCode) ?? "auto",
  );
  const [upscaleTo1080p, setUpscaleTo1080p] = useState<boolean>(
    typeof existing?.motionSpec?.upscaleTo1080p === "boolean"
      ? existing.motionSpec.upscaleTo1080p
      : true,
  );
  const [deptDna, setDeptDna] = useState<DepartmentDnaResponse | null>(null);
  const [loadingDeptPhotos, setLoadingDeptPhotos] = useState(false);
  const [showAiWatermark, setShowAiWatermark] = useState(
    policy.enforceAiWatermark ? true : (existing?.showAiWatermark ?? policy.aiWatermarkEnabled),
  );
  const [includeEndingCard, setIncludeEndingCard] = useState(
    existing ? Boolean(existing.includeEndingCard) : true,
  );
  const [desiredPublishDate, setDesiredPublishDate] = useState(
    existing?.desiredPublishDate ?? defaultPublishDate(),
  );
  /**
   * [WHY: 제어형 `advancedOptionsOpen` 상태]
   * 비제어 `<details>` 대신 React 상태로 접힘/펼침을 제어합니다.
   * 기존 수정 건의 희망 배포일이 이미 과거이거나 제출 시 배포일 검증 오류가 발생했을 때
   * `focusFieldWithError`에서 패널을 자동으로 펼쳐 `#studio-publish-date`에 포커스할 수 있어야 합니다.
   */
  const [advancedOptionsOpen, setAdvancedOptionsOpen] = useState(
    Boolean(existing?.desiredPublishDate && existing.desiredPublishDate < getTodayKstStr()),
  );

  // --- 2-5. 첨부 자료(문서 · 사진) 및 초상권 동의 상태 ---
  const [documents, setDocuments] = useState<RequestDocument[]>(existing?.documents ?? []);
  const [photos, setPhotos] = useState<RequestPhoto[]>(() =>
    (existing?.photos ?? []).map((p) => ({
      ...p,
      sceneTag: p.sceneTag ?? inferDefaultSceneTag(p.name),
    })),
  );
  /** 기존 요청에 공식 사진(`/samples/`, `/api/v1/campus-photos/`) 외 사용자 업로드 사진이 이미 있으면 초상권 동의를 기체크 상태로 초기화 */
  const [photoConsentConfirmed, setPhotoConsentConfirmed] = useState(
    Boolean(
      existing?.photos?.some(
        (p) =>
          Boolean(p.imageUrl) &&
          !p.imageUrl?.startsWith("/samples/") &&
          !p.imageUrl?.startsWith("/api/v1/campus-photos/"),
      ),
    ),
  );
  const [fileError, setFileError] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<RequestPhoto | null>(null);

  // --- 2-6. 2단계 멀티턴 10슬롯 AI 기획 코치 상태 (v2.13) ---
  const [clarifyQuestions, setClarifyQuestions] = useState<ClarifyQuestionDto[]>([]);
  const [coachSlots, setCoachSlots] = useState<PromptSlotStatus[]>([]);
  const [coachTurn, setCoachTurn] = useState(1);
  const [coachMaxTurns, setCoachMaxTurns] = useState(5);
  const [coachScore, setCoachScore] = useState(0);
  const [coachReady, setCoachReady] = useState(false);
  const [coachMessage, setCoachMessage] = useState("");
  const [refinedPromptPreview, setRefinedPromptPreview] = useState("");
  const [interviewTurns, setInterviewTurns] = useState<PromptInterviewTurn[]>([]);
  const [coachFreeText, setCoachFreeText] = useState("");
  const [clarifyError, setClarifyError] = useState<string | null>(null);
  const [clarifyRetrySeq, setClarifyRetrySeq] = useState(0);
  const [extraExtractedFacts, setExtraExtractedFacts] = useState<string[]>([]);
  const [selectedFacts, setSelectedFacts] = useState<string[]>(() =>
    existing?.selectedFacts?.length
      ? existing.selectedFacts
      : existing?.documents?.flatMap((d) => d.facts.slice(0, 2)) ?? [],
  );
  const [qaSelected, setQaSelected] = useState<Record<string, string[]>>((): Record<
    string,
    string[]
  > => {
    if (existing?.clarifyAnswers && Object.keys(existing.clarifyAnswers).length > 0) {
      return existing.clarifyAnswers;
    }
    return isMockMode ? { ...DEFAULT_MOCK_QA_SELECTED } : {};
  });

  // --- 2-7. 3단계 3안 스토리보드 시안 상태 (신규 작성 시 빈 배열로 초기화해 가짜 시안 누수 방지) ---
  const [proposals, setProposals] = useState<ProposalVariant[]>(() =>
    existing?.proposals?.length ? existing.proposals : [],
  );
  const [selectedPropId, setSelectedPropId] = useState<string>(
    existing?.selectedProposalId ?? existing?.proposals?.[0]?.id ?? "prop-a",
  );

  // --- 2-8. DOM 입력 · 비동기 최신값 미러 · 동시성 락 · AbortController Ref ---
  const docInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  // 비동기 콜백/연속 업로드 루프에서 React 클로저의 stale state를 피하기 위한 최신값 미러 Ref들
  const photosRef = useRef<RequestPhoto[]>(photos);
  const documentsRef = useRef<RequestDocument[]>(documents);
  const extraExtractedFactsRef = useRef<string[]>(extraExtractedFacts);
  const interviewTurnsRef = useRef<PromptInterviewTurn[]>(interviewTurns);
  const dirtyRef = useRef(dirty);
  const requestsRef = useRef<ContentRequestItem[]>(requests);
  // 버튼 연타·동시 이벤트로 인한 중복 네트워크 요청을 즉시 차단하는 동기식(Sync) 락 Ref들
  const clarifyInFlightRef = useRef(false);
  const uploadingPhotoRef = useRef(false);
  const uploadingDocRef = useRef(false);
  const deletingDocRef = useRef(false);
  // 화면 이탈 또는 재요청 시 이전 진행 중 fetch를 안전하게 중단하기 위한 AbortController Ref들
  const coachAbortRef = useRef<AbortController | null>(null);
  const proposalAbortRef = useRef<AbortController | null>(null);
  const restoreAbortRef = useRef<AbortController | null>(null);
  /** 로컬 Mock 모드에서 생성한 `blob:` ObjectURL 목록 (언마운트 시 일괄 revoke해 메모리 누수 방지) */
  const objectUrlsRef = useRef<string[]>([]);
  const duplicateAppliedRef = useRef(false);
  const [loadingDuplicate, setLoadingDuplicate] = useState(false);
  const savingDraftRef = useRef(false);
  const mountedRef = useRef(true);
  const checkedDraftKeyRef = useRef<string | null>(null);
  /** 공식 사진함 모달을 닫을 때 포커스를 되돌릴 오프너 버튼 CSS 셀렉터(접근성) */
  const [photoLibOpenerSelector, setPhotoLibOpenerSelector] = useState("#campus-photo-lib-btn");

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  useEffect(() => {
    documentsRef.current = documents;
  }, [documents]);

  useEffect(() => {
    extraExtractedFactsRef.current = extraExtractedFacts;
  }, [extraExtractedFacts]);

  useEffect(() => {
    interviewTurnsRef.current = interviewTurns;
  }, [interviewTurns]);

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  useEffect(() => {
    requestsRef.current = requests;
  }, [requests]);

  /** 사진 동일성 비교 키: HMAC 서명 쿼리(`?exp=...&sig=...`)를 제거한 정규 경로를 최우선 사용 */
  const photoStableKey = (p: RequestPhoto): string =>
    stripMediaSignatureQuery(p.imageUrl) || p.dataUrl || p.name;

  /**
   * [WHY: `mergeCanonicalServerPhotos`]
   * 서버에 초안을 저장하거나 재조회할 때마다 백엔드는 임시 photoId(`ph-17...`)를 정규 DB ID
   * (`ph-{reqId}-...`)로 발급하고, 미디어 URL의 HMAC 서명 쿼리(`?exp=...&sig=...`)를 갱신합니다.
   * 단순 덮어쓰기를 하면 (1) 서명 불일치로 사진이 유실되거나 (2) 사용자가 `movePhoto`로 정한 순서·
   * 방금 입력한 설명이 날아가거나 (3) 업로드 중인 신규 사진이 증발할 수 있습니다.
   * 따라서:
   * 1. 현재 로컬 사진 순서를 기준으로 서명 쿼리를 떼어낸 `photoStableKey` 매칭으로 정규 ID·최신 URL만 병합합니다.
   * 2. 요청 스냅샷(`sentSnapshot`)에 없던 사진(저장 중 사용자가 새로 올린 사진)은 그대로 유지합니다.
   * 3. ID/URL이 바뀐 사진은 3단계 시안 장면(`proposals.scenes`)의 `photoId`/`imageUrl`까지 일괄 재매핑합니다.
   */
  const mergeCanonicalServerPhotos = (
    serverPhotos: RequestPhoto[],
    sentSnapshot?: RequestPhoto[],
  ): RequestPhoto[] => {
    const prev = photosRef.current;
    const serverByKey = new Map(serverPhotos.map((sp) => [photoStableKey(sp), sp]));
    const sentKeys = sentSnapshot ? new Set(sentSnapshot.map(photoStableKey)) : null;

    const idRemap = new Map<string, { id: string; imageUrl?: string }>();
    const seenMergedKeys = new Set<string>();
    const mergedList: RequestPhoto[] = [];

    // 현재 로컬 사진 순서(movePhoto 등 사용자 수동 정렬)를 보존하면서 서버의 정규 ID·서명 URL을 병합합니다.
    for (const local of prev) {
      const key = photoStableKey(local);
      if (seenMergedKeys.has(key)) continue;
      const sp = serverByKey.get(key);
      if (sp) {
        const nextPhoto: RequestPhoto = {
          ...sp,
          dataUrl: local.dataUrl ?? sp.dataUrl,
          sceneTag: local.sceneTag ?? sp.sceneTag,
          description: local.description !== undefined ? local.description : sp.description,
        };
        if (local.id !== sp.id || local.imageUrl !== nextPhoto.imageUrl) {
          idRemap.set(local.id, { id: sp.id, imageUrl: nextPhoto.imageUrl });
        }
        seenMergedKeys.add(key);
        mergedList.push(nextPhoto);
      } else if (!sentKeys || !sentKeys.has(key)) {
        // 직전 저장 스냅샷에 포함되지 않았던 신규 로컬 사진은 서버 응답에 없더라도 보존
        seenMergedKeys.add(key);
        mergedList.push(local);
      }
    }

    const merged = mergedList.slice(0, 6);
    photosRef.current = merged;
    setPhotos(merged);
    // 정규 ID/재서명 URL이 바뀐 사진을 참조하던 3단계 시안 장면도 즉시 새 ID로 동기화
    if (idRemap.size > 0) {
      setProposals((prevProps) =>
        prevProps.map((pr) => ({
          ...pr,
          scenes: pr.scenes.map((sc) => {
            const mapped = sc.photoId ? idRemap.get(sc.photoId) : undefined;
            return mapped
              ? { ...sc, photoId: mapped.id, imageUrl: mapped.imageUrl ?? sc.imageUrl }
              : sc;
          }),
        })),
      );
    }
    return merged;
  };
  // 제출·시안 생성 락 및 브라우저 히스토리 이탈 보호 센티넬 제어 Ref
  const submittingRef = useRef(false);
  const generatingProposalsRef = useRef(false);
  /** 프로그래밍 방식의 `history.back()`/`go(-2)` 호출 시 자체 `popstate` 가드가 재발동하지 않도록 우회 */
  const bypassPopstateRef = useRef(false);
  /** `cnsuStudioGuard` 히스토리 센티넬이 현재 스택에 푸시되어 있는지 여부 */
  const guardPushedRef = useRef(false);
  /** 정상 저장/이탈 확정으로 페이지를 떠나는 중인지 표시 (clean 복귀 시 불필요한 `history.back()` 방지) */
  const leavingPageRef = useRef(false);
  const step2AutoFetchedRef = useRef(false);
  /** 마지막으로 2단계 AI 코치가 진단한 1단계 입력 지문(동일 입력으로 중복 진단 방지) */
  const lastStep2FingerprintRef = useRef<string | null>(null);
  /** 비동기 `/clarify` 응답 순서 역전 방지용 단조 증가 시퀀스 번호 */
  const clarifyAutoFetchSeqRef = useRef(0);
  /** 이미 확인된 서버 추출 팩트 집합 (사용자가 체크 해제한 팩트가 다음 코치 턴에 다시 강제 체크되는 현상 방지) */
  const seenServerFactsRef = useRef<Set<string>>(
    new Set([
      ...(existing?.documents?.flatMap((d) => d.facts) ?? []),
      ...(existing?.selectedFacts ?? []),
    ]),
  );
  // WAI-ARIA 라디오그룹 키보드 포커스 이동 및 코치 대화 로그 스크롤용 DOM Ref
  const proposalRadioRefs = useRef<(HTMLDivElement | null)[]>([]);
  const clarifyRadioRefs = useRef<Record<string, (HTMLButtonElement | null)[]>>({});
  const coachChatLogRef = useRef<HTMLDivElement | null>(null);
  const [showCompletedSlots, setShowCompletedSlots] = useState(false);
  const [finalSubmitConfirmOpen, setFinalSubmitConfirmOpen] = useState(false);
  /** 로컬 LLM 3안 생성 대기(40~60초) 동안 진행 문구를 0→1→2단계로 순차 전환하기 위한 틱 */
  const [proposalGenTick, setProposalGenTick] = useState(0);
  /** v6.0 Step 3 결제 전 $0 Pre-Flight 수험생·심사위원 사전 심사 결과 & 1클릭 스토리 강화 상태 */
  const [proposalAudits, setProposalAudits] = useState<Record<string, ProposalAppealAuditResponse>>({});
  const [auditingProposal, setAuditingProposal] = useState(false);
  const [boostingProposal, setBoostingProposal] = useState(false);
  const [boostScoreDelta, setBoostScoreDelta] = useState<{
    proposalId: string;
    before: number;
    after: number;
  } | null>(null);

  /** 파일명에서 확장자와 언더스코어를 제거해 교직원 UI에 깔끔하게 표시 */
  const cleanPhotoDisplayName = (raw: string): string =>
    raw
      .replace(/\.(?:jpe?g|png|webp|gif)$/i, "")
      .replace(/_/g, " ")
      .trim() || raw;

  /**
   * LLM 코치 응답에 섞여 나올 수 있는 기술 코드(`BGM(campus_bright)`, `ph-...`, `Kling`)나
   * 혼동되기 쉬운 교명(`충남대학교`)을 비개발자 교직원 친화적인 자연어와 정확한 교명으로 순화합니다.
   */
  const humanizeCoachText = (raw: string): string => {
    if (!raw) return "";
    return raw
      .replace(/\s*\(ph-\d+-[a-z0-9_-]+\)/gi, "")
      .replace(/\bBGM\(campus_bright\)/gi, "배경음악(밝은 캠퍼스)")
      .replace(/\bBGM\(acoustic_calm\)/gi, "배경음악(차분한 어쿠스틱)")
      .replace(/\bBGM\(trendy_beat\)/gi, "배경음악(경쾌한 리듬)")
      .replace(/\bBGM\(none\)/gi, "배경음악 없음")
      .replace(/자막\(clean_white\)/gi, "자막(시네마 화이트)")
      .replace(/자막\(cinema_white\)/gi, "자막(시네마 화이트)")
      .replace(/자막\(cinema_serif\)/gi, "자막(시네마 명조)")
      .replace(/자막\(cinema_gradient\)/gi, "자막(시네마 그라데이션)")
      .replace(/자막\(glass_pill\)/gi, "자막(유리 필)")
      .replace(/자막\(cnsu_badge\)/gi, "자막(충남 블루 배지)")
      .replace(/자막\(shorts_pop\)/gi, "자막(유니콘 네온 팝)")
      .replace(/자막\(dual_speaker\)/gi, "자막(2인 대화 배지)")
      .replace(/자막\(highlight_yellow\)/gi, "자막(하이라이트 옐로)")
      .replace(/자막\(navy_bar\)/gi, "자막(충남 블루 배지)")
      .replace(/자막\(none\)/gi, "자막 없음")
      .replace(/Kling\s*4\.0(?:\s*Omni)?\s*네이티브/gi, "AI 영상·음성 통합")
      .replace(/Kling\s*네이티브/gi, "AI 한국어 음성")
      .replace(/Kling\s*4\.0(?:\s*Omni)?/gi, "AI 영상 생성")
      .replace(/Kling\s*@?ref(?:_[a-z0-9]+)?/gi, "주인공 외형 참조")
      .replace(/\bKling\b/gi, "AI 영상")
      .replace(/\bBGM\b/gi, "배경음악")
      .replace(/\(@?ref_[a-z0-9]+\)/gi, "")
      .replace(/마무리\s*행동\s*유도\s*\(CTA\)/g, "마무리 행동 유도")
      .replace(/(?:마무리|엔딩)\s*CTA/g, "마무리 안내")
      .replace(/\bCTA\b/g, "마무리 안내")
      .replace(/자동\s*주입/g, "자동 반영")
      .replace(/(?<!표준\s)\b720p\b/g, "표준 720p")
      .replace(/타깃\s*시청자/g, "주요 시청 대상")
      .replace(/핵심\s*소구점(?:\s*·\s*팩트)?/g, "강조할 핵심 강점")
      .replace(/\(시네마틱\)/g, "(영화 같은 분위기)")
      .replace(/짐벌\s*트래킹/g, "부드러운 따라가기 촬영")
      .replace(/아이레벨\s*미디엄샷/g, "눈높이 상반신 구도")
      .replace(/슬로우\s*팬/g, "천천히 가로 이동")
      .replace(/트렌디\s*숏폼\s*무빙/g, "경쾌한 짧은 영상 전환")
      .replace(/전\s*컷/g, "전체 장면")
      .replace(/컷당/g, "장면당")
      .replace(/(\d+)\s*컷/g, "$1장면")
      .replace(/통합\s*프롬프트\s*초안/g, "통합 영상 기획안")
      .replace(/완성\s*프롬프트/g, "완성 기획안")
      .replace(/프롬프트/g, "영상 기획안")
      .replace(/충남대학교/g, "충남도립대학교");
  };

  /** 시안 제목에서 중복된 `"A안 · "` 접두어를 제거하고 전문 용어를 친숙한 표현으로 보정 */
  const formatProposalTitle = (code: string, name: string): string => {
    const stripped = name.replace(new RegExp(`^\\s*${code}안\\s*[·:\\-]?\\s*`), "").trim() || name;
    return stripped.replace(/시네마틱형/g, "영화 같은 홍보형");
  };

  // ============================================================================
  // 3. 라이프사이클 이펙트: 자동 스크롤 · 복제(?duplicate) · 자동 임시저장/복원 · 이탈 보호 · Step 2 자동 진단
  // ============================================================================

  // 2단계 AI 코치 대화 기록이 추가될 때마다 최신 메시지가 보이도록 하단 자동 스크롤
  useEffect(() => {
    if (coachChatLogRef.current) {
      coachChatLogRef.current.scrollTop = coachChatLogRef.current.scrollHeight;
    }
  }, [interviewTurns.length, coachMessage]);

  // 3안 생성 대기(약 40~60초) 중 16초마다 단계별 진행 안내 문구를 갱신해 사용자 이탈 방지
  useEffect(() => {
    if (!generatingProposals) return;
    const timer = window.setInterval(() => {
      setProposalGenTick((prev) => Math.min(2, prev + 1));
    }, 16000);
    return () => window.clearInterval(timer);
  }, [generatingProposals]);

  // 단계 전환
  const changeStep = (next: 1 | 2 | 3) => {
    setStep(next);
  };

  // /requests/new?duplicate={id} 직접 URL 진입 시 기존 요청 내용 사전 채움 (실서버 단건 조회 + 무효 ID 정리)
  useEffect(() => {
    if (existing || !currentUser || duplicateAppliedRef.current) return;
    if (typeof window === "undefined") return;
    const dupParam = new URLSearchParams(window.location.search).get("duplicate");
    if (!dupParam) return;
    const dupId = parsePositiveSafeId(dupParam.trim());
    if (dupId === null) {
      duplicateAppliedRef.current = true;
      showToast("유효하지 않은 복제 요청 ID입니다.", { type: "warning" });
      window.history.replaceState(window.history.state, "", "/requests/new");
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    const applySource = (src: ContentRequestItem) => {
      if (cancelled) return;
      if (dirtyRef.current) {
        duplicateAppliedRef.current = true;
        window.history.replaceState(window.history.state, "", "/requests/new");
        return;
      }
      duplicateAppliedRef.current = true;
      if (!canViewRequest(src, currentUser, policy)) {
        showToast("복제할 요청에 접근할 권한이 없습니다.", { type: "warning" });
        window.history.replaceState(window.history.state, "", "/requests/new");
        return;
      }
      const today = getTodayKstStr();
      const safeDate =
        src.desiredPublishDate && src.desiredPublishDate >= today
          ? src.desiredPublishDate
          : addDays(today, 7);
      const copySuffix = " (복사본)";
      const baseTitle = src.title.replace(/\s*\(복사본\)\s*$/, "").trim() || src.title.trim();
      const cappedTitle =
        baseTitle.length + copySuffix.length > 120
          ? `${baseTitle.slice(0, 120 - copySuffix.length).trimEnd()}${copySuffix}`
          : `${baseTitle}${copySuffix}`;
      setTitle(cappedTitle);
      setDept(src.dept);
      setPurpose(src.purpose);
      setDurationSec(src.durationSec);
      setResolution(src.resolution ?? "720p");
      setAspectRatio(src.aspectRatio ?? "16:9");
      setBgmPreset(normalizeBgmPresetCode(src.bgmPreset));
      setScriptMode(src.scriptMode);
      setScriptText(src.scriptText);
      setTtsVoice(src.ttsVoice);
      setSubtitleStyle(normalizeSubtitleStyleCode(src.subtitleStyle));
      setTvcfTemplate(src.tvcfTemplate ?? "none");
      if (src.motionSpec?.colorLook) {
        setColorLook(src.motionSpec.colorLook as CinemaColorLookCode);
      }
      if (typeof src.motionSpec?.upscaleTo1080p === "boolean") {
        setUpscaleTo1080p(src.motionSpec.upscaleTo1080p);
      }
      setShowAiWatermark(policy.enforceAiWatermark ? true : src.showAiWatermark);
      setIncludeEndingCard(Boolean(src.includeEndingCard));
      setDesiredPublishDate(safeDate);
      const dupSelectedFacts = src.selectedFacts?.length
        ? [...src.selectedFacts]
        : Array.from(new Set(src.documents.flatMap((d) => d.facts.slice(0, 2))));
      seenServerFactsRef.current = new Set([
        ...src.documents.flatMap((d) => d.facts),
        ...dupSelectedFacts,
      ]);
      setDocuments(src.documents.map((d) => ({ ...d, facts: [...d.facts] })));
      // 일반 교직원이 타인 요청을 복제할 때는 공식 사진(`/samples/`, `/api/v1/campus-photos/`)만 승계하고 개인 업로드 사진은 제외
      const isCrossUserNonAdmin =
        currentUser.role !== "ADMIN" && src.requesterId !== currentUser.id;
      const clonedPhotos = src.photos
        .filter((p) => {
          if (!isCrossUserNonAdmin) return true;
          return (
            !p.imageUrl ||
            p.imageUrl.startsWith("/samples/") ||
            p.imageUrl.startsWith("/api/v1/campus-photos/")
          );
        })
        .map((p) => ({
          ...p,
          sceneTag: p.sceneTag ?? inferDefaultSceneTag(p.name),
        }));
      const skippedPrivatePhotos = src.photos.length - clonedPhotos.length;
      setPhotos(clonedPhotos);
      setSelectedFacts(dupSelectedFacts);
      if (src.clarifyAnswers && Object.keys(src.clarifyAnswers).length > 0) {
        setQaSelected(src.clarifyAnswers);
      }
      setProposals([]);
      setProposalsGenerated(false);
      setProposalsStale(false);
      setRestorableDraft(null);
      checkedDraftKeyRef.current = autoDraftKey;
      setDirty(true);
      window.history.replaceState(window.history.state, "", "/requests/new");
      showToast(
        skippedPrivatePhotos > 0
          ? `기존 요청 내용을 불러왔습니다. (타인이 업로드한 개인 사진 ${skippedPrivatePhotos}장은 보안상 제외되었습니다)`
          : "기존 요청 내용을 불러왔습니다. 날짜와 문구만 수정해 바로 제작할 수 있습니다.",
        {
          type: skippedPrivatePhotos > 0 ? "warning" : "success",
        },
      );
    };

    if (isMockMode) {
      const localSrc = requestsRef.current.find((r) => r.id === dupId);
      if (localSrc) {
        const raf = window.requestAnimationFrame(() => applySource(localSrc));
        return () => {
          cancelled = true;
          window.cancelAnimationFrame(raf);
        };
      }
      duplicateAppliedRef.current = true;
      showToast("복제할 원본 요청을 찾을 수 없습니다.", { type: "warning" });
      window.history.replaceState(window.history.state, "", "/requests/new");
      return;
    }

    (async () => {
      setLoadingDuplicate(true);
      try {
        const fetched = await refreshRequest(dupId, controller.signal);
        if (cancelled || !mountedRef.current) return;
        if (fetched) {
          applySource(fetched);
        } else {
          duplicateAppliedRef.current = true;
          showToast("복제할 원본 요청을 찾을 수 없습니다.", { type: "warning" });
          window.history.replaceState(window.history.state, "", "/requests/new");
        }
      } finally {
        if (mountedRef.current) setLoadingDuplicate(false);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [existing, currentUser, autoDraftKey, isMockMode, refreshRequest, policy, showToast]);

  // 복구 가능한 자동 임시저장본 확인 (신규 작성 및 수정 모드 모두 지원 — 키당 1회만 확인)
  useEffect(() => {
    if (checkedDraftKeyRef.current === autoDraftKey) return;
    if (
      !existing &&
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("duplicate")
    ) {
      checkedDraftKeyRef.current = autoDraftKey;
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      checkedDraftKeyRef.current = autoDraftKey;
      try {
        const raw = window.localStorage.getItem(autoDraftKey);
        if (!raw) return;
        const rawParsed = JSON.parse(raw) as Record<string, unknown> | null;
        if (!rawParsed || typeof rawParsed !== "object" || typeof rawParsed.title !== "string") {
          return;
        }
        const safeDuration: VideoDurationSec =
          rawParsed.durationSec === 10 ||
          rawParsed.durationSec === 15 ||
          rawParsed.durationSec === 20 ||
          rawParsed.durationSec === 25 ||
          rawParsed.durationSec === 30
            ? rawParsed.durationSec
            : 30;
        const parsed: NonNullable<typeof restorableDraft> = {
          ...(rawParsed as unknown as NonNullable<typeof restorableDraft>),
          title: rawParsed.title,
          dept:
            typeof rawParsed.dept === "string" && rawParsed.dept.trim()
              ? rawParsed.dept
              : (existing?.dept ?? currentUser?.dept ?? "충남도립대학교"),
          purpose: typeof rawParsed.purpose === "string" ? rawParsed.purpose : "",
          durationSec: safeDuration,
          resolution:
            rawParsed.resolution === "720p" || rawParsed.resolution === "1080p"
              ? rawParsed.resolution
              : undefined,
          aspectRatio:
            rawParsed.aspectRatio === "16:9" || rawParsed.aspectRatio === "9:16"
              ? rawParsed.aspectRatio
              : undefined,
          scriptMode: rawParsed.scriptMode === "MANUAL" ? "MANUAL" : "AI",
          scriptText: typeof rawParsed.scriptText === "string" ? rawParsed.scriptText : "",
          savedAt: typeof rawParsed.savedAt === "string" ? rawParsed.savedAt : "",
        };

        if (existing) {
          const initialSelectedPropId =
            existing.selectedProposalId ?? existing.proposals?.[0]?.id ?? "prop-a";
          const initialWatermark = policy.enforceAiWatermark ? true : existing.showAiWatermark;
          const initialEndingCard = Boolean(existing.includeEndingCard);
          const initialFacts = existing.selectedFacts?.length
            ? existing.selectedFacts
            : existing.documents.flatMap((d) => d.facts.slice(0, 2));
          const initialQa =
            existing.clarifyAnswers && Object.keys(existing.clarifyAnswers).length > 0
              ? existing.clarifyAnswers
              : isMockMode
                ? DEFAULT_MOCK_QA_SELECTED
                : {};
          const normalizePhotos = (list: RequestPhoto[]) =>
            list.map((p) => ({
              id: p.id,
              name: p.name,
              role: p.role,
              imageUrl: stripMediaSignatureQuery(p.imageUrl),
              sceneTag: p.sceneTag ?? "",
              description: p.description ?? "",
            }));

          const differsFromExisting =
            parsed.title !== existing.title ||
            parsed.dept !== existing.dept ||
            parsed.purpose !== existing.purpose ||
            parsed.durationSec !== existing.durationSec ||
            (parsed.resolution && parsed.resolution !== (existing.resolution ?? "720p")) ||
            (parsed.aspectRatio && parsed.aspectRatio !== (existing.aspectRatio ?? "16:9")) ||
            (parsed.bgmPreset && parsed.bgmPreset !== (existing.bgmPreset ?? "none")) ||
            parsed.scriptMode !== existing.scriptMode ||
            parsed.scriptText !== existing.scriptText ||
            (parsed.ttsVoice && parsed.ttsVoice !== existing.ttsVoice) ||
            (parsed.subtitleStyle && parsed.subtitleStyle !== existing.subtitleStyle) ||
            (parsed.tvcfTemplate && parsed.tvcfTemplate !== (existing.tvcfTemplate ?? "none")) ||
            (parsed.desiredPublishDate &&
              parsed.desiredPublishDate !== existing.desiredPublishDate) ||
            (typeof parsed.showAiWatermark === "boolean" &&
              parsed.showAiWatermark !== initialWatermark) ||
            (typeof parsed.includeEndingCard === "boolean" &&
              parsed.includeEndingCard !== initialEndingCard) ||
            (Array.isArray(parsed.documents) &&
              JSON.stringify(parsed.documents) !== JSON.stringify(existing.documents)) ||
            (Array.isArray(parsed.photos) &&
              JSON.stringify(normalizePhotos(parsed.photos)) !==
                JSON.stringify(normalizePhotos(existing.photos))) ||
            (typeof parsed.skippedLocalPhotoCount === "number" &&
              parsed.skippedLocalPhotoCount > 0) ||
            (Array.isArray(parsed.selectedFacts) &&
              JSON.stringify(parsed.selectedFacts) !== JSON.stringify(initialFacts)) ||
            (parsed.qaSelected &&
              typeof parsed.qaSelected === "object" &&
              JSON.stringify(parsed.qaSelected) !== JSON.stringify(initialQa)) ||
            (parsed.selectedPropId && parsed.selectedPropId !== initialSelectedPropId) ||
            (Array.isArray(parsed.proposals) &&
              JSON.stringify(parsed.proposals) !== JSON.stringify(existing.proposals));
          if (differsFromExisting) {
            setRestorableDraft(parsed);
          }
          return;
        }

        if (
          parsed.title.trim() ||
          parsed.purpose?.trim() ||
          parsed.scriptText?.trim() ||
          (Array.isArray(parsed.documents) && parsed.documents.length > 0) ||
          (Array.isArray(parsed.photos) && parsed.photos.length > 0)
        ) {
          setRestorableDraft(parsed);
        }
      } catch {
        // ignore
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [existing, autoDraftKey, isMockMode, policy.enforceAiWatermark, currentUser?.dept]);

  // 작성 중 자동 임시저장 (3초 유휴 시 자동 저장 — proposalsStale 보존 & 고아 photoId 제거)
  useEffect(() => {
    if (!dirty || submitting) return;
    const timer = window.setTimeout(() => {
      try {
        const savedAt = formatKstTimeOnly();
        // [WHY] 새로고침 후에는 브라우저 `blob:` ObjectURL이 만료되므로 저장 대상에서 제외하고
        // 누락 개수를 `skippedLocalPhotoCount`에 기록해 복구 시 사용자에게 재첨부를 안내합니다.
        const persistablePhotos: RequestPhoto[] = [];
        let skippedLocalPhotoCount = 0;
        for (const p of photos) {
          const safeImageUrl = p.imageUrl && !p.imageUrl.startsWith("blob:") ? p.imageUrl : undefined;
          const safeDataUrl = p.dataUrl && !p.dataUrl.startsWith("blob:") ? p.dataUrl : undefined;
          if (!safeImageUrl && !safeDataUrl && p.dataUrl?.startsWith("blob:")) {
            skippedLocalPhotoCount += 1;
            continue;
          }
          persistablePhotos.push({
            ...p,
            imageUrl: safeImageUrl,
            dataUrl: safeDataUrl,
          });
        }
        const validPhotoIds = new Set(persistablePhotos.map((p) => p.id));
        const persistableProposals = sanitizeProposalsPhotoRefs(proposals, validPhotoIds);
        window.localStorage.setItem(
          autoDraftKey,
          JSON.stringify({
            draftRequestId: draftRequestIdRef.current ?? draftRequestId,
            title,
            dept,
            purpose,
            durationSec,
            resolution,
            aspectRatio,
            bgmPreset,
            scriptMode,
            scriptText,
            ttsVoice,
            subtitleStyle,
            tvcfTemplate,
            colorLook,
            upscaleTo1080p,
            desiredPublishDate,
            showAiWatermark,
            includeEndingCard,
            documents,
            photos: persistablePhotos,
            skippedLocalPhotoCount,
            selectedFacts,
            qaSelected,
            proposals: persistableProposals,
            selectedPropId,
            proposalsGenerated,
            proposalsStale,
            step,
            savedAt,
          }),
        );
        setAutoSavedAt(savedAt);
      } catch {
        // ignore storage quota
      }
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [
    dirty,
    submitting,
    autoDraftKey,
    draftRequestId,
    title,
    dept,
    purpose,
    durationSec,
    resolution,
    aspectRatio,
    bgmPreset,
    scriptMode,
    scriptText,
    ttsVoice,
    subtitleStyle,
    tvcfTemplate,
    desiredPublishDate,
    showAiWatermark,
    includeEndingCard,
    documents,
    photos,
    selectedFacts,
    qaSelected,
    proposals,
    selectedPropId,
    proposalsGenerated,
    proposalsStale,
    step,
  ]);

  // 언마운트 전용 ObjectURL & 음성 · AI 코치 요청 정리 (dirty 토글 시 업로드한 blob: URL이 조기 해제되는 치명적 버그 원천 차단)
  useEffect(() => {
    mountedRef.current = true;
    const urlsRef = objectUrlsRef;
    return () => {
      mountedRef.current = false;
      coachAbortRef.current?.abort();
      proposalAbortRef.current?.abort();
      restoreAbortRef.current?.abort();
      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      urlsRef.current = [];
    };
  }, []);

  // 작성 중 이탈 보호: 탭 닫기 + <Link> 클릭 + Ctrl+K 프로그래밍 이동 + 브라우저 뒤로가기(popstate)
  const guardActive = dirty && !submitting && !savingDraft;
  useEffect(() => {
    if (!guardActive) {
      // 저장·이탈이 아닌 동일 페이지 내 clean 복귀 시 센티넬을 정리해 뒤로가기 1회 이탈 보장
      if (!dirty && !leavingPageRef.current && guardPushedRef.current) {
        guardPushedRef.current = false;
        if (window.history.state?.cnsuStudioGuard) {
          bypassPopstateRef.current = true;
          window.history.back();
          window.setTimeout(() => {
            bypassPopstateRef.current = false;
          }, 100);
        }
      }
      return;
    }
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onDocClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const rawHref = anchor.getAttribute("href");
      if (!rawHref || !rawHref.startsWith("/") || rawHref.startsWith("//") || rawHref === pathname) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      setPendingLeaveHref(rawHref);
      setLeaveConfirmOpen(true);
    };
    const onBeforeNavigate = (e: Event) => {
      const targetHref = (e as CustomEvent<{ href?: string }>).detail?.href;
      if (
        !targetHref ||
        !targetHref.startsWith("/") ||
        targetHref.startsWith("//") ||
        targetHref === pathname
      ) {
        return;
      }
      e.preventDefault();
      setPendingLeaveHref(targetHref);
      setLeaveConfirmOpen(true);
    };
    if (!window.history.state?.cnsuStudioGuard) {
      window.history.pushState(
        { ...(window.history.state ?? {}), cnsuStudioGuard: true },
        "",
        window.location.href,
      );
    }
    guardPushedRef.current = true;
    const onPopState = () => {
      if (bypassPopstateRef.current) return;
      window.history.pushState(
        { ...(window.history.state ?? {}), cnsuStudioGuard: true },
        "",
        window.location.href,
      );
      guardPushedRef.current = true;
      setPendingLeaveHref("__BACK__");
      setLeaveConfirmOpen(true);
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onDocClick, true);
    window.addEventListener(BEFORE_NAVIGATE_EVENT, onBeforeNavigate);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onDocClick, true);
      window.removeEventListener(BEFORE_NAVIGATE_EVENT, onBeforeNavigate);
      window.removeEventListener("popstate", onPopState);
    };
  }, [guardActive, dirty, pathname]);

  // 접근 권한 판정: 생성 권한 보유 + (신규 작성이거나 기존 요청의 편집 가능 상태/소유자)
  const canCreateRequest = hasRolePermission(currentUser?.role, "createRequest", policy);
  const hasAccess =
    currentUser &&
    canCreateRequest &&
    (!existing || canEditRequest(existing, currentUser, policy));

  /** 1단계 핵심 입력과 첨부 자료 변화를 감지하는 지문 문자열 (Step 2 재진입 시 코치 재진단 판단 기준) */
  const step2InputFingerprint = [
    title.trim(),
    dept,
    purpose.trim(),
    String(durationSec),
    aspectRatio,
    resolution,
    bgmPreset,
    subtitleStyle,
    scriptMode,
    scriptText.trim(),
    documents.map((d) => d.id).join(","),
    photos.map((p) => `${photoStableKey(p)}:${p.sceneTag ?? ""}:${p.description ?? ""}`).join(","),
  ].join("|");

  // Step 2 진입 시(실서버·Mock 모두) 10개 항목 프롬프트 코치 자동 진단 및 1단계 변경 재동기화
  // Step 2 머무는 중 사진 설명·태그 타이핑마다 /clarify가 재발사되어 IME·포커스가 끊기지 않도록 step 전환 시에만 자동 실행 (v2.24)
  useEffect(() => {
    const needsStep2Refresh =
      coachSlots.length === 0 || lastStep2FingerprintRef.current !== step2InputFingerprint;
    if (!hasAccess || step !== 2 || !needsStep2Refresh || clarifyInFlightRef.current) {
      return;
    }
    let cancelled = false;
    clarifyInFlightRef.current = true;
    coachAbortRef.current?.abort();
    const ctrl = new AbortController();
    coachAbortRef.current = ctrl;
    const seqRef = clarifyAutoFetchSeqRef;
    const seq = ++seqRef.current;
    (async () => {
      setClarifyError(null);
      setLoadingClarify(true);
      try {
        let targetId = draftRequestIdRef.current ?? existing?.id ?? 0;
        let targetDocIds = documents.map((d) => d.id);
        let latestPhotos = photosRef.current;
        if (!isMockMode && !targetId) {
          const ensured = await ensureServerDraftId();
          if (cancelled || ctrl.signal.aborted || !mountedRef.current || seqRef.current !== seq) return;
          if (!ensured) {
            setClarifyError("초안 준비 중 오류가 발생해 AI 질문을 불러오지 못했습니다. 다시 시도해 주세요.");
            return;
          }
          targetId = ensured.id;
          targetDocIds = ensured.documents.map((d) => d.id);
          latestPhotos = photosRef.current.length > 0 ? photosRef.current : ensured.photos;
        }
        const initialSlots: Record<string, string> = {};
        for (const [k, vals] of Object.entries(sanitizeClarifyAnswersForApi(qaSelected))) {
          if (k === "formatAndBgm" || k === "safetyAndCompliance") continue;
          if (vals.length > 0) initialSlots[k] = vals.join(", ");
        }
        const safeDraftPrompt =
          scriptMode === "MANUAL"
            ? normalizeScriptText(scriptText).trim().slice(0, 2000)
            : purpose.trim();
        const res = await fetchClarifyQuestions(
          targetId,
          {
            title: title.trim() || "작성 중인 입시 홍보영상",
            dept,
            purpose: purpose.trim(),
            durationSec,
            documentIds: targetDocIds,
            draftPrompt: safeDraftPrompt,
            aspectRatio,
            resolution,
            bgmPreset,
            subtitleStyle,
            photoCount: latestPhotos.length,
            currentSlots: sanitizeCurrentSlotsForApi(initialSlots),
            conversation: sanitizeConversationForApi(interviewTurnsRef.current),
            photos: toApiPhotos(latestPhotos),
          },
          ctrl.signal,
        );
        if (cancelled || ctrl.signal.aborted || !mountedRef.current || seqRef.current !== seq) return;
        if (!res.ok) {
          if (!res.aborted) {
            setClarifyError(res.error);
            showToast(res.error, { type: "error" });
          }
          return;
        }
        setClarifyError(null);
        step2AutoFetchedRef.current = true;
        lastStep2FingerprintRef.current = step2InputFingerprint;
        applyCoachResponse(res.data, true);
        if (
          !isMockMode &&
          targetId > 0 &&
          latestPhotos.some((p) => !p.id.startsWith(`ph-${targetId}-`))
        ) {
          const refreshed = await refreshRequest(targetId, ctrl.signal);
          if (!cancelled && !ctrl.signal.aborted && mountedRef.current && refreshed?.photos) {
            mergeCanonicalServerPhotos(refreshed.photos);
          }
        }
      } finally {
        if (seqRef.current === seq) {
          clarifyInFlightRef.current = false;
          if (mountedRef.current) setLoadingClarify(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      ctrl.abort();
      if (seqRef.current === seq) {
        clarifyInFlightRef.current = false;
        if (mountedRef.current) setLoadingClarify(false);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasAccess, isMockMode, step, clarifyRetrySeq]);

  // 훅 규칙(rules-of-hooks) 준수: 권한 조기 반환 이전에 모든 파생 메모·초기 날짜 상태를 선언
  const [todayKst] = useState(() => getTodayKstStr());
  const photosById = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);
  const allDocFacts = useMemo(
    () => Array.from(new Set([...documents.flatMap((d) => d.facts), ...extraExtractedFacts])),
    [documents, extraExtractedFacts],
  );
  const activeProposal = useMemo(
    () => proposals.find((p) => p.id === selectedPropId) ?? proposals[0],
    [proposals, selectedPropId],
  );
  const limits = SCRIPT_CHAR_LIMITS[durationSec];
  const {
    activeProposalTotalChars,
    activeProposalEstSec,
    activeProposalOverLimit,
    emptyCutIndex,
    hasEmptyCut,
  } = useMemo(() => {
    const totalChars = activeProposal
      ? activeProposal.scenes.reduce((sum, sc) => sum + countSpeechChars(sc.narrationKo), 0)
      : 0;
    const emptyIdx = activeProposal
      ? activeProposal.scenes.findIndex((sc) => countSpeechChars(sc.narrationKo) === 0)
      : -1;
    return {
      activeProposalTotalChars: totalChars,
      activeProposalEstSec: +(totalChars / SCRIPT_CHARS_PER_SEC).toFixed(1),
      activeProposalOverLimit: totalChars > limits.hardMax,
      emptyCutIndex: emptyIdx,
      hasEmptyCut: emptyIdx >= 0,
    };
  }, [activeProposal, limits.hardMax]);
  const { incompleteSlots, completedSlots, liveCoachScore, liveCoachReady } = useMemo(() => {
    const incomplete = coachSlots.filter((s) => !s.filled);
    const completed = coachSlots.filter((s) => s.filled);
    const computedScore =
      coachSlots.length > 0
        ? Math.round((completed.length / coachSlots.length) * 100)
        : coachScore;
    const computedReady =
      coachSlots.length > 0 ? incomplete.every((s) => !s.required) : coachReady;
    return {
      incompleteSlots: incomplete,
      completedSlots: completed,
      liveCoachScore: computedScore,
      liveCoachReady: computedReady,
    };
  }, [coachSlots, coachScore, coachReady]);
  const pendingChipCount = useMemo(
    () =>
      clarifyQuestions.reduce((acc, q) => acc + ((qaSelected[q.id]?.length ?? 0) > 0 ? 1 : 0), 0),
    [clarifyQuestions, qaSelected],
  );

  // v6.1 React Rules of Hooks 준수: 모든 Hook(useEffect/useRef)은 조기 return 이전에 무조건 선언
  const auditingProposalRef = useRef(false);
  const boostingProposalRef = useRef(false);
  const loadingDeptPhotosRef = useRef(false);

  // v5.0: 선택된 학과의 스토리텔링 DNA(고3 공감 훅·공식 팩트·진로)를 백그라운드 로드
  useEffect(() => {
    if (!hasAccess || isMockMode || !dept) return;
    const ctrl = new AbortController();
    getDepartmentDnaApi(dept, ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) setDeptDna(res);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setDeptDna(null);
      });
    return () => ctrl.abort();
  }, [hasAccess, dept, isMockMode]);

  // 접근 불가(권한 없음 또는 이미 제작·검수·배포 단계) 시 안내 화면 및 상태별 구제(Rescue) 링크 렌더링
  if (!hasAccess && !submitting) {
    const canViewExisting = Boolean(
      existing && currentUser && canViewRequest(existing, currentUser, policy),
    );
    const smartTarget =
      canViewExisting && existing && currentUser
        ? getSmartRequestRoute(existing, currentUser.role, policy, currentUser.id)
        : null;
    const showRescueCta = Boolean(
      smartTarget && existing && !smartTarget.startsWith(`/requests/${existing.id}/edit`),
    );
    const rescueLabel = smartTarget?.endsWith("/review")
      ? "검수실 · 완성 영상 보기"
      : smartTarget?.endsWith("/progress")
        ? "진행 현황 보기"
        : "요청 상세 보기";

    return (
      <div className="min-h-screen bg-[#F6F8FA] px-6 py-20">
        <div className="surface-panel mx-auto max-w-md space-y-4 p-10 text-center">
          <h1 className="text-lg font-bold text-[#111827]">
            {showRescueCta ? "이미 제작·검수가 진행 중인 요청입니다" : "접근 권한이 없습니다"}
          </h1>
          <p className="text-sm text-[#4B5563]">
            {!canCreateRequest
              ? "현재 역할에는 영상 제작·수정 권한이 없습니다."
              : showRescueCta
                ? "이 요청은 현재 편집할 수 없는 단계입니다. 아래 버튼으로 진행 현황이나 완성 영상을 바로 확인해 보세요."
                : "이 요청을 수정할 권한이 없거나 이미 제작·배포가 진행된 상태입니다."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {showRescueCta && smartTarget && (
              <Link
                href={smartTarget}
                className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
              >
                {rescueLabel}
              </Link>
            )}
            <Link
              href="/requests"
              className={
                showRescueCta
                  ? "inline-flex h-10 items-center rounded-lg border hairline-strong bg-white px-5 text-sm font-semibold text-[#111827] hover:bg-[#F8FAFC]"
                  : "inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
              }
            >
              제작 현황으로 이동
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 4. 초안 관리 · 시나리오 프리셋 · 서버 DRAFT ID 직렬 확보
  // ============================================================================

  /** 현재 계정·요청 키의 `localStorage` 자동 임시저장본 및 복구 배너 상태를 비움 */
  const clearAutoDraft = () => {
    try {
      window.localStorage.removeItem(autoDraftKey);
    } catch {
      // ignore
    }
    setRestorableDraft(null);
  };

  /**
   * 폼 수정 표시(`dirty = true`) 및 유효성 경고 초기화.
   * - `affectsProposals = true`(기본): 제목·대본·길이·비율·사진/문서 등 대본·장면 구성에 영향을 주는 변경 시
   *   이미 생성된 3단계 시안을 `stale`로 표시해 재생성 배너를 노출합니다.
   * - `affectsProposals = false`: 화질·BGM·목소리·자막·배포일·엔딩카드 등 렌더링 옵션만 바꿀 때는
   *   기존 3안 시안을 무효화하지 않습니다.
   */
  const markDirty = (affectsProposals = true) => {
    if (!dirty) setDirty(true);
    if (affectsProposals && proposalsGenerated) setProposalsStale(true);
    if (validationError) setValidationError(null);
  };

  /** 공식 사진함에서 전 학과 공통 '캠퍼스 전경' 사진(최대 잔여 슬롯만큼)을 원클릭으로 추가 */
  const addCampusAerialPhotos = () => {
    if (studioBusy) return;
    const aerialItems = CAMPUS_PHOTO_LIBRARY.filter(
      (item) => item.official && item.sceneTag === "CAMPUS_AERIAL",
    );
    const existingUrls = new Set(photos.map((p) => p.imageUrl).filter(Boolean));
    const availableSlots = Math.max(0, 6 - photos.length);
    const toAdd = aerialItems
      .filter((item) => !existingUrls.has(item.imageUrl))
      .slice(0, availableSlots);
    if (toAdd.length === 0) {
      showToast("캠퍼스 전경 사진이 이미 모두 담겨 있거나 최대 6장에 도달했습니다.");
      return;
    }
    const nextPhotos: RequestPhoto[] = [
      ...photos,
      ...toAdd.map((item, i) => ({
        id: `ph-aerial-${Date.now()}-${i}`,
        name: item.name,
        color: item.color,
        imageUrl: item.imageUrl,
        role: "I2V_REF" as RequestPhoto["role"],
        sceneTag: item.sceneTag,
        description: item.description,
      })),
    ];
    setPhotos(nextPhotos);
    markDirty();
    showToast(`충남도립대 캠퍼스 전경 ${toAdd.length}장을 담았습니다.`, { type: "success" });
  };

  /** v6.1 레거시 'warm_piano' 등 비유효 BGM 코드를 안전하게 정규화 */
  const normalizeBgmPresetCode = (raw?: string | null): BgmPresetCode => {
    if (!raw) return "none";
    const lower = raw.trim().toLowerCase();
    if (lower === "warm_piano" || lower === "acoustic_calm") return "acoustic_calm";
    if (lower === "campus_bright") return "campus_bright";
    if (lower === "trendy_beat") return "trendy_beat";
    return "none";
  };

  /** v5.0: 선택한 학과의 공식 DSLR 화보 3장 + 캠퍼스 항공 1장을 1클릭 자동 매칭 */
  const handleAutoFillDeptPhotos = async (targetDept = dept, replacePresetOnly = false) => {
    if (loadingDeptPhotosRef.current || loadingDeptPhotos) return;
    if (isMockMode) {
      addCampusAerialPhotos();
      return;
    }
    loadingDeptPhotosRef.current = true;
    setLoadingDeptPhotos(true);
    try {
      const res = await getRecommendedCampusPhotosApi(targetDept || "충남도립대학교", 4);
      if (!mountedRef.current) return;
      if (!res.items || res.items.length === 0) {
        addCampusAerialPhotos();
        return;
      }
      const mapped: RequestPhoto[] = res.items.slice(0, 6).map((asset, idx) => ({
        id: `ph-preset-${Date.now()}-${idx}`,
        name: asset.title.endsWith(".jpg") ? asset.title : `${asset.title}.jpg`,
        color: PHOTO_COLORS[idx % PHOTO_COLORS.length],
        imageUrl: asset.imageUrl,
        role: "I2V_REF" as RequestPhoto["role"],
        sceneTag: (asset.sceneTag as PhotoSceneTag) || "CLASSROOM_LAB",
        description: asset.description || asset.title,
      }));
      setPhotos((prev) => {
        if (replacePresetOnly || prev.length === 0 || prev.every((ph) => ph.id.startsWith("ph-preset-"))) {
          return mapped;
        }
        const existingUrls = new Set(prev.map((p) => p.imageUrl));
        const toAppend = mapped.filter((m) => !existingUrls.has(m.imageUrl));
        return [...prev, ...toAppend].slice(0, 6);
      });
      markDirty();
      showToast(res.notice || `${res.deptName} 공식 추천 화보 ${mapped.length}장을 담았습니다.`, {
        type: res.fallbackUsed ? "warning" : "success",
      });
    } catch {
      if (mountedRef.current) addCampusAerialPhotos();
    } finally {
      loadingDeptPhotosRef.current = false;
      if (mountedRef.current) setLoadingDeptPhotos(false);
    }
  };

  /** v5.0: 14개 학과 DNA로 제목·핵심내용·공식 화보를 한 번에 채우기 */
  const applyDepartmentDnaKickstart = () => {
    if (!deptDna) return;
    setTitle(deptDna.suggestedTitle);
    setPurpose(deptDna.suggestedPurpose);
    setScriptText(deptDna.suggestedScript);
    setDurationSec(20);
    markDirty();
    if (photos.length === 0) {
      void handleAutoFillDeptPhotos(deptDna.deptName, true);
    }
    showToast(`${deptDna.deptName} 스토리 DNA(공감 훅·공식 팩트·진로)를 적용했습니다!`, {
      type: "success",
    });
  };

  /** 선택한 시나리오 프리셋의 제목·학과·목적·길이·대본·V16 스튜디오 번들·공식 DSLR을 폼에 즉시 반영 */
  const applyPresetImmediately = (idx: number) => {
    const p = activePresets[idx];
    if (!p) return;
    setTitle(p.title);
    setDept(p.dept);
    setPurpose(p.purpose);
    setDurationSec(p.durationSec);
    if (p.tvcfTemplate) setTvcfTemplate(p.tvcfTemplate);
    if (p.subtitleStyle) setSubtitleStyle(normalizeSubtitleStyleCode(p.subtitleStyle));
    if (p.aspectRatio) setAspectRatio(p.aspectRatio);
    if (p.bgmPreset) setBgmPreset(normalizeBgmPresetCode(p.bgmPreset));
    if (p.colorLook) setColorLook(p.colorLook);
    // AI 모드에서는 이전 프리셋의 대본이 숨겨져 남지 않도록 항상 현재 프리셋 대본으로 동기화
    if (scriptMode === "MANUAL" || scriptMode === "AI") {
      setScriptText(p.scriptText ?? "");
    }
    const presetPhotos = p.photos ?? [];
    const canReplacePhotos =
      photos.length === 0 || photos.every((ph) => ph.id.startsWith("ph-preset-"));
    let loadedPhotoCount = 0;
    let fetchingOfficialDeptPhotos = false;
    if (canReplacePhotos) {
      if (presetPhotos.length > 0) {
        const mapped = presetPhotos.slice(0, 6).map((item, i) => ({
          id: `ph-preset-${Date.now()}-${i}`,
          name: item.name,
          color: item.color || "#1B365D",
          imageUrl: item.imageUrl,
          role: "I2V_REF" as RequestPhoto["role"],
          sceneTag: item.sceneTag,
          description: item.description,
        }));
        setPhotos(mapped);
        loadedPhotoCount = mapped.length;
      } else if (p.autoOfficialPhotos) {
        // v5.0: V15/V16 공모전·학과 프리셋 클릭 시 해당 학과 공식 DSLR 화보 3장 + 캠퍼스 항공 1장 자동 매칭!
        fetchingOfficialDeptPhotos = true;
        void handleAutoFillDeptPhotos(p.dept, true);
      } else if (photos.length > 0) {
        // 직전 프리셋에서 자동으로 채워졌던 사진만 비우고, 사용자가 직접 올린 사진은 유지
        setPhotos([]);
      }
    }
    setQaSelected((prev) => {
      const next = { ...prev };
      if (p.voicePreset) {
        next.voiceAndDialogueStyle = [p.voicePreset];
      } else {
        delete next.voiceAndDialogueStyle;
      }
      if (p.charPreset) {
        next.charactersAndOutfit = [p.charPreset];
      } else {
        delete next.charactersAndOutfit;
      }
      return next;
    });
    // 프리셋 전환 시 이전 주제의 2단계 AI 질문 대화가 섞이지 않도록 초기화
    setInterviewTurns([]);
    setCoachSlots([]);
    setCoachReady(false);
    setCoachMessage("");
    setActivePresetIdx(idx);
    setDirty(true);
    if (proposalsGenerated) setProposalsStale(true);
    setValidationError(null);
    if (!fetchingOfficialDeptPhotos) {
      showToast(
        loadedPhotoCount > 0
          ? `‘${p.label}’ 템플릿과 맞춤 사진 ${loadedPhotoCount}장을 불러왔습니다.`
          : presetPhotos.length > 0 && !canReplacePhotos
            ? `‘${p.label}’ 템플릿을 불러왔습니다. (직접 올린 사진 유지)`
            : `‘${p.label}’ 템플릿을 불러왔습니다.`,
        { type: "success" },
      );
    }
  };

  /** 시나리오 프리셋 클릭 핸들러: 사용자가 직접 수정한 내용이 있을 때만 덮어쓰기 확인창 표시 */
  const requestPreset = (idx: number) => {
    const p = activePresets[idx];
    if (!p) return;
    const hasTyped = Boolean(
      title.trim() || purpose.trim() || (scriptMode === "MANUAL" && scriptText.trim()),
    );
    const currentApplied = activePresetIdx !== null ? activePresets[activePresetIdx] : null;
    const matchesActivePreset = Boolean(
      currentApplied &&
        title === currentApplied.title &&
        dept === currentApplied.dept &&
        purpose === currentApplied.purpose &&
        durationSec === currentApplied.durationSec &&
        (scriptMode !== "MANUAL" || scriptText === (currentApplied.scriptText ?? "")),
    );

    if (hasTyped && !matchesActivePreset) {
      setPendingPresetIdx(idx);
      return;
    }
    applyPresetImmediately(idx);
  };

  /**
   * [WHY: `ensureServerDraftId` + `draftPromiseRef` 직렬화]
   * 실서버 모드에서 문서 업로드 · 2단계 코치(`/clarify`) · 3단계 시안 생성 API는 모두 서버 DB의
   * `requestId`를 경로 파라미터로 요구합니다.
   * 아직 서버에 저장되지 않은 신규 작성 건이라면 최초 1회 `DRAFT`를 생성해 ID를 확보하며,
   * 동시 호출이 들어와도 `draftPromiseRef`에 걸린 동일 Promise를 재사용해 중복 DRAFT 생성을 원천 차단합니다.
   */
  const ensureServerDraftId = async (): Promise<EnsuredDraft | null> => {
    if (isMockMode) {
      return {
        id: draftRequestIdRef.current ?? 0,
        documents,
        photos,
        proposals,
      };
    }
    if (draftRequestIdRef.current) {
      return {
        id: draftRequestIdRef.current,
        documents,
        photos,
        proposals,
      };
    }
    if (draftPromiseRef.current) return draftPromiseRef.current;

    const maxCutsForDraft = getCutCountForDuration(durationSec);
    const hasIncompatibleProposals = proposals.some((p) => p.scenes.length !== maxCutsForDraft);
    const safeDraftProposals = hasIncompatibleProposals ? [] : proposals;
    const sentPhotosSnapshot = photosRef.current;

    const promise: Promise<EnsuredDraft | null> = (async () => {
      try {
        const res = await createOrUpdateRequest({
          title: title.trim() || "작성 중인 입시 홍보영상",
          dept,
          purpose,
          durationSec,
          resolution,
          aspectRatio,
          bgmPreset,
          scriptMode,
          scriptText: scriptMode === "MANUAL" ? normalizeScriptText(scriptText).slice(0, 2000) : "",
          ttsVoice,
          subtitleStyle,
          tvcfTemplate,
          motionSpec: { ...(existing?.motionSpec ?? {}), colorLook, upscaleTo1080p },
          showAiWatermark: policy.enforceAiWatermark ? true : showAiWatermark,
          includeEndingCard,
          desiredPublishDate: DATE_RE.test(desiredPublishDate)
            ? desiredPublishDate
            : defaultPublishDate(),
          documents,
          photos: sentPhotosSnapshot,
          proposals: safeDraftProposals,
          selectedProposalId: null,
          clarifyAnswers: sanitizeClarifyAnswersForApi(qaSelected),
          selectedFacts: sanitizeSelectedFactsForApi(selectedFacts),
          status: "DRAFT",
        });
        if (!res.ok) {
          showToast(res.error, { type: "error" });
          return null;
        }
        draftRequestIdRef.current = res.item.id;
        setDraftRequestId(res.item.id);
        const syncedDocs = res.item.documents.length > 0 ? res.item.documents : documents;
        if (res.item.documents.length > 0) {
          setDocuments(res.item.documents);
        }
        const syncedPhotos =
          res.item.photos.length > 0
            ? mergeCanonicalServerPhotos(res.item.photos, sentPhotosSnapshot)
            : photosRef.current;
        const syncedProposals =
          !hasIncompatibleProposals && res.item.proposals.length > 0
            ? res.item.proposals
            : safeDraftProposals;
        if (hasIncompatibleProposals) {
          setProposals([]);
          setProposalsGenerated(false);
          setProposalsStale(false);
        } else if (res.item.proposals.length > 0) {
          setProposals(res.item.proposals);
          if (!res.item.proposals.some((p) => p.id === selectedPropId)) {
            setSelectedPropId(res.item.proposals[0].id);
          }
        }
        return {
          id: res.item.id,
          documents: syncedDocs,
          photos: syncedPhotos,
          proposals: syncedProposals,
        };
      } finally {
        draftPromiseRef.current = null;
      }
    })();

    draftPromiseRef.current = promise;
    return promise;
  };

  // ============================================================================
  // 5. 참고 문서 및 학교 사진 업로드 · 드래그앤드롭 · 순서/메타 관리
  // ============================================================================

  /**
   * 참고 문서(PDF·DOCX·HWP·HWPX·TXT·MD, 최대 3건 · 파일당 15MB) 업로드 및 핵심 팩트 추출.
   * - 실서버 모드에서는 업로드 전 `ensureServerDraftId()`로 요청 ID를 확보한 뒤 순차 전송합니다.
   * - 추출된 핵심 팩트는 `selectedFacts`와 `seenServerFactsRef`에 자동 등록되어 2단계에 반영됩니다.
   */
  const handleDocFiles = async (files: FileList | null) => {
    if (
      !files ||
      files.length === 0 ||
      uploadingDocRef.current ||
      deletingDocRef.current ||
      savingDraftRef.current ||
      submittingRef.current ||
      generatingProposalsRef.current ||
      clarifyInFlightRef.current ||
      loadingDuplicate
    ) {
      return;
    }
    setFileError(null);
    const validFiles: File[] = [];
    const seenNames = new Set(documentsRef.current.map((d) => d.name.toLowerCase()));

    for (const f of Array.from(files)) {
      if (documentsRef.current.length + validFiles.length >= 3) {
        setFileError("참고 문서는 최대 3개까지 올릴 수 있습니다.");
        break;
      }
      const safeName = sanitizeFileName(f.name, "document");
      const ext = extractFileExt(safeName);
      if (!ext || !ALLOWED_DOC_EXTS.includes(ext)) {
        setFileError("PDF · DOCX · HWP · HWPX · TXT 파일만 지원합니다.");
        continue;
      }
      if (f.size === 0) {
        setFileError("빈 파일(0바이트)은 첨부할 수 없습니다.");
        continue;
      }
      if (f.size > 15 * 1024 * 1024) {
        setFileError("문서는 파일당 15MB 이하만 가능합니다.");
        continue;
      }
      if (seenNames.has(safeName.toLowerCase())) {
        setFileError(`이미 첨부된 문서입니다: ${safeName}`);
        continue;
      }
      seenNames.add(safeName.toLowerCase());
      validFiles.push(f);
    }

    if (validFiles.length === 0) return;

    uploadingDocRef.current = true;
    setUploadingDoc(true);
    try {
      const ensured = await ensureServerDraftId();
      if (!mountedRef.current || !ensured) return;
      const serverReqId = ensured.id;

      const uploaded: RequestDocument[] = [];
      for (const f of validFiles) {
        const res = await uploadDocument(serverReqId, f);
        if (!mountedRef.current) return;
        if (!res.ok) {
          setFileError(res.error);
          continue;
        }
        uploaded.push({ ...res.doc, name: sanitizeFileName(res.doc.name, "document") });
      }

      if (mountedRef.current && uploaded.length > 0) {
        const remainingSlots = Math.max(0, 3 - documentsRef.current.length);
        const kept = uploaded.slice(0, remainingSlots);
        if (kept.length === 0) {
          showToast("참고 문서는 최대 3개까지 올릴 수 있습니다.", { type: "warning" });
          return;
        }
        const newFacts = kept.flatMap((d) => d.facts);
        newFacts.forEach((fact) => seenServerFactsRef.current.add(fact));
        setDocuments((prev) => [...prev, ...kept].slice(0, 3));
        setSelectedFacts((prev) => Array.from(new Set([...prev, ...newFacts])));
        markDirty();
        showToast(`참고 문서 ${kept.length}건에서 핵심 정보를 추출했습니다.`, {
          type: "success",
        });
      }
    } finally {
      uploadingDocRef.current = false;
      if (mountedRef.current) setUploadingDoc(false);
    }
  };

  /**
   * 내 PC 학교 사진 업로드 (JPG·PNG·WebP, 최대 6장 · 장당 10MB).
   * - [보안] 초상권·사용 동의 체크(`photoConsentConfirmed`) 없이는 업로드를 차단합니다.
   * - 로컬 Mock 모드: `URL.createObjectURL`로 미리보기 생성 (언마운트 시 `objectUrlsRef` 일괄 revoke).
   * - 실서버 모드: `POST /uploads/presign` → 스토리지 업로드(서버 측 EXIF 위치정보 자동 삭제).
   * - 동시 선택으로 최대 6장을 초과한 잔여 `blob:` URL은 메모리 누수를 막기 위해 즉시 해제합니다.
   */
  const handlePhotoFiles = async (files: FileList | null) => {
    if (
      !files ||
      files.length === 0 ||
      uploadingPhotoRef.current ||
      savingDraftRef.current ||
      submittingRef.current ||
      generatingProposalsRef.current ||
      clarifyInFlightRef.current ||
      loadingDuplicate
    ) {
      return;
    }
    if (!photoConsentConfirmed) {
      setFileError("개인 사진 업로드 전 '초상권 동의 완료' 확인란에 체크해 주세요.");
      return;
    }
    setFileError(null);
    const validFiles: File[] = [];
    const seenNames = new Set(photosRef.current.map((p) => p.name.toLowerCase()));

    for (const f of Array.from(files)) {
      if (photosRef.current.length + validFiles.length >= 6) {
        setFileError("사진은 최대 6장까지 올릴 수 있습니다.");
        break;
      }
      const safeName = sanitizeFileName(f.name, "photo.jpg");
      const ext = extractFileExt(safeName);
      const mimeValid = f.type
        ? ALLOWED_PHOTO_MIMES.includes(f.type)
        : Boolean(ext && ALLOWED_PHOTO_EXTS.includes(ext));
      if (!mimeValid || !ext || !ALLOWED_PHOTO_EXTS.includes(ext)) {
        setFileError("JPG · PNG · WebP 이미지 파일만 첨부할 수 있습니다.");
        continue;
      }
      if (f.size === 0) {
        setFileError("빈 이미지 파일(0바이트)은 첨부할 수 없습니다.");
        continue;
      }
      if (f.size > 10 * 1024 * 1024) {
        setFileError("사진은 장당 10MB 이하만 가능합니다.");
        continue;
      }
      if (seenNames.has(safeName.toLowerCase())) {
        setFileError(`이미 추가된 사진입니다: ${safeName}`);
        continue;
      }
      seenNames.add(safeName.toLowerCase());
      validFiles.push(f);
    }

    if (validFiles.length === 0) return;

    uploadingPhotoRef.current = true;
    setUploadingPhoto(true);
    try {
      const added: RequestPhoto[] = [];
      for (const f of validFiles) {
        const res = await uploadPhoto(f, photoConsentConfirmed);
        if (!res.ok) {
          if (mountedRef.current) setFileError(res.error);
          continue;
        }
        if (res.publicUrl.startsWith("blob:")) {
          if (!mountedRef.current) {
            URL.revokeObjectURL(res.publicUrl);
            continue;
          }
          objectUrlsRef.current.push(res.publicUrl);
        }
        const safeUploadedName = sanitizeFileName(f.name, "photo.jpg");
        added.push({
          id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: safeUploadedName,
          color: PHOTO_COLORS[(photosRef.current.length + added.length) % PHOTO_COLORS.length],
          ...(res.publicUrl.startsWith("blob:")
            ? { dataUrl: res.publicUrl }
            : { imageUrl: res.publicUrl }),
          role: "I2V_REF",
          sceneTag: inferDefaultSceneTag(safeUploadedName),
          description: "",
        });
      }

      if (mountedRef.current && added.length > 0) {
        const remainingSlots = Math.max(0, 6 - photosRef.current.length);
        const kept = added.slice(0, remainingSlots);
        const overflow = added.slice(remainingSlots);
        for (const extra of overflow) {
          if (extra.dataUrl?.startsWith("blob:")) {
            URL.revokeObjectURL(extra.dataUrl);
            objectUrlsRef.current = objectUrlsRef.current.filter((u) => u !== extra.dataUrl);
          }
        }
        if (kept.length === 0) {
          showToast("사진은 최대 6장까지 등록할 수 있습니다.", { type: "warning" });
          return;
        }
        setPhotos((prev) => [...prev, ...kept].slice(0, 6));
        markDirty();
        showToast(
          overflow.length > 0
            ? `사진 ${kept.length}장을 추가했습니다. (최대 6장 초과분 ${overflow.length}장은 제외됨)`
            : `사진 ${kept.length}장을 추가했습니다.`,
          { type: "success" },
        );
      }
    } finally {
      uploadingPhotoRef.current = false;
      if (mountedRef.current) setUploadingPhoto(false);
    }
  };

  /** 참고 문서 영역 드롭 이벤트 처리 */
  const handleDocDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDocDragging(false);
    if (studioBusy) return;
    void handleDocFiles(e.dataTransfer.files);
  };

  /** 사진 영역 드롭 이벤트 처리 */
  const handlePhotoDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setPhotoDragging(false);
    if (studioBusy) return;
    void handlePhotoFiles(e.dataTransfer.files);
  };

  /** 충남도립대 공식 사진함 v2(www.cnsu.ac.kr 동기화 자산) 모달에서 공식 사진을 토글(추가/해제) */
  const handleSelectOfficialAsset = (asset: CampusMediaAsset) => {
    const existingPhoto = photos.find(
      (p) => p.imageUrl === asset.imageUrl || p.name === asset.title,
    );
    if (existingPhoto) {
      setPhotos((prev) => prev.filter((p) => p.id !== existingPhoto.id));
      markDirty();
      showToast(`‘${asset.title}’ 공식 사진을 제외했습니다.`, { type: "default" });
      return;
    }
    if (photos.length >= 6) {
      showToast("사진은 최대 6장까지 등록할 수 있습니다.", { type: "warning" });
      return;
    }
    setPhotos((prev) => [
      ...prev,
      {
        id: `ph-${Date.now()}-${asset.id}`,
        name: asset.title,
        color: "#1B365D",
        imageUrl: asset.imageUrl,
        role: "I2V_REF",
        sceneTag: asset.sceneTag,
        description: asset.description || `${asset.deptName} 공식 사진 — ${asset.title}`,
      },
    ]);
    markDirty();
    showToast(`‘${asset.title}’ 공식 사진을 추가했습니다.`, { type: "success" });
  };

  /** 특정 사진의 장면 역할 태그(`sceneTag`) 또는 한 줄 설명(`description`)을 수정 */
  const updatePhotoMeta = (
    photoId: string,
    patch: Partial<Pick<RequestPhoto, "sceneTag" | "description">>,
  ) => {
    setPhotos((prev) => prev.map((item) => (item.id === photoId ? { ...item, ...patch } : item)));
    markDirty();
  };

  /** 사진 순서를 앞(-1) 또는 뒤(+1)로 이동 (1번 사진이 우측 실시간 미리보기의 대표 배경이 됨) */
  const movePhoto = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= photos.length) return;
    setPhotos((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
    markDirty();
  };

  /** 사진 삭제: 로컬 `blob:` URL 해제와 함께 3단계 시안 장면의 고아 사진 참조까지 일괄 정리 */
  const removePhoto = (p: RequestPhoto) => {
    if (p.dataUrl?.startsWith("blob:")) {
      URL.revokeObjectURL(p.dataUrl);
      objectUrlsRef.current = objectUrlsRef.current.filter((u) => u !== p.dataUrl);
    }
    const removedKey = stripMediaSignatureQuery(p.imageUrl);
    setPhotos((prev) => prev.filter((item) => item.id !== p.id));
    // 삭제된 사진을 참조 중인 시안 장면의 photoId와 imageUrl을 함께 초기화하여 고아 참조·잔류 썸네일 차단 (v2.24)
    setProposals((prev) =>
      prev.map((pr) => ({
        ...pr,
        scenes: pr.scenes.map((sc) => {
          const matchesId = sc.photoId === p.id;
          const matchesUrl =
            Boolean(removedKey) && stripMediaSignatureQuery(sc.imageUrl) === removedKey;
          return matchesId || matchesUrl ? { ...sc, photoId: null, imageUrl: undefined } : sc;
        }),
      })),
    );
    markDirty();
  };

  // ============================================================================
  // 6. 파생 계산(글자수 · 예상 비용 · 상한 검증 · 제출 차단 사유) 및 1단계 유효성 검증
  // ============================================================================

  const cutCount = getCutCountForDuration(durationSec);
  const normalizedScriptText = normalizeScriptText(scriptText);
  const charLen = countSpeechChars(normalizedScriptText);
  const estSec = estimateSpeechSec(normalizedScriptText);
  // 1·2단계 AI 코치 및 3안 대본 시안 기획 비용은 무료($0), 최종 영상 렌더링만 길이·화질 단가 적용
  const estProposalCost = 0;
  const estVideoCost = calcVideoClipsCostUsd(durationSec, resolution);
  const estTotalCost = +(estProposalCost + estVideoCost).toFixed(2);
  /** 영상 길이를 변경해 현재 시안의 컷 수가 목표 컷 수(`durationSec / 5`)와 어긋났는지 여부 */
  const proposalSceneCountMismatch = Boolean(
    activeProposal && activeProposal.scenes.length !== cutCount,
  );
  const liveStoreReq = draftRequestId ? requests.find((r) => r.id === draftRequestId) : undefined;
  /** 반려 후 재제작 등 이미 지출된 누적 비용 (건당 상한 계산 시 신규 예상 비용과 합산) */
  const existingAccumulatedCost = liveStoreReq?.totalCostUsd ?? existing?.totalCostUsd ?? 0;
  // 이미 유효한 시안이 생성되어 있고 수정으로 무효화되지 않았다면 시안 기획비($0.01)를 중복 합산하지 않음
  const estPendingAddCost =
    proposalsGenerated && !proposalsStale && !proposalSceneCountMismatch
      ? estVideoCost
      : estTotalCost;
  const estProjectedTotalCost = +(existingAccumulatedCost + estPendingAddCost).toFixed(2);
  const estOverCostLimit = estProjectedTotalCost > policy.costLimitUsd;
  const lastRejection = existing?.reviews.find((r) => r.decision === "REJECTED");
  const lastRejectReasonLabel = lastRejection?.reasonCode
    ? REJECT_REASONS.find((r) => r.code === lastRejection.reasonCode)?.label
    : null;
  const busyUpload = uploadingDoc || uploadingPhoto || deletingDocId !== null;
  /** 파일 전송·복제·코치·시안 생성·AI 사전 심사/강화·저장·제출 중 하나라도 실행 중이면 중복 조작을 일괄 차단 */
  const studioBusy =
    busyUpload ||
    loadingDuplicate ||
    loadingDeptPhotos ||
    loadingClarify ||
    generatingProposals ||
    auditingProposal ||
    boostingProposal ||
    savingDraft ||
    submitting;
  /** 3단계 최종 제작 요청 버튼 비활성화 조건과 툴팁·안내 문구(우선순위 순) */
  const step3SubmitBlocked =
    studioBusy ||
    !activeProposal ||
    activeProposalOverLimit ||
    proposalSceneCountMismatch ||
    hasEmptyCut ||
    estOverCostLimit;
  const step3SubmitDisabledReason = !activeProposal
    ? "먼저 3가지 대본 시안을 만들어 주세요."
    : estOverCostLimit
      ? `${existingAccumulatedCost > 0 ? "누적 " : ""}예상 제작 비용(${formatKrwApprox(estProjectedTotalCost)})이 요청당 상한(${formatKrwApprox(policy.costLimitUsd)})을 초과합니다. 화질이나 길이를 조정해 주세요.`
      : proposalSceneCountMismatch
        ? `영상 길이가 ${durationSec}초(${cutCount}장면)로 변경되어 시안(현재 ${activeProposal?.scenes.length ?? 0}장면)을 다시 생성해야 합니다.`
        : hasEmptyCut
          ? `${emptyCutIndex + 1}장면의 대본이 비어 있습니다. 모든 장면의 대본을 입력해 주세요.`
          : activeProposalOverLimit
            ? `대본 합계(${activeProposalTotalChars}자)를 ${limits.hardMax}자 이하로 줄여주세요.`
            : undefined;

  // 1번 업로드/공용 사진 → 우측 실시간 프리뷰 배경 반영 (안전 스킴 정규화)
  const primaryPreviewPhoto = resolveMediaUrl(photos[0]?.dataUrl || photos[0]?.imageUrl);
  const liveSubtitleText =
    scriptMode === "MANUAL"
      ? scriptText.trim() || title.trim() || "입력한 대본이 여기에 미리보기로 표시됩니다"
      : title.trim() || purpose.trim() || "영상 제목 또는 핵심 내용을 입력해 보세요";

  /**
   * 검증 오류 발생 시 1단계로 복귀해 해당 입력 필드로 스크롤·포커스합니다.
   * - 희망 배포일(`studio-publish-date`) 오류라면 접혀 있던 부가 옵션 패널(`advancedOptionsOpen`)을
   *   자동으로 연 뒤 2프레임(레이아웃 확정 후) 대기해 포커스합니다.
   */
  const focusFieldWithError = (fieldId: string, message: string) => {
    setValidationError(message);
    if (fieldId === "studio-publish-date") {
      setAdvancedOptionsOpen(true);
    }
    changeStep(1);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const el = document.getElementById(fieldId);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          (el as HTMLElement).focus({ preventScroll: true });
        }
      });
    });
  };

  /** 1단계 필수 입력값(제목, KST 오늘 이후 희망 배포일, 직접 입력 시 대본 유무·최대 글자수) 검증 */
  const validateStep1 = (): boolean => {
    if (!title.trim()) {
      focusFieldWithError("studio-title", "영상 제목을 입력해 주세요.");
      return false;
    }
    if (!desiredPublishDate || !DATE_RE.test(desiredPublishDate)) {
      focusFieldWithError("studio-publish-date", "희망 완료일을 YYYY-MM-DD 형식으로 선택해 주세요.");
      return false;
    }
    if (desiredPublishDate < todayKst) {
      focusFieldWithError(
        "studio-publish-date",
        `희망 완료일은 오늘(${todayKst}) 이후 날짜로 선택해 주세요.`,
      );
      return false;
    }
    if (scriptMode === "MANUAL") {
      if (!scriptText.trim()) {
        focusFieldWithError("studio-script", "직접 입력 모드에서는 대본을 입력해 주세요.");
        return false;
      }
      if (charLen > limits.hardMax) {
        focusFieldWithError(
          "studio-script",
          `${durationSec}초 영상 기준 최대 ${limits.hardMax}자까지 입력할 수 있습니다.`,
        );
        return false;
      }
    }
    setValidationError(null);
    return true;
  };

  /**
   * [WHY: `buildMergedClarifyAnswers`]
   * 사용자가 2단계 '추가 요청 · 직접 답변 입력'란(`coachFreeText`)에 문구를 적어두고
   * '답변 반영하고 다음 점검' 버튼을 누르지 않은 채 바로 '3가지 대본 시안 만들기', '임시저장',
   * 또는 '최종 제작 요청'을 클릭할 수 있습니다.
   * 이 미전송 자유 입력이 조용히 버려지지 않도록 200자 단위 청크로 분할해
   * `qaSelected.extraRequest`에 자동 병합해 API로 전달합니다.
   */
  const buildMergedClarifyAnswers = (): {
    merged: Record<string, string[]>;
    hadPendingFreeText: boolean;
  } => {
    const trimmed = coachFreeText.trim().slice(0, 500);
    if (!trimmed) {
      return { merged: qaSelected, hadPendingFreeText: false };
    }
    const chunks: string[] = [];
    for (let i = 0; i < trimmed.length; i += 200) {
      chunks.push(trimmed.slice(i, i + 200));
    }
    return {
      merged: {
        ...qaSelected,
        extraRequest: [...(qaSelected.extraRequest ?? []), ...chunks],
      },
      hadPendingFreeText: true,
    };
  };

  // ============================================================================
  // 7. 2단계 AI 코치 · 3단계 시안 생성 · 단계 이동 · 임시저장 · 최종 제출 · 이탈/키보드 핸들러
  // ============================================================================

  /**
   * 3가지 스토리보드 시안(A/B/C, 무료) 생성을 요청하고 완료 시 3단계로 이동합니다.
   * - 비용 상한 및 1단계 필수값을 먼저 검사한 뒤, 필요 시 `ensureServerDraftId()`로 DRAFT를 확보합니다.
   * - 생성 완료 후 실서버의 정규 DB `photoId`와 시안 장면의 참조를 재동기화하고 고아 참조를 제거합니다.
   */
  const goGenerateProposals = async () => {
    if (
      generatingProposalsRef.current ||
      savingDraftRef.current ||
      submittingRef.current ||
      clarifyInFlightRef.current ||
      studioBusy
    ) {
      return;
    }
    if (estOverCostLimit) {
      showToast(
        step3SubmitDisabledReason ??
          "예상 제작 비용이 요청당 상한을 초과합니다. 화질이나 길이를 조정해 주세요.",
        { type: "warning" },
      );
      return;
    }
    if (!validateStep1()) return;

    generatingProposalsRef.current = true;
    proposalAbortRef.current?.abort();
    const ctrl = new AbortController();
    proposalAbortRef.current = ctrl;
    setProposalGenTick(0);
    setGeneratingProposals(true);
    try {
      const ensured = await ensureServerDraftId();
      if (ctrl.signal.aborted || !mountedRef.current || !ensured) return;
      const currentPhotos = photosRef.current.length > 0 ? photosRef.current : ensured.photos;
      const { merged: mergedClarify, hadPendingFreeText } = buildMergedClarifyAnswers();

      const res = await generateProposalsForRequest(
        ensured.id,
        {
          title: title.trim(),
          dept,
          purpose: purpose.trim(),
          durationSec,
          resolution,
          aspectRatio,
          bgmPreset,
          scriptMode,
          scriptText: scriptMode === "MANUAL" ? normalizedScriptText.slice(0, 2000) : "",
          selectedFacts: sanitizeSelectedFactsForApi(selectedFacts),
          clarifyAnswers: sanitizeClarifyAnswersForApi(mergedClarify),
          photos: toApiPhotos(currentPhotos),
        },
        ctrl.signal,
      );
      if (ctrl.signal.aborted || !mountedRef.current) return;
      if (!res.ok) {
        if (!res.aborted) showToast(res.error, { type: "error" });
        return;
      }
      if (res.proposals.length === 0) {
        showToast("생성된 시안이 없습니다. 잠시 후 다시 시도해 주세요.", { type: "warning" });
        return;
      }
      // 서버가 사진 동기화 시 발급한 정규 DB photoId와 LLM 자동 배치 photoId를 정확히 일치시킴
      let canonicalPhotos = ensured.photos.length > 0 ? ensured.photos : currentPhotos;
      if (!isMockMode && ensured.id > 0) {
        const refreshed = await refreshRequest(ensured.id, ctrl.signal);
        if (ctrl.signal.aborted || !mountedRef.current) return;
        if (refreshed?.photos) {
          canonicalPhotos = mergeCanonicalServerPhotos(refreshed.photos, currentPhotos);
        }
      }
      const validIds = new Set(canonicalPhotos.map((p) => p.id));
      const cleanProposals = sanitizeProposalsPhotoRefs(res.proposals, validIds);
      if (hadPendingFreeText) {
        setQaSelected(sanitizeClarifyAnswersForApi(mergedClarify));
        setCoachFreeText("");
      }
      setProposals(cleanProposals);
      setSelectedPropId(cleanProposals[0].id);
      setProposalsGenerated(true);
      setProposalsStale(false);
      setDirty(true);
      setOpenPromptScenes({});
      changeStep(3);
      const rawCost = res.generationCostUsd ?? estProposalCost;
      const costText = rawCost <= 0 ? "무료" : formatKrwApprox(rawCost);
      showToast(
        `${durationSec}초(5초×${cutCount}장면) 기준 ${cleanProposals.length}가지 시안을 만들었습니다. (${costText})`,
        { type: "success" },
      );
    } finally {
      generatingProposalsRef.current = false;
      if (mountedRef.current) setGeneratingProposals(false);
    }
  };

  /**
   * [WHY: `navigateStudioAway`]
   * 작성 중 이탈 보호(`guardActive`)를 위해 브라우저 히스토리 스택에 `cnsuStudioGuard` 센티넬을
   * `pushState`로 1칸 밀어 넣어 두었습니다.
   * - 뒤로가기(`"__BACK__"`) 확정 시: 센티넬 1칸 + 현재 페이지 1칸을 한 번에 빠져나가야 하므로
   *   센티넬이 있으면 `history.go(-2)`(스택 부족 시 `/requests`로 replace)를 수행합니다.
   * - 일반 링크 이동 확정 시: 센티넬 엔트리를 덮어쓰도록 `router.replace(href)`를 사용해
   *   다음 페이지에서 뒤로가기를 눌렀을 때 스튜디오에 갇히는 현상을 방지합니다.
   */
  const navigateStudioAway = (href: string) => {
    leavingPageRef.current = true;
    bypassPopstateRef.current = true;
    const hasSentinel =
      guardPushedRef.current || Boolean(window.history.state?.cnsuStudioGuard);
    guardPushedRef.current = false;
    if (href === "__BACK__") {
      if (hasSentinel) {
        if (window.history.length <= 2) router.replace("/requests");
        else window.history.go(-2);
      } else if (window.history.length <= 1) {
        router.replace("/requests");
      } else {
        window.history.back();
      }
      return;
    }
    if (hasSentinel) {
      router.replace(href);
    } else {
      router.push(href);
    }
  };

  /**
   * 백엔드 `/clarify` 응답을 2단계 AI 기획 코치 상태(질문·10슬롯·완성도·대화 로그·추출 팩트)에 반영합니다.
   * - `formatAndBgm`·`safetyAndCompliance` 슬롯은 1단계 설정 및 시스템 정책이 단일 원본이므로
   *   `qaSelected`에 중복 복사하지 않고 화면 표시용 슬롯 상태에만 유지합니다.
   * - 새로 추출된 팩트 중 `seenServerFactsRef`에 없던 최초 항목만 `selectedFacts`에 자동 체크합니다.
   */
  const applyCoachResponse = (data: ClarifyResponse, appendAssistantTurn: boolean) => {
    setClarifyQuestions(data.questions ?? []);
    if (data.slots && data.slots.length > 0) {
      setCoachSlots(data.slots);
      setQaSelected((prev) => {
        const next = { ...prev };
        for (const s of data.slots!) {
          if (s.key === "formatAndBgm" || s.key === "safetyAndCompliance") continue;
          const trimmedVal = s.value.trim();
          if (s.filled && trimmedVal) {
            if (Array.isArray(prev[s.key]) && prev[s.key].join(", ") === trimmedVal) {
              continue;
            }
            if (s.key === "keyStrengths" && trimmedVal.includes(",")) {
              next[s.key] = trimmedVal
                .split(",")
                .map((item) => item.trim())
                .filter(Boolean);
            } else {
              next[s.key] = [trimmedVal];
            }
          }
        }
        return next;
      });
    }
    if (typeof data.turn === "number") setCoachTurn(data.turn);
    if (typeof data.maxTurns === "number") setCoachMaxTurns(data.maxTurns);
    if (typeof data.completionScore === "number") setCoachScore(data.completionScore);
    if (typeof data.readyForGeneration === "boolean") setCoachReady(data.readyForGeneration);
    const msg = data.assistantMessage || data.extractedSummary || "";
    if (msg) {
      setCoachMessage(msg);
      if (appendAssistantTurn) {
        setInterviewTurns((prev) => {
          if (prev.length > 0 && prev[prev.length - 1].role === "assistant" && prev[prev.length - 1].content === msg) {
            return prev;
          }
          return [...prev, { role: "assistant", content: msg }];
        });
      }
    }
    if (data.refinedPromptPreview) {
      setRefinedPromptPreview(data.refinedPromptPreview);
    }
    if (data.extractedFacts?.length) {
      setExtraExtractedFacts(data.extractedFacts);
      const brandNewFacts = data.extractedFacts.filter(
        (f) => !seenServerFactsRef.current.has(f),
      );
      data.extractedFacts.forEach((f) => seenServerFactsRef.current.add(f));
      if (brandNewFacts.length > 0) {
        setSelectedFacts((prev) => Array.from(new Set([...prev, ...brandNewFacts])));
      }
    }
  };

  /**
   * 2단계 AI 기획 코치의 1턴 대화를 서버로 전송합니다.
   * - 선택한 질문 칩 + 자유 입력(`coachFreeText`) 또는 `autoFillRemaining: true`(남은 항목 AI 자동 완성)를 전달합니다.
   * - 네트워크/서버 오류 시 낙관적으로 추가했던 사용자 말풍선을 `prevTurns`로 원복해 대화 정합성을 지킵니다.
   */
  const runPromptCoachTurn = async (opts?: { autoFillRemaining?: boolean; freeText?: string }) => {
    if (
      loadingClarify ||
      clarifyInFlightRef.current ||
      generatingProposalsRef.current ||
      savingDraftRef.current ||
      submittingRef.current
    ) {
      return;
    }

    const mergedSlots: Record<string, string> = {};
    for (const s of coachSlots) {
      if (s.key === "formatAndBgm" || s.key === "safetyAndCompliance") continue;
      if (s.filled && s.value.trim()) mergedSlots[s.key] = s.value.trim();
    }
    const userAnswerParts: string[] = [];
    for (const q of clarifyQuestions) {
      const picked = qaSelected[q.id] ?? [];
      if (picked.length > 0) {
        mergedSlots[q.id] = picked.join(", ");
        const slotLabel = coachSlots.find((s) => s.key === q.id)?.label ?? q.question;
        userAnswerParts.push(`${slotLabel}: ${picked.join(", ")}`);
      }
    }
    const free = (opts?.freeText ?? coachFreeText).trim().slice(0, 500);
    if (free) {
      userAnswerParts.push(free);
    }

    if (!opts?.autoFillRemaining && userAnswerParts.length === 0) {
      showToast("질문 선택지를 고르거나 추가 요청을 입력해 주세요.", { type: "warning" });
      return;
    }

    clarifyInFlightRef.current = true;
    coachAbortRef.current?.abort();
    const ctrl = new AbortController();
    coachAbortRef.current = ctrl;
    const seq = ++clarifyAutoFetchSeqRef.current;
    const prevTurns = interviewTurns;
    setClarifyError(null);
    setLoadingClarify(true);
    try {
      let targetId = draftRequestIdRef.current ?? existing?.id ?? 0;
      let targetDocIds = documents.map((d) => d.id);
      let latestPhotos = photosRef.current;
      if (!isMockMode && !targetId) {
        const ensured = await ensureServerDraftId();
        if (!ensured || ctrl.signal.aborted || !mountedRef.current || clarifyAutoFetchSeqRef.current !== seq) return;
        targetId = ensured.id;
        targetDocIds = ensured.documents.map((d) => d.id);
        latestPhotos = photosRef.current.length > 0 ? photosRef.current : ensured.photos;
      }

      const nextConversation: PromptInterviewTurn[] = [...prevTurns];
      if (opts?.autoFillRemaining) {
        nextConversation.push({ role: "user", content: "남은 항목을 AI 추천 기준으로 자동 완성해 주세요." });
      } else if (userAnswerParts.length > 0) {
        nextConversation.push({ role: "user", content: userAnswerParts.join(" / ").slice(0, 1000) });
      }

      if (nextConversation.length > prevTurns.length) {
        setInterviewTurns(nextConversation);
      }

      const safeDraftPrompt =
        scriptMode === "MANUAL"
          ? normalizedScriptText.trim().slice(0, 2000)
          : purpose.trim();
      const res = await fetchClarifyQuestions(
        targetId,
        {
          title: title.trim() || "작성 중인 입시 홍보영상",
          dept,
          purpose: purpose.trim(),
          durationSec,
          documentIds: targetDocIds,
          draftPrompt: safeDraftPrompt,
          aspectRatio,
          resolution,
          bgmPreset,
          subtitleStyle,
          photoCount: latestPhotos.length,
          autoFillRemaining: Boolean(opts?.autoFillRemaining),
          currentSlots: sanitizeCurrentSlotsForApi(mergedSlots),
          conversation: sanitizeConversationForApi(nextConversation),
          photos: toApiPhotos(latestPhotos),
        },
        ctrl.signal,
      );
      if (ctrl.signal.aborted || !mountedRef.current || clarifyAutoFetchSeqRef.current !== seq) return;
      if (!res.ok) {
        setInterviewTurns(prevTurns);
        if (!res.aborted) {
          setClarifyError(res.error);
          showToast(res.error, { type: "error" });
        }
        return;
      }
      setClarifyError(null);
      step2AutoFetchedRef.current = true;
      lastStep2FingerprintRef.current = step2InputFingerprint;
      applyCoachResponse(res.data, true);
      setCoachFreeText("");
      markDirty();
      if (
        !isMockMode &&
        targetId > 0 &&
        latestPhotos.some((p) => !p.id.startsWith(`ph-${targetId}-`))
      ) {
        const refreshed = await refreshRequest(targetId, ctrl.signal);
        if (!ctrl.signal.aborted && mountedRef.current && clarifyAutoFetchSeqRef.current === seq && refreshed?.photos) {
          mergeCanonicalServerPhotos(refreshed.photos);
        }
      }
      if (res.data.readyForGeneration) {
        showToast("기획 필수 항목이 모두 채워졌습니다! 3가지 시안을 만들어 보세요.", {
          type: "success",
        });
      }
    } finally {
      if (clarifyAutoFetchSeqRef.current === seq) {
        clarifyInFlightRef.current = false;
        if (mountedRef.current) setLoadingClarify(false);
      }
    }
  };

  /** 상단 스텝퍼 및 단계 전환 버튼 핸들러: 작업 중 이동 차단 + 1단계 검증 + 필요 시 3안 시안 자동 생성 */
  const goToStep = async (target: 1 | 2 | 3) => {
    if (
      studioBusy ||
      savingDraftRef.current ||
      submittingRef.current ||
      generatingProposalsRef.current ||
      clarifyInFlightRef.current
    ) {
      showToast(
        busyUpload
          ? "파일 업로드·삭제가 완료된 뒤 이동해 주세요."
          : savingDraft || submitting
            ? "저장·제출이 완료된 뒤 이동해 주세요."
            : "AI 질문 분석·시안 생성이 끝난 뒤 이동해 주세요.",
        { type: "warning" },
      );
      return;
    }
    if (target === 1) {
      changeStep(1);
      return;
    }
    if (!validateStep1()) return;

    if (target === 2) {
      // Step 2 진입 useEffect가 최초 1회 자동 점검을 수행하므로 중복 /clarify 동시 호출 제거 (QA13 FE-P0-2)
      changeStep(2);
      return;
    }

    if (target === 3 && (!proposalsGenerated || proposals.length === 0)) {
      await goGenerateProposals();
      return;
    }
    changeStep(target);
  };

  /**
   * 서버 임시저장 (`DRAFT` 또는 시안이 유효하면 `PROPOSAL_READY` 상태 유지).
   * - 진행 중인 `draftPromiseRef`가 있으면 완료를 기다려 동일 ID로 안전하게 덮어씁니다.
   * - 저장 성공 시 로컬 자동저장본(`localStorage`)을 정리하고, `redirectTo`가 지정되면 이탈 보호를 해제한 채 이동합니다.
   */
  const handleSaveDraft = async (redirectTo?: string) => {
    if (savingDraftRef.current || submittingRef.current) {
      return;
    }
    if (
      generatingProposalsRef.current ||
      clarifyInFlightRef.current ||
      busyUpload ||
      loadingDuplicate ||
      studioBusy
    ) {
      showToast("AI 분석·시안 생성 또는 파일 업로드가 완료된 뒤 임시저장할 수 있습니다.", {
        type: "warning",
      });
      return;
    }
    if (!title.trim()) {
      focusFieldWithError("studio-title", "임시저장하려면 영상 제목을 입력해 주세요.");
      return;
    }
    if (!desiredPublishDate || !DATE_RE.test(desiredPublishDate)) {
      focusFieldWithError("studio-publish-date", "희망 배포일을 YYYY-MM-DD 형식으로 선택해 주세요.");
      return;
    }
    if (desiredPublishDate < todayKst) {
      focusFieldWithError(
        "studio-publish-date",
        `희망 배포일은 오늘(${todayKst}) 이후 날짜로 선택해 주세요.`,
      );
      return;
    }
    if (scriptMode === "MANUAL" && charLen > limits.hardMax) {
      focusFieldWithError(
        "studio-script",
        `직접 입력 대본(${charLen}자)이 ${durationSec}초 최대 ${limits.hardMax}자를 초과합니다. 줄여서 저장해 주세요.`,
      );
      return;
    }

    savingDraftRef.current = true;
    setSavingDraft(true);
    let navigatingAway = false;
    try {
      if (draftPromiseRef.current) {
        await draftPromiseRef.current;
        if (!mountedRef.current) return;
      }
      const hasIncompatibleProposals = proposals.some((p) => p.scenes.length !== cutCount);
      const validGeneratedProposals = proposalsGenerated && !hasIncompatibleProposals && proposals.length > 0;
      const saveAsProposalReady =
        validGeneratedProposals &&
        !proposalsStale &&
        (step === 3 || existing?.status === "PROPOSAL_READY");
      const sentPhotosSnapshot = photosRef.current;
      const sentDocsSnapshot = documentsRef.current;
      const { merged: mergedClarify, hadPendingFreeText } = buildMergedClarifyAnswers();
      const res = await createOrUpdateRequest({
        id: draftRequestIdRef.current ?? draftRequestId,
        title: title.trim(),
        dept,
        purpose,
        durationSec,
        resolution,
        aspectRatio,
        bgmPreset,
        scriptMode,
        scriptText: scriptMode === "MANUAL" ? normalizedScriptText.slice(0, 2000) : "",
        ttsVoice,
        subtitleStyle,
        tvcfTemplate,
        motionSpec: { ...(existing?.motionSpec ?? {}), colorLook, upscaleTo1080p },
        showAiWatermark: policy.enforceAiWatermark ? true : showAiWatermark,
        includeEndingCard,
        desiredPublishDate,
        documents: sentDocsSnapshot,
        photos: sentPhotosSnapshot,
        proposals: validGeneratedProposals ? proposals : [],
        selectedProposalId: saveAsProposalReady ? selectedPropId : null,
        clarifyAnswers: sanitizeClarifyAnswersForApi(mergedClarify),
        selectedFacts: sanitizeSelectedFactsForApi(selectedFacts),
        status: saveAsProposalReady ? "PROPOSAL_READY" : "DRAFT",
      });
      if (!mountedRef.current) return;
      if (!res.ok) {
        showToast(res.error, { type: "error" });
        return;
      }
      if (hadPendingFreeText) {
        setQaSelected(sanitizeClarifyAnswersForApi(mergedClarify));
        setCoachFreeText("");
      }
      draftRequestIdRef.current = res.item.id;
      setDraftRequestId(res.item.id);
      if (res.item.documents.length > 0) {
        setDocuments(res.item.documents);
      }
      if (res.item.photos.length > 0) {
        mergeCanonicalServerPhotos(res.item.photos, sentPhotosSnapshot);
      }
      if (hasIncompatibleProposals) {
        setProposals([]);
        setProposalsGenerated(false);
        setProposalsStale(false);
      } else if (res.item.proposals.length > 0) {
        setProposals(res.item.proposals);
        if (!res.item.proposals.some((p) => p.id === selectedPropId)) {
          setSelectedPropId(res.item.proposals[0].id);
        }
      }
      clearAutoDraft();
      setDirty(false);
      showToast(
        saveAsProposalReady
          ? "시안 선택 상태로 임시저장했습니다. 이어서 작업하실 수 있습니다."
          : "임시저장했습니다. 이어서 작업하실 수 있습니다.",
        {
          type: "success",
        },
      );
      if (redirectTo) {
        navigatingAway = true;
        navigateStudioAway(redirectTo);
      }
    } finally {
      if (!navigatingAway) {
        savingDraftRef.current = false;
        if (mountedRef.current) setSavingDraft(false);
      }
    }
  };

  /** v6.0: Mock 모드 전용 결정적 Pre-Flight 사전 진단 생성기 */
  const computeLocalMockAudit = (pr: ProposalVariant): ProposalAppealAuditResponse => {
    const total = pr.scenes.length;
    const lcutCount = pr.scenes.filter(
      (sc) => sc.sceneNo > 1 && String(sc.speaker ?? "NARRATOR").toUpperCase() === "NARRATOR",
    ).length;
    const allText = pr.scenes.map((s) => s.narrationKo).join(" ");
    const firstText = pr.scenes[0]?.narrationKo ?? "";
    const warnings: string[] = [];
    pr.scenes.forEach((sc) => {
      if (/(실무 중심 교육|소개해 드릴게요|알아볼까요|꿈을 키워)/.test(sc.narrationKo)) {
        warnings.push(`${sc.sceneNo}컷: 안내문 투 표현 감지`);
      }
    });
    const hook = /[?0원스물알바내신]/.test(firstText) ? 17 : 12;
    const story = warnings.length === 0 ? 17 : Math.max(10, 17 - warnings.length * 3);
    const action = lcutCount >= 2 ? 18 : lcutCount === 1 ? 15 : 11;
    const enroll = /(0원|장학|1,200|1200|80%|취업)/.test(allText) ? 17 : 12;
    const identity = /(충남도립|학과)/.test(allText) ? 18 : 14;
    const score = hook + story + action + enroll + identity;
    const grade =
      score >= 88 ? "대상급(S)" : score >= 78 ? "우수상급(A)" : score >= 68 ? "입선급(B)" : "안내문 수준(C)";
    return {
      proposalId: pr.id,
      model: "local-preview-rubric",
      appealScore: score,
      grade,
      hookPower: hook,
      storyEmotion: story,
      visualAction: action,
      enrollDesire: enroll,
      schoolIdentity: identity,
      lcutActionCount: lcutCount,
      totalSceneCount: total,
      wardrobeLocked: pr.scenes.some((s) =>
        /wearing|cardigan|jacket|outfit/i.test(s.visualPromptEn ?? ""),
      ),
      brochureWarnings: warnings,
      teenReaction:
        score >= 78
          ? "등록금 0원에 학과 현장감까지 살아있어서 끝까지 보게 돼요!"
          : "정보는 깔끔한데 첫 3초 훅과 몰입 액션이 더 살아나면 좋겠어요.",
      judgeVerdict:
        score >= 78
          ? "수험생 공감 훅과 L-Cut 리듬이 탄탄한 우수 기획안입니다."
          : "안내문 톤을 줄이고 1인칭 스토리 훅과 몰입 액션으로 다듬으면 대상급으로 올라갑니다.",
      topImprovements: [
        "1컷(0~3초)에 수험생 고민이나 통념을 깨는 질문·반전 훅을 배치하세요.",
        "중반 1~2컷은 정면 발화 대신 전공 몰입 액션 L-Cut으로 연출하세요.",
        "구체 혜택 숫자(0원·공직·면접 비율)를 1인칭 대화체에 자연스럽게 녹이세요.",
      ],
    };
  };

  /** v6.0 Step 3 결제 전 $0 Pre-Flight 수험생·공모전 심사위원 사전 진단 핸들러 */
  const handleAuditActiveProposal = async () => {
    if (
      !activeProposal ||
      auditingProposalRef.current ||
      boostingProposalRef.current ||
      auditingProposal ||
      boostingProposal ||
      studioBusy
    ) {
      return;
    }
    const proposalSnapshotId = activeProposal.id;
    auditingProposalRef.current = true;
    setAuditingProposal(true);
    try {
      if (isMockMode) {
        const mockAudit = computeLocalMockAudit(activeProposal);
        setProposalAudits((prev) => ({ ...prev, [proposalSnapshotId]: mockAudit }));
        showToast(
          `${activeProposal.code}안 AI 사전 심사 완료: ${mockAudit.appealScore}/100 (${mockAudit.grade})`,
          { type: mockAudit.appealScore >= 78 ? "success" : "warning" },
        );
        return;
      }
      const targetId = draftRequestIdRef.current ?? draftRequestId;
      if (!targetId) {
        showToast("먼저 3가지 대본 시안을 생성해 주세요.", { type: "warning" });
        return;
      }
      // 사용자가 방금 고친 컷 대본·화자 모드를 먼저 서버에 반영한 뒤 정확한 최신 시안으로 채점
      try {
        await updateProposalApi(targetId, proposalSnapshotId, {
          scenes: activeProposal.scenes.map((sc) => ({
            sceneNo: sc.sceneNo,
            narrationKo: sc.narrationKo,
            visualPromptEn: sc.visualPromptEn,
            photoId: sc.photoId ?? null,
            speaker: (sc.speaker as "NARRATOR" | "A" | "B" | undefined) ?? undefined,
            speakerLabel: sc.speakerLabel ?? null,
          })),
        });
      } catch {
        showToast("수정 중인 컷 저장이 지연되어 마지막 저장본 기준으로 사전 심사를 진행합니다.", {
          type: "warning",
        });
      }
      const audit = await auditProposalAppealApi(targetId, proposalSnapshotId);
      if (!mountedRef.current) return;
      setProposalAudits((prev) => ({ ...prev, [proposalSnapshotId]: audit }));
      showToast(
        `${activeProposal.code}안 결제 전 AI 심사 완료: ${audit.appealScore}/100 (${audit.grade})`,
        { type: audit.appealScore >= 78 ? "success" : "warning" },
      );
    } catch (err) {
      if (mountedRef.current) {
        showToast(err instanceof Error ? err.message : "AI 사전 심사에 실패했습니다.", {
          type: "error",
        });
      }
    } finally {
      auditingProposalRef.current = false;
      if (mountedRef.current) setAuditingProposal(false);
    }
  };

  /** v6.0 Step 3 결제 전 $0 1클릭 대상급 스토리 자동 강화 핸들러 */
  const handleBoostActiveProposal = async () => {
    if (
      !activeProposal ||
      boostingProposalRef.current ||
      auditingProposalRef.current ||
      boostingProposal ||
      auditingProposal ||
      studioBusy
    ) {
      return;
    }
    const proposalSnapshotId = activeProposal.id;
    boostingProposalRef.current = true;
    setBoostingProposal(true);
    try {
      if (isMockMode) {
        const before = computeLocalMockAudit(activeProposal);
        const boosted: ProposalVariant = {
          ...activeProposal,
          scenes: activeProposal.scenes.map((sc, idx) => {
            const isMiddle = idx > 0 && idx < activeProposal.scenes.length - 1;
            return {
              ...sc,
              speaker: isMiddle ? "NARRATOR" : "A",
              speakerLabel: null,
              narrationKo:
                idx === 0 && deptDna?.teenHookKo
                  ? deptDna.teenHookKo
                  : sc.narrationKo.replace(/의 꿈을 키워요/g, "에서 바로 시작해요"),
            };
          }),
        };
        const after = computeLocalMockAudit(boosted);
        setProposals((prev) => prev.map((p) => (p.id === boosted.id ? boosted : p)));
        setProposalAudits((prev) => ({ ...prev, [boosted.id]: after }));
        setBoostScoreDelta({ proposalId: boosted.id, before: before.appealScore, after: after.appealScore });
        if (!dirty) setDirty(true);
        showToast(
          `${boosted.code}안 AI 스토리 강화 완료! (${before.appealScore}점 → ${after.appealScore}점 · ${after.grade})`,
          { type: "success" },
        );
        return;
      }
      const targetId = draftRequestIdRef.current ?? draftRequestId;
      if (!targetId) {
        showToast("먼저 3가지 대본 시안을 생성해 주세요.", { type: "warning" });
        return;
      }
      try {
        await updateProposalApi(targetId, proposalSnapshotId, {
          scenes: activeProposal.scenes.map((sc) => ({
            sceneNo: sc.sceneNo,
            narrationKo: sc.narrationKo,
            visualPromptEn: sc.visualPromptEn,
            photoId: sc.photoId ?? null,
            speaker: (sc.speaker as "NARRATOR" | "A" | "B" | undefined) ?? undefined,
            speakerLabel: sc.speakerLabel ?? null,
          })),
        });
      } catch {
        showToast("수정 중인 컷 저장이 지연되어 마지막 저장본 기준으로 스토리 강화를 진행합니다.", {
          type: "warning",
        });
      }
      const res = await boostProposalStoryApi(targetId, proposalSnapshotId);
      if (!mountedRef.current) return;
      setProposals((prev) => prev.map((p) => (p.id === res.proposal.id ? res.proposal : p)));
      setProposalAudits((prev) => ({ ...prev, [res.proposal.id]: res.afterAudit }));
      setBoostScoreDelta({
        proposalId: res.proposal.id,
        before: res.beforeAudit.appealScore,
        after: res.afterAudit.appealScore,
      });
      if (!dirty) setDirty(true);
      showToast(
        `${res.proposal.code}안 스토리 자동 강화 완료! (${res.beforeAudit.appealScore}점 → ${res.afterAudit.appealScore}점 · ${res.afterAudit.grade})`,
        { type: "success" },
      );
    } catch (err) {
      if (mountedRef.current) {
        showToast(err instanceof Error ? err.message : "AI 스토리 강화에 실패했습니다.", {
          type: "error",
        });
      }
    } finally {
      boostingProposalRef.current = false;
      if (mountedRef.current) setBoostingProposal(false);
    }
  };

  /**
   * 3단계 최종 영상 제작 요청 제출 (`status: "GENERATING"` — 이 시점부터 유료 영상 렌더링 시작).
   * - 1단계 입력, 건당 비용 상한, 시안 존재, 컷 수 일치, 빈 컷 없음, 전체 글자수 한도를 최종 재검증합니다.
   * - 성공 시 로컬 자동저장본을 지우고 실시간 진행 화면(`/requests/{id}/progress`)으로 즉시 이동합니다.
   */
  const handleFinalSubmit = async () => {
    if (
      submittingRef.current ||
      savingDraftRef.current ||
      generatingProposalsRef.current ||
      clarifyInFlightRef.current ||
      auditingProposalRef.current ||
      boostingProposalRef.current ||
      studioBusy
    ) {
      return;
    }
    if (!validateStep1()) return;
    if (estOverCostLimit) {
      setValidationError(
        `${existingAccumulatedCost > 0 ? "누적 " : ""}예상 제작 비용(${formatKrwApprox(estProjectedTotalCost)})이 요청당 상한(${formatKrwApprox(policy.costLimitUsd)})을 초과합니다. 화질이나 길이를 조정해 주세요.`,
      );
      return;
    }
    if (!activeProposal) {
      setValidationError("먼저 3단계 시안을 생성하고 선택해 주세요.");
      return;
    }
    if (proposalSceneCountMismatch) {
      setValidationError(
        `영상 길이가 ${durationSec}초(${cutCount}장면)로 변경되어 시안(현재 ${activeProposal.scenes.length}장면)을 다시 생성해야 합니다.`,
      );
      return;
    }
    if (hasEmptyCut) {
      setValidationError(
        `${emptyCutIndex + 1}장면의 대본이 비어 있습니다. 모든 장면의 대본을 입력해 주세요.`,
      );
      return;
    }
    if (activeProposalOverLimit) {
      setValidationError(
        `3단계 장면 대본 합계(${activeProposalTotalChars}자)가 ${durationSec}초 영상 최대 ${limits.hardMax}자를 초과했습니다. 장면 대본을 조금 줄여주세요.`,
      );
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    let navigatingAway = false;
    try {
      if (draftPromiseRef.current) {
        await draftPromiseRef.current;
        if (!mountedRef.current) return;
      }
      const targetId = draftRequestIdRef.current ?? draftRequestId;
      const { merged: mergedClarify, hadPendingFreeText } = buildMergedClarifyAnswers();
      const res = await createOrUpdateRequest({
        id: targetId,
        title: title.trim(),
        dept,
        purpose,
        durationSec,
        resolution,
        aspectRatio,
        bgmPreset,
        scriptMode,
        scriptText: scriptMode === "MANUAL" ? normalizedScriptText.slice(0, 2000) : "",
        ttsVoice,
        subtitleStyle,
        tvcfTemplate,
        motionSpec: { ...(existing?.motionSpec ?? {}), colorLook, upscaleTo1080p },
        showAiWatermark: policy.enforceAiWatermark ? true : showAiWatermark,
        includeEndingCard,
        desiredPublishDate,
        documents: documentsRef.current,
        photos: photosRef.current,
        proposals,
        selectedProposalId: activeProposal.id,
        clarifyAnswers: sanitizeClarifyAnswersForApi(mergedClarify),
        selectedFacts: sanitizeSelectedFactsForApi(selectedFacts),
        status: "GENERATING",
      });
      if (!mountedRef.current) return;
      if (!res.ok) {
        if (res.item) {
          draftRequestIdRef.current = res.item.id;
          setDraftRequestId(res.item.id);
        }
        showToast(res.error, { type: "error" });
        return;
      }
      if (hadPendingFreeText) {
        setQaSelected(sanitizeClarifyAnswersForApi(mergedClarify));
        setCoachFreeText("");
      }
      draftRequestIdRef.current = res.item.id;
      setDraftRequestId(res.item.id);
      clearAutoDraft();
      setDirty(false);
      showToast(`${durationSec}초(${cutCount}장면) AI 영상 제작을 시작했습니다.`, {
        type: "success",
      });
      navigatingAway = true;
      navigateStudioAway(`/requests/${res.item.id}/progress`);
    } finally {
      if (!navigatingAway) {
        submittingRef.current = false;
        if (mountedRef.current) setSubmitting(false);
      }
    }
  };

  /** 상단 '나가기' 버튼 핸들러: 미저장 변경이 있으면 확인 모달을 열고, 없으면 목록으로 바로 이동 */
  const handleLeave = () => {
    if (submitting || savingDraft) return;
    if (dirty) {
      setPendingLeaveHref("/requests");
      setLeaveConfirmOpen(true);
      return;
    }
    navigateStudioAway("/requests");
  };

  /** 3단계 A/B/C 시안 선택 라디오그룹의 방향키·Home/End·Enter/Space 키보드 탐색 지원 (WAI-ARIA) */
  const handleProposalRadioKeyDown = (e: KeyboardEvent<HTMLDivElement>, idx: number) => {
    const len = proposals.length;
    if (len === 0) return;
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIdx = (idx + 1) % len;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIdx = (idx - 1 + len) % len;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = len - 1;
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const pr = proposals[idx];
      if (pr && pr.id !== selectedPropId) {
        setSelectedPropId(pr.id);
        if (!dirty) setDirty(true);
      }
      return;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      const target = proposals[nextIdx];
      if (target) {
        setSelectedPropId(target.id);
        if (!dirty) setDirty(true);
        proposalRadioRefs.current[nextIdx]?.focus();
      }
    }
  };

  // ============================================================================
  // 8. JSX 렌더링: 상단 스티키 집중 모드 헤더 및 전역 상태/경고 배너
  // ============================================================================

  const stepShortLabel = step === 1 ? "1/3 입력" : step === 2 ? "2/3 AI 질문" : "3/3 시안 선택";
  const pageTitleText = existing ? "영상 요청 수정" : "새 영상 만들기";

  return (
    <div className="min-h-screen bg-[#F6F8FA] pb-24 md:pb-16">
      {/* 8-1. 상단 스티키 집중 모드 헤더: 나가기 · 3단계 스텝퍼 · 자동저장 시각 · 임시저장 · 단계별 주 CTA */}
      <header className="sticky top-0 z-30 border-b hairline bg-white/95 backdrop-blur-sm">
        <div className="portal-container flex min-h-14 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3 max-[380px]:gap-1.5 sm:gap-5">
            <button
              type="button"
              disabled={submitting || savingDraft}
              onClick={handleLeave}
              className="inline-flex min-h-11 sm:min-h-0 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-2 sm:py-1.5 text-sm font-medium text-[#475569] hover:bg-[#EEF2F6] hover:text-[#0F172A] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>나가기</span>
            </button>
            <span aria-hidden="true" className="text-slate-300 max-[380px]:hidden">
              |
            </span>

            {/* 단일 h1은 본문 상단에 배치하고 헤더에서는 보조 라벨로만 표시 (1024px 좁은 폭 혼잡 방지를 위해 xl 이상에서 노출) */}
            <span className="hidden truncate text-[0.9375rem] font-bold tracking-tight text-[#0F172A] xl:block">
              {pageTitleText}
            </span>

            {/* Mobile compact step pill */}
            <span className="tnum shrink-0 whitespace-nowrap rounded-md bg-[#0F3D75]/10 px-2.5 py-1 text-xs font-semibold text-[#0F3D75] md:hidden">
              {stepShortLabel}
            </span>

            {/* Desktop 3-step stepper */}
            <nav aria-label="영상 제작 단계" className="hidden items-center gap-1.5 text-[0.8125rem] md:flex">
              {(
                [
                  { n: 1, label: "1. 입력" },
                  { n: 2, label: "2. AI 질문" },
                  { n: 3, label: "3. 시안 선택" },
                ] as const
              ).map((item, i) => (
                <div key={item.n} className="flex shrink-0 items-center gap-1.5">
                  {i > 0 && (
                    <span aria-hidden="true" className="text-slate-300">
                      ›
                    </span>
                  )}
                  <button
                    type="button"
                    aria-current={step === item.n ? "step" : undefined}
                    disabled={studioBusy}
                    onClick={() => goToStep(item.n)}
                    className={`shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3 py-1.5 font-medium transition disabled:opacity-50 ${
                      step === item.n
                        ? "bg-[#0F3D75] font-semibold text-white"
                        : "text-[#475569] hover:bg-[#EEF2F6]"
                    }`}
                  >
                    {item.label}
                  </button>
                </div>
              ))}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2 text-[0.8125rem]">
            <span
              role="status"
              aria-live="polite"
              title="브라우저에 자동 백업됨 (서버에 저장하려면 '임시저장' 클릭)"
              className="tnum hidden text-xs text-[#64748B] xl:inline"
            >
              {autoSavedAt ? `임시 백업 · ${autoSavedAt}` : ""}
            </span>
            <button
              type="button"
              disabled={studioBusy}
              onClick={() => handleSaveDraft()}
              className="h-11 sm:h-9 shrink-0 cursor-pointer whitespace-nowrap rounded-lg border hairline-strong bg-white px-3.5 font-medium text-[#0F172A] hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-50 max-[380px]:px-2.5 sm:px-4"
            >
              {savingDraft ? "저장 중…" : "임시저장"}
            </button>
            {step === 1 && (
              <button
                type="button"
                disabled={studioBusy || estOverCostLimit}
                title={estOverCostLimit ? step3SubmitDisabledReason : undefined}
                onClick={goGenerateProposals}
                className="hidden h-9 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg bg-[#0F3D75] px-4 font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-50 md:inline-flex"
              >
                <span>
                  {generatingProposals ? "시안 만드는 중…" : "3가지 대본 시안 보기 (무료) →"}
                </span>
              </button>
            )}
            {step === 2 && (
              <button
                type="button"
                disabled={studioBusy || estOverCostLimit}
                title={estOverCostLimit ? step3SubmitDisabledReason : undefined}
                onClick={goGenerateProposals}
                className="hidden h-9 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg bg-[#0F3D75] px-4 font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-50 md:inline-flex"
              >
                <span>
                  {generatingProposals ? "시안 만드는 중…" : "3가지 시안 만들기 (무료) →"}
                </span>
              </button>
            )}
            {step === 3 && (
              <button
                type="button"
                disabled={step3SubmitBlocked}
                title={step3SubmitDisabledReason}
                onClick={() => {
                  if (!validateStep1() || step3SubmitBlocked) return;
                  setFinalSubmitConfirmOpen(true);
                }}
                className="hidden h-9 shrink-0 cursor-pointer whitespace-nowrap rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-50 md:inline-flex md:items-center"
              >
                {submitting ? "요청 중…" : `영상 제작 요청 (${formatKrwApprox(estVideoCost)})`}
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="portal-container py-6 lg:py-7">
        {/* Single Semantic Page <h1> */}
        <div className="mb-4 flex items-center justify-between lg:mb-5">
          <h1 className="text-xl font-bold tracking-tight text-[#111827] lg:sr-only">
            {pageTitleText}
          </h1>
          {autoSavedAt && (
            <span className="tnum text-xs text-[#6B7280] xl:hidden">
              자동 저장 · {autoSavedAt}
            </span>
          )}
        </div>

        {/* Duplicate Fetch Status Banner (v2.28 M2) */}
        {loadingDuplicate && (
          <div
            role="status"
            aria-live="polite"
            className="mb-5 rounded-xl border border-[#0F3D75]/20 bg-[#0F3D75]/[0.05] px-5 py-3 text-sm font-medium text-[#0F3D75]"
          >
            복제할 기존 영상 요청 내용을 불러오는 중입니다…
          </div>
        )}

        {/* 8-2. 로컬 자동 임시저장본 복구 배너 (서버 재서명 URL 재조회 및 시안 photoId 재매핑 포함) */}
        {restorableDraft && !dirty && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#0F3D75]/20 bg-[#0F3D75]/[0.05] px-5 py-3 text-sm">
            <div>
              <strong className="text-[#0F3D75]">이전 작성본({restorableDraft.savedAt})</strong>이
              자동 저장되어 있습니다.{" "}
              {restorableDraft.title && (
                <span className="text-[#4B5563]">‘{restorableDraft.title}’</span>
              )}
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setTitle(restorableDraft.title);
                  setDept(restorableDraft.dept);
                  setPurpose(restorableDraft.purpose);
                  setDurationSec(restorableDraft.durationSec);
                  if (restorableDraft.resolution) setResolution(restorableDraft.resolution);
                  if (restorableDraft.aspectRatio) setAspectRatio(restorableDraft.aspectRatio);
                  if (restorableDraft.bgmPreset) {
                    setBgmPreset(normalizeBgmPresetCode(restorableDraft.bgmPreset));
                  }
                  setScriptMode(restorableDraft.scriptMode);
                  setScriptText(restorableDraft.scriptText);
                  if (restorableDraft.ttsVoice) setTtsVoice(restorableDraft.ttsVoice);
                  if (restorableDraft.subtitleStyle) {
                    setSubtitleStyle(normalizeSubtitleStyleCode(restorableDraft.subtitleStyle));
                  }
                  if (restorableDraft.tvcfTemplate) {
                    setTvcfTemplate(restorableDraft.tvcfTemplate);
                  }
                  if (restorableDraft.colorLook) {
                    setColorLook(restorableDraft.colorLook);
                  }
                  if (typeof restorableDraft.upscaleTo1080p === "boolean") {
                    setUpscaleTo1080p(restorableDraft.upscaleTo1080p);
                  }
                  if (restorableDraft.desiredPublishDate) {
                    setDesiredPublishDate(restorableDraft.desiredPublishDate);
                  }
                  if (typeof restorableDraft.showAiWatermark === "boolean") {
                    setShowAiWatermark(
                      policy.enforceAiWatermark ? true : restorableDraft.showAiWatermark,
                    );
                  }
                  if (typeof restorableDraft.includeEndingCard === "boolean") {
                    setIncludeEndingCard(restorableDraft.includeEndingCard);
                  }
                  const restoredDocs = Array.isArray(restorableDraft.documents)
                    ? restorableDraft.documents
                    : documents;
                  const restoredFacts = Array.isArray(restorableDraft.selectedFacts)
                    ? restorableDraft.selectedFacts
                    : Array.isArray(restorableDraft.documents)
                      ? Array.from(
                          new Set(restorableDraft.documents.flatMap((d) => d.facts.slice(0, 2))),
                        )
                      : selectedFacts;
                  if (Array.isArray(restorableDraft.documents)) {
                    setDocuments(restorableDraft.documents);
                  }
                  const rawRestoredPhotos = Array.isArray(restorableDraft.photos)
                    ? restorableDraft.photos
                    : photos;
                  // 편집 모드(existing)에서는 서버가 방금 재서명한 최신 imageUrl·id를 우선 보존 (QA14 P1-2)
                  const existingByKey = new Map(
                    (existing?.photos ?? []).map((p) => [photoStableKey(p), p]),
                  );
                  const restoredPhotoIdRemap = new Map<string, string>();
                  const restoredPhotos = rawRestoredPhotos.map((p) => {
                    const normalizedTag = p.sceneTag ?? inferDefaultSceneTag(p.name);
                    const match = existingByKey.get(photoStableKey(p));
                    if (!match) return { ...p, sceneTag: normalizedTag };
                    if (p.id !== match.id) restoredPhotoIdRemap.set(p.id, match.id);
                    return { ...p, id: match.id, imageUrl: match.imageUrl, sceneTag: normalizedTag };
                  });
                  if (Array.isArray(restorableDraft.photos)) {
                    photosRef.current = restoredPhotos;
                    setPhotos(restoredPhotos);
                  }
                  const refreshTargetId = existing
                    ? existing.id
                    : typeof restorableDraft.draftRequestId === "number" &&
                        restorableDraft.draftRequestId > 0
                      ? restorableDraft.draftRequestId
                      : undefined;
                  if (!existing && refreshTargetId) {
                    draftRequestIdRef.current = refreshTargetId;
                    setDraftRequestId(refreshTargetId);
                  }
                  // [WHY] 실서버에 이미 초안이 존재한다면 백그라운드에서 최신 요청을 다시 조회해
                  // 만료된 HMAC 서명 URL을 새 서명 URL로 갱신하고, 편집 불가 상태(이미 제출됨 등)라면
                  // 로컬 `draftRequestId` 연결을 해제해 새 요청으로 안전하게 저장되도록 분리합니다.
                  if (!isMockMode && refreshTargetId) {
                    restoreAbortRef.current?.abort();
                    const restoreCtrl = new AbortController();
                    restoreAbortRef.current = restoreCtrl;
                    void refreshRequest(refreshTargetId, restoreCtrl.signal).then((refreshed) => {
                      if (!mountedRef.current || restoreCtrl.signal.aborted) return;
                      if (!refreshed || !canEditRequest(refreshed, currentUser, policy)) {
                        if (!existing && draftRequestIdRef.current === refreshTargetId) {
                          draftRequestIdRef.current = undefined;
                          setDraftRequestId(undefined);
                        }
                        return;
                      }
                      if (refreshed.photos.length > 0) {
                        const freshByKey = new Map(
                          refreshed.photos.map((p) => [photoStableKey(p), p]),
                        );
                        const idRemap = new Map<string, string>();
                        const nextPhotos = photosRef.current.map((p) => {
                          const match = freshByKey.get(photoStableKey(p));
                          if (!match) return p;
                          if (p.id !== match.id) idRemap.set(p.id, match.id);
                          return { ...p, id: match.id, imageUrl: match.imageUrl };
                        });
                        photosRef.current = nextPhotos;
                        setPhotos(nextPhotos);
                        const freshById = new Map(nextPhotos.map((p) => [p.id, p]));
                        setProposals((prevProps) =>
                          prevProps.map((prop) => ({
                            ...prop,
                            scenes: prop.scenes.map((sc) => {
                              const mappedPid = sc.photoId
                                ? idRemap.get(sc.photoId) ?? sc.photoId
                                : sc.photoId;
                              const linkedPhoto = mappedPid ? freshById.get(mappedPid) : undefined;
                              const keyMatchedPhoto = sc.imageUrl
                                ? freshByKey.get(stripMediaSignatureQuery(sc.imageUrl))
                                : undefined;
                              const refreshedImg =
                                linkedPhoto?.imageUrl ?? keyMatchedPhoto?.imageUrl ?? sc.imageUrl;
                              return {
                                ...sc,
                                photoId: mappedPid,
                                imageUrl: refreshedImg,
                              };
                            }),
                          })),
                        );
                      }
                    });
                  }
                  if (
                    Array.isArray(restorableDraft.selectedFacts) ||
                    Array.isArray(restorableDraft.documents)
                  ) {
                    setSelectedFacts(restoredFacts);
                  }
                  seenServerFactsRef.current = new Set([
                    ...restoredDocs.flatMap((d) => d.facts),
                    ...restoredFacts,
                  ]);
                  if (restorableDraft.qaSelected && typeof restorableDraft.qaSelected === "object") {
                    setQaSelected(restorableDraft.qaSelected);
                  }

                  const expectedCuts = getCutCountForDuration(restorableDraft.durationSec);
                  const hasRestoredProposals =
                    Boolean(restorableDraft.proposalsGenerated) &&
                    Array.isArray(restorableDraft.proposals) &&
                    restorableDraft.proposals.length > 0;
                  if (hasRestoredProposals && restorableDraft.proposals) {
                    const validIds = new Set(restoredPhotos.map((p) => p.id));
                    const restoredById = new Map(restoredPhotos.map((p) => [p.id, p]));
                    const remappedProposals = restorableDraft.proposals.map((prop) => ({
                      ...prop,
                      scenes: prop.scenes.map((sc) => {
                        const mappedPid = sc.photoId
                          ? restoredPhotoIdRemap.get(sc.photoId) ?? sc.photoId
                          : sc.photoId;
                        const linked = mappedPid ? restoredById.get(mappedPid) : undefined;
                        const existingMatch = sc.imageUrl
                          ? existingByKey.get(stripMediaSignatureQuery(sc.imageUrl))
                          : undefined;
                        return {
                          ...sc,
                          photoId: mappedPid,
                          imageUrl: linked?.imageUrl ?? existingMatch?.imageUrl ?? sc.imageUrl,
                        };
                      }),
                    }));
                    const cleanRestored = sanitizeProposalsPhotoRefs(
                      remappedProposals,
                      validIds,
                    );
                    const sceneCountMismatch =
                      (cleanRestored[0]?.scenes.length ?? 0) !== expectedCuts;
                    const shouldMarkStale =
                      Boolean(restorableDraft.proposalsStale) || sceneCountMismatch;
                    setProposals(cleanRestored);
                    if (restorableDraft.selectedPropId) {
                      setSelectedPropId(restorableDraft.selectedPropId);
                    }
                    setProposalsGenerated(true);
                    setProposalsStale(shouldMarkStale);
                    if (restorableDraft.step === 2 || restorableDraft.step === 3) {
                      if (restorableDraft.step === 2 && clarifyQuestions.length === 0) {
                        step2AutoFetchedRef.current = false;
                        lastStep2FingerprintRef.current = null;
                      }
                      changeStep(restorableDraft.step);
                    }
                  } else if (restorableDraft.step === 2) {
                    if (clarifyQuestions.length === 0) {
                      step2AutoFetchedRef.current = false;
                      lastStep2FingerprintRef.current = null;
                    }
                    changeStep(2);
                  }
                  const skipped = restorableDraft.skippedLocalPhotoCount ?? 0;
                  setRestorableDraft(null);
                  setDirty(true);
                  if (!hasRestoredProposals && proposalsGenerated) {
                    setProposalsStale(true);
                  }
                  showToast(
                    skipped > 0
                      ? `자동 저장된 작성본을 복구했습니다. (직접 업로드한 로컬 사진 ${skipped}장은 보안상 다시 첨부해 주세요.)`
                      : hasRestoredProposals
                        ? "자동 저장된 작성본과 3단계 시안 편집 내역을 복구했습니다."
                        : "자동 저장된 작성본을 복구했습니다.",
                    { type: skipped > 0 ? "warning" : "success" },
                  );
                }}
                className="h-11 sm:h-8 cursor-pointer rounded-lg bg-[#0F3D75] px-3 font-semibold text-white hover:bg-[#0A2E5C]"
              >
                불러오기
              </button>
              <button
                type="button"
                onClick={clearAutoDraft}
                className="h-11 sm:h-8 cursor-pointer rounded-lg border hairline-strong bg-white px-3 font-semibold text-[#4B5563]"
              >
                무시
              </button>
            </div>
          </div>
        )}

        {/* Rich Rejection Context Banner (반려 후 임시저장해 DRAFT가 되어도 동일 버전 반려 사유 유지) */}
        {existing &&
          lastRejection &&
          (existing.status === "REJECTED" || lastRejection.version === existing.currentVersion) && (
          <div className="mb-6 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-[#991B1B]">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold">수정 요청 사유</span>
                {lastRejectReasonLabel && (
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-[#B91C1C] ring-1 ring-red-200">
                    {lastRejectReasonLabel}
                  </span>
                )}
                <span className="tnum text-xs font-medium text-[#991B1B]">
                  {lastRejection.reviewerName} · {lastRejection.createdAt}
                </span>
              </div>
              <p className="text-[#7F1D1D]">{lastRejection.comment}</p>
            </div>
            <Link
              href={`/requests/${existing.id}/review`}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 text-xs font-semibold text-[#991B1B] hover:bg-red-100/50"
            >
              <span>이전 영상({existing.currentVersion}차본) 보기</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        )}

        {/* Preemptive Cost Limit Warning Banner */}
        {estOverCostLimit && (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-5 py-3 text-sm font-medium text-[#92400E]"
          >
            <span>
              {existingAccumulatedCost > 0
                ? `기존 누적 비용(${formatKrwApprox(existingAccumulatedCost)})과 현재 설정의 예상 비용을 합친 총 ${formatKrwApprox(estProjectedTotalCost)}이`
                : `현재 설정의 예상 비용(${formatKrwApprox(estProjectedTotalCost)})이`}{" "}
              시스템 정책의 요청당 상한({formatKrwApprox(policy.costLimitUsd)})을 초과합니다. 영상 길이 또는
              화질을 낮추거나 관리자에게 상한 조정을 요청해 주세요.
            </span>
            {step !== 1 && (
              <button
                type="button"
                disabled={studioBusy}
                onClick={() => changeStep(1)}
                className="inline-flex min-h-10 shrink-0 cursor-pointer items-center rounded-lg border border-amber-400 bg-white px-3.5 text-xs font-semibold text-[#92400E] hover:bg-amber-100/60 sm:h-9 sm:min-h-0"
              >
                1단계에서 화질·길이 조정 →
              </button>
            )}
          </div>
        )}

        {/* Inline Validation Alert */}
        {validationError && (
          <div
            id="studio-validation-error"
            role="alert"
            className="mb-5 rounded-xl border border-red-200 bg-red-50 px-5 py-3 text-sm font-medium text-[#C81E1E]"
          >
            {validationError}
          </div>
        )}

        {/* 전 단계 공용 3안 시안 생성 진행 배너 + 생성 취소 버튼 (Step 1/2/3 어디서 호출해도 실시간 안내) */}
        {generatingProposals && (
          <div
            role="status"
            aria-busy="true"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs font-semibold text-[#0F3D75]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="dot-pulse h-2 w-2 shrink-0 rounded-full bg-[#0F3D75]" aria-hidden="true" />
              <span>
                {proposalGenTick === 0
                  ? "1/3 단계: 장면 구성을 설계하고 있습니다… (무료 · 잠시만 기다려 주세요)"
                  : proposalGenTick === 1
                    ? "2/3 단계: 3가지 홍보 대본을 작성하고 있습니다… (창을 닫지 말고 잠시만 기다려 주세요)"
                    : "3/3 단계: 선택하신 학교 사진을 각 장면에 배치하고 있습니다… 거의 다 끝났습니다!"}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="tnum text-[#475569]">무료 (0원)</span>
              <button
                type="button"
                onClick={() => proposalAbortRef.current?.abort()}
                className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-sky-300 bg-white px-2.5 text-xs font-semibold text-[#0F3D75] hover:bg-sky-100/70"
              >
                생성 취소
              </button>
            </div>
          </div>
        )}

        {/* ========================================================================
            9. STEP 1 JSX: 좌측 입력 캔버스(프리셋·기본정보·대본·문서·사진) + 우측 스티키 미리보기·속성
           ======================================================================== */}
        {step === 1 && (
          <div className="grid grid-cols-1 gap-7 lg:grid-cols-12">
            {/* 9-1. 좌측 메인 입력 캔버스 (8/12 칼럼) */}
            <div className="surface-panel space-y-7 p-5 sm:p-7 lg:col-span-8">
              {/* 9-1-1. 시나리오 프리셋 빠른 채우기 (스토리·대화 / 학과·입시 / 기타 그룹 분리) */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-[#334155]">
                      시나리오 프리셋으로 빠르게 채우기
                    </span>
                    <span
                      title="선택 시 제목·내용·길이를 자동으로 채웁니다"
                      className="whitespace-nowrap rounded bg-slate-100 px-1.5 py-0.5 text-[0.6875rem] font-medium text-[#475569]"
                    >
                      선택 · 자동 채움
                    </span>
                  </div>
                  {currentUser?.role === "ADMIN" && (
                    <Link
                      href="/admin/settings?tab=presets"
                      className="inline-flex min-h-11 items-center text-xs font-semibold text-[#0F3D75] hover:underline sm:min-h-0"
                    >
                      프리셋 관리 →
                    </Link>
                  )}
                </div>
                {(() => {
                  const indexed = activePresets.map((p, i) => ({ p, i }));
                  const contestItems = indexed.filter((x) =>
                    String(x.p.code ?? "").startsWith("contest-"),
                  );
                  const storyItems = indexed.filter(
                    (x) =>
                      x.p.category === "STORY" &&
                      !String(x.p.code ?? "").startsWith("contest-"),
                  );
                  const deptItems = indexed.filter(
                    (x) =>
                      (x.p.category === "DEPT" || x.p.category === "ADMISSION") &&
                      !String(x.p.code ?? "").startsWith("contest-"),
                  );
                  const customItems = indexed.filter(
                    (x) =>
                      x.p.category === "CUSTOM" &&
                      !String(x.p.code ?? "").startsWith("contest-"),
                  );
                  const groups = [
                    { key: "contest", title: "공모전 추천", items: contestItems },
                    { key: "story", title: "스토리·대화", items: storyItems },
                    { key: "dept", title: "학과·입시", items: deptItems },
                    { key: "custom", title: "기타", items: customItems },
                  ].filter((g) => g.items.length > 0);
                  return (
                    <div className="space-y-2">
                      {groups.map((group) => (
                        <div key={group.key} className="flex flex-wrap items-center gap-1.5">
                          <span className="w-16 shrink-0 text-[0.6875rem] font-semibold text-[#64748B]">
                            {group.title}
                          </span>
                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                            {group.items.map(({ p, i }) => {
                              const isActive = activePresetIdx === i;
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  title={`${p.title} (${p.durationSec}초) — ${p.purpose}`}
                                  aria-pressed={isActive}
                                  onClick={() => requestPreset(i)}
                                  className={`inline-flex min-h-11 cursor-pointer items-center rounded-lg border px-2.5 py-1.5 text-[0.78125rem] font-semibold transition sm:min-h-0 ${
                                    isActive
                                      ? "border-[#0F3D75] bg-[#0F3D75]/10 text-[#0F3D75]"
                                      : "hairline-strong bg-[#F8FAFC] text-[#1E293B] hover:border-[#0F3D75] hover:bg-white hover:text-[#0F3D75]"
                                  }`}
                                >
                                  <span>{p.label}</span>
                                  {(p.photos?.length ?? 0) > 0 && (
                                    <span className="tnum ml-1.5 shrink-0 whitespace-nowrap rounded bg-white/80 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-[#0F3D75] ring-1 ring-[#0F3D75]/15">
                                      {`사진 ${p.photos!.length}`}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {/* 9-1-2. 기본 정보 입력 (영상 제목 · 학과/부서 · 전달할 핵심 내용) */}
              <div className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label
                        htmlFor="studio-title"
                        className="block text-xs font-semibold text-[#475569]"
                      >
                        영상 제목 <span className="text-[#C81E1E]">*</span>
                      </label>
                      <span
                        className={`tnum text-xs ${
                          title.length >= 110 ? "font-semibold text-[#B45309]" : "text-[#64748B]"
                        }`}
                      >
                        {title.length}/120자
                      </span>
                    </div>
                    <input
                      id="studio-title"
                      maxLength={120}
                      value={title}
                      aria-invalid={Boolean(validationError && !title.trim())}
                      aria-describedby={validationError ? "studio-validation-error" : undefined}
                      onChange={(e) => {
                        setTitle(e.target.value);
                        markDirty();
                      }}
                      placeholder="예: 2027 수시 1차 전액장학금 안내"
                      className={`h-11 w-full rounded-lg border px-3.5 text-base font-bold tracking-tight text-[#0F172A] placeholder:font-medium placeholder:text-[#64748B] focus:border-[#0F3D75] sm:text-lg ${
                        validationError && !title.trim()
                          ? "border-[#C81E1E] bg-red-50/40"
                          : "hairline-strong bg-white"
                      }`}
                    />
                  </div>
                  <div className="sm:w-44">
                    <label
                      htmlFor="studio-dept"
                      className="mb-1 block text-xs font-semibold text-[#4B5563]"
                    >
                      학과 · 부서
                    </label>
                    <Select
                      id="studio-dept"
                      aria-label="학과 · 부서"
                      value={dept}
                      onChange={(e) => {
                        setDept(e.target.value);
                        markDirty();
                      }}
                      wrapperClassName="w-full"
                    >
                      {dept && !(CNSU_DEPARTMENTS as readonly string[]).includes(dept) && (
                        <option value={dept}>{dept}</option>
                      )}
                      {CNSU_DEPARTMENTS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="studio-purpose"
                    className="mb-1.5 block text-xs font-semibold text-[#4B5563]"
                  >
                    전달할 핵심 내용
                  </label>
                  <textarea
                    id="studio-purpose"
                    rows={2}
                    maxLength={500}
                    value={purpose}
                    onChange={(e) => {
                      setPurpose(e.target.value);
                      markDirty();
                    }}
                    placeholder="수험생에게 꼭 알리고 싶은 일정·장학금·전형 강점을 한두 줄로 적어주세요"
                    className="w-full resize-none rounded-lg border hairline bg-[#F8FAFC] p-4 text-[0.9375rem] leading-relaxed placeholder:text-[#64748B] focus:border-[#0F3D75] focus:bg-white"
                  />
                  {/* v5.0: 충남도립대학교 14개 학과 스토리텔링 DNA 1클릭 채우기 카드 (Kling 직접 사용 대비 핵심 차별점) */}
                  {deptDna && (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200/80 bg-gradient-to-r from-[#EFF4FA] to-white px-3.5 py-2.5">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-[0.75rem] font-bold text-[#0F3D75]">
                          <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{deptDna.deptName} 공식 홍보 DNA</span>
                          <span className="font-normal text-[#475569]">· {deptDna.verifiedDeptFactKo}</span>
                        </div>
                        <p className="truncate text-xs text-[#334155]" title={deptDna.teenHookKo}>
                          추천 첫 3초 훅: “{deptDna.teenHookKo}”
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={studioBusy}
                        onClick={applyDepartmentDnaKickstart}
                        className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-[#0F3D75] px-3 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#0A2E5C] disabled:opacity-50"
                      >
                        <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>이 학과 DNA로 자동 채우기</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* 9-1-3. 대본 작성 방식 전환 (AI 자동 작성 vs 직접 입력 · 공백 제외 4.2자/초 분량 바) */}
              <div className="space-y-3 border-t hairline pt-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className="text-[0.9375rem] font-bold text-[#111827]">대본</span>
                    <div
                      role="group"
                      aria-label="대본 작성 방식"
                      className="inline-flex rounded-lg bg-[#EEF2F6] p-1 text-[0.8125rem]"
                    >
                      <button
                        type="button"
                        aria-pressed={scriptMode === "AI"}
                        onClick={() => {
                          setScriptMode("AI");
                          markDirty();
                        }}
                        className={`min-h-11 sm:min-h-0 cursor-pointer rounded-md px-3 py-2 sm:py-1 font-semibold transition ${
                          scriptMode === "AI" ? "bg-white text-[#111827] shadow-xs" : "text-[#4B5563]"
                        }`}
                      >
                        AI 작성
                      </button>
                      <button
                        type="button"
                        aria-pressed={scriptMode === "MANUAL"}
                        onClick={() => {
                          setScriptMode("MANUAL");
                          markDirty();
                        }}
                        className={`min-h-11 sm:min-h-0 cursor-pointer rounded-md px-3 py-2 sm:py-1 font-semibold transition ${
                          scriptMode === "MANUAL"
                            ? "bg-white text-[#111827] shadow-xs"
                            : "text-[#4B5563]"
                        }`}
                      >
                        직접 입력
                      </button>
                    </div>
                  </div>
                  {scriptMode === "MANUAL" && (
                    <span
                      className={`tnum text-[0.8125rem] font-semibold ${
                        charLen === 0
                          ? "text-[#475569]"
                          : charLen > limits.hardMax
                            ? "text-[#C81E1E]"
                            : charLen > limits.recommendedMax
                              ? "text-[#B45309]"
                              : charLen >= limits.recommendedMin
                                ? "text-[#157347]"
                                : "text-[#B45309]"
                      }`}
                    >
                      {charLen}/{limits.hardMax}자 (공백 제외) · 약 {estSec}초
                      {charLen > limits.recommendedMax && charLen <= limits.hardMax
                        ? " · 다소 빠름"
                        : ""}
                    </span>
                  )}
                </div>

                {scriptMode === "MANUAL" && (
                  <div className="space-y-2">
                    <label htmlFor="studio-script" className="sr-only">
                      직접 대본 입력
                    </label>
                    <textarea
                      id="studio-script"
                      rows={3}
                      maxLength={2000}
                      value={scriptText}
                      aria-invalid={charLen > limits.hardMax}
                      aria-describedby={
                        [
                          validationError ? "studio-validation-error" : null,
                          charLen > limits.hardMax ? "studio-script-overlimit" : null,
                        ]
                          .filter(Boolean)
                          .join(" ") || undefined
                      }
                      onChange={(e) => {
                        setScriptText(e.target.value);
                        markDirty();
                      }}
                      placeholder={`${durationSec}초 기준 공백 제외 권장 ${limits.recommendedMin}~${limits.recommendedMax}자 (장면당 16~20자) · 입력한 대본이 3단계 시안에 바로 반영됩니다`}
                      className="w-full resize-none rounded-lg border hairline bg-[#F8FAFC] p-4 text-[0.9375rem] leading-relaxed placeholder:text-[#64748B] focus:border-[#0F3D75] focus:bg-white"
                    />
                    <div className="relative h-1 w-full overflow-hidden rounded-full bg-[#EEF2F6]">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.min(100, Math.round((charLen / limits.hardMax) * 100))}%`,
                          backgroundColor:
                            charLen === 0
                              ? "#94A3B8"
                              : charLen > limits.hardMax
                                ? "#C81E1E"
                                : charLen > limits.recommendedMax
                                  ? "#B45309"
                                  : charLen >= limits.recommendedMin
                                    ? "#157347"
                                    : "#B45309",
                        }}
                      />
                    </div>
                    <div className="tnum flex justify-between text-[0.6875rem] text-[#6B7280]">
                      <span>
                        공백 제외 권장 {limits.recommendedMin}~{limits.recommendedMax}자 (초당 4.2자)
                      </span>
                      <span className={charLen > limits.hardMax ? "font-semibold text-[#C81E1E]" : ""}>
                        최대 {limits.hardMax}자
                      </span>
                    </div>
                    {charLen > limits.hardMax && (
                      <p
                        id="studio-script-overlimit"
                        role="alert"
                        className="text-xs font-medium text-[#C81E1E]"
                      >
                        {`최대 ${limits.hardMax}자를 ${charLen - limits.hardMax}자 초과했습니다. 대본을 조금 줄이거나 영상 길이를 늘려 주세요.`}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* 9-1-4. 참고 문서(최대 3건) 및 학교 사진(최대 6장) 드래그앤드롭 첨부 영역 (풀폭 스택 배치) */}
              <div className="space-y-6 border-t hairline pt-6">
                {/* 참고 문서 영역 (모집요강·학과 안내서 업로드 및 핵심 팩트 자동 추출) */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDocDragging(true);
                  }}
                  onDragLeave={() => setDocDragging(false)}
                  onDrop={handleDocDrop}
                  aria-busy={uploadingDoc}
                  className={`space-y-3 rounded-xl transition ${
                    docDragging ? "bg-[#0F3D75]/[0.05] p-2.5 ring-2 ring-[#0F3D75]/40" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <FileText className="h-4 w-4 text-[#4B5563]" aria-hidden="true" />
                      <span className="text-[0.9375rem] font-bold text-[#111827]">참고 문서</span>
                      <span className="tnum text-[0.8125rem] text-[#6B7280]">{documents.length}/3</span>
                      <InfoTip
                        label="참고 문서 안내"
                        text="모집요강·학과 안내서를 끌어다 놓거나 올리면 날짜·장학금·전형비율을 자동 추출해 대본에 반영합니다. (PDF·DOCX·HWP·HWPX·TXT, 15MB 이하)"
                      />
                    </div>
                    <input
                      ref={docInputRef}
                      type="file"
                      accept=".pdf,.docx,.hwp,.hwpx,.txt,.md"
                      className="hidden"
                      onChange={(e) => {
                        void handleDocFiles(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </div>

                  <div className="space-y-2 text-[0.8125rem]">
                    {documents.map((d) => (
                      <div key={d.id} className="surface-inset space-y-2 px-3.5 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate font-medium text-[#0F172A]">{d.name}</div>
                            <div className="text-xs text-[#157347]">
                              {`핵심 정보 ${d.facts.length}건 추출`}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={deletingDocId !== null || uploadingDoc || studioBusy}
                            onClick={() => {
                              if (deletingDocRef.current || uploadingDocRef.current || studioBusy) return;
                              setPendingDeleteDoc(d);
                            }}
                            aria-label={`${d.name} 삭제`}
                            className="flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center p-1 text-[#64748B] hover:text-[#C81E1E] disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-0 sm:min-w-0"
                          >
                            <X className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                        {d.facts.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {d.facts.slice(0, 3).map((fact) => (
                              <span
                                key={fact}
                                className="max-w-full truncate rounded-md bg-white px-2 py-0.5 text-[0.6875rem] font-medium text-[#334155] ring-1 ring-slate-200"
                              >
                                ✓ {fact}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                    {documents.length < 3 && (
                      <button
                        type="button"
                        disabled={uploadingDoc || deletingDocId !== null || studioBusy}
                        aria-busy={uploadingDoc || deletingDocId !== null}
                        onClick={() => docInputRef.current?.click()}
                        className={`w-full cursor-pointer rounded-lg border border-dashed py-3.5 text-[0.8125rem] font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${
                          docDragging
                            ? "border-[#0F3D75] bg-white text-[#0F3D75]"
                            : "hairline-strong text-[#4B5563] hover:bg-[#F8FAFC]"
                        }`}
                      >
                        {uploadingDoc
                          ? "문서 업로드 및 핵심 정보 추출 중…"
                          : docDragging
                            ? "여기에 문서를 놓으세요"
                            : "+ 문서 올리기 또는 끌어다 놓기"}
                      </button>
                    )}
                  </div>
                </div>

                {/* 학교 사진 영역 (초상권 동의 · EXIF 삭제 안내 · 순서 이동 · 장면 역할 · 한 줄 설명) */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setPhotoDragging(true);
                  }}
                  onDragLeave={() => setPhotoDragging(false)}
                  onDrop={handlePhotoDrop}
                  aria-busy={uploadingPhoto}
                  className={`space-y-3 rounded-xl transition ${
                    photoDragging ? "bg-[#0F3D75]/[0.05] p-2.5 ring-2 ring-[#0F3D75]/40" : ""
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <ImageIcon className="h-4 w-4 text-[#4B5563]" aria-hidden="true" />
                      <span className="text-[0.9375rem] font-bold text-[#111827]">사진</span>
                      <span className="tnum text-[0.8125rem] text-[#475569]">{photos.length}/6</span>
                      <InfoTip
                        label="학교 사진 안내"
                        text="실제 캠퍼스·실습실 사진을 최대 6장 선택할 수 있습니다. 1번 사진은 우측 미리보기에 바로 반영됩니다."
                      />
                    </div>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      위치정보 자동 삭제 · 교내 보안 저장
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-[#475569]">
                    실제 충남도립대 캠퍼스·실습실 사진을 고르고 한 줄 설명을 적으면 다음 단계의{" "}
                    <strong className="font-semibold text-[#0F3D75]">
                      대본 구성과 실제 영상 장면
                    </strong>
                    에 자동으로 반영됩니다.{" "}
                    <span className="text-[#64748B]">
                      (현수막·표지판 글자가 큰 사진은 AI 영상에서 글자가 깨질 수 있어 배경이 깔끔한 사진을 권장합니다.)
                    </span>
                  </p>

                  <div className="space-y-3">
                    {photos.length > 0 && (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {photos.map((p, idx) => {
                      const imgSrc = resolveMediaUrl(p.dataUrl || p.imageUrl);
                      const displayName = cleanPhotoDisplayName(p.name);
                      return (
                        <div
                          key={p.id}
                          className="surface-inset space-y-2 rounded-xl border hairline p-3"
                        >
                          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start">
                            <button
                              type="button"
                              onClick={() => setLightboxPhoto(p)}
                              aria-label={`${displayName} 크게 보기`}
                              className="relative aspect-video w-full shrink-0 cursor-pointer overflow-hidden rounded-lg border hairline sm:w-28"
                              style={{ backgroundColor: p.color }}
                            >
                              {imgSrc ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={imgSrc}
                                  alt={displayName}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <VideoThumbnail
                                  seed={idx + 1}
                                  baseColor={p.color}
                                  durationSec={durationSec}
                                  compact
                                />
                              )}
                              {idx === 0 && (
                                <span className="absolute top-1 left-1 z-10 rounded bg-[#0F3D75]/90 px-1.5 py-0.5 text-xs font-semibold text-white">
                                  대표
                                </span>
                              )}
                            </button>

                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex items-center justify-between gap-1">
                                <span
                                  title={displayName}
                                  className="truncate text-xs font-semibold text-[#0F172A]"
                                >
                                  {idx + 1}. {displayName}
                                </span>
                                <div className="flex shrink-0 items-center gap-0.5">
                                  {idx > 0 && (
                                    <button
                                      type="button"
                                      disabled={studioBusy}
                                      onClick={() => movePhoto(idx, -1)}
                                      aria-label={`${displayName} 앞으로 이동`}
                                      className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded border hairline bg-white text-[#475569] hover:border-[#0F3D75] hover:text-[#0F3D75] disabled:cursor-not-allowed disabled:opacity-45 sm:h-7 sm:w-7"
                                    >
                                      <ChevronUp className="h-3.5 w-3.5 sm:hidden" aria-hidden="true" />
                                      <ChevronLeft className="hidden h-3.5 w-3.5 sm:block" aria-hidden="true" />
                                    </button>
                                  )}
                                  {idx < photos.length - 1 && (
                                    <button
                                      type="button"
                                      disabled={studioBusy}
                                      onClick={() => movePhoto(idx, 1)}
                                      aria-label={`${displayName} 뒤로 이동`}
                                      className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded border hairline bg-white text-[#475569] hover:border-[#0F3D75] hover:text-[#0F3D75] disabled:cursor-not-allowed disabled:opacity-45 sm:h-7 sm:w-7"
                                    >
                                      <ChevronDown className="h-3.5 w-3.5 sm:hidden" aria-hidden="true" />
                                      <ChevronRight className="hidden h-3.5 w-3.5 sm:block" aria-hidden="true" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={studioBusy}
                                    onClick={() => removePhoto(p)}
                                    aria-label={`${displayName} 삭제`}
                                    className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded border hairline bg-white text-[#475569] hover:border-red-300 hover:text-[#C81E1E] disabled:cursor-not-allowed disabled:opacity-45 sm:h-7 sm:w-7"
                                  >
                                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <label htmlFor={`photo-tag-${p.id}`} className="sr-only">
                                  {displayName} 장면 역할
                                </label>
                                <Select
                                  id={`photo-tag-${p.id}`}
                                  aria-label={`${displayName} 장면 역할`}
                                  compact
                                  wrapperClassName="w-full max-w-[11rem] min-w-0"
                                  value={p.sceneTag ?? "CAMPUS_AERIAL"}
                                  onChange={(e) =>
                                    updatePhotoMeta(p.id, {
                                      sceneTag: e.target.value as PhotoSceneTag,
                                    })
                                  }
                                >
                                  {PHOTO_SCENE_TAGS.map((tag) => (
                                    <option key={tag.code} value={tag.code}>
                                      {tag.label}
                                    </option>
                                  ))}
                                </Select>
                                <span className="text-xs text-[#475569]">
                                  {PHOTO_SCENE_TAGS.find((t) => t.code === (p.sceneTag ?? "CAMPUS_AERIAL"))
                                    ?.hint ?? ""}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div>
                            <label htmlFor={`photo-desc-${p.id}`} className="sr-only">
                              {displayName} 한 줄 설명
                            </label>
                            <input
                              id={`photo-desc-${p.id}`}
                              type="text"
                              maxLength={300}
                              value={p.description ?? ""}
                              onChange={(e) =>
                                updatePhotoMeta(p.id, { description: e.target.value })
                              }
                              placeholder="사진 설명 (예: 예지관 2211호 IoT 실습실, 학생 실습 분위기)"
                              className="h-9 w-full rounded-md border hairline bg-white px-2.5 text-xs text-[#0F172A] placeholder:text-[#64748B] focus:border-[#0F3D75] sm:h-8"
                            />
                          </div>
                        </div>
                      );
                    })}
                      </div>
                    )}
                    {photos.length < 6 && (
                      <div className="space-y-2.5">
                        {/* v5.0: 1클릭 학과 공식 추천 DSLR 화보 자동 담기 (최상단 원클릭 CTA) */}
                        <button
                          type="button"
                          disabled={studioBusy || loadingDeptPhotos}
                          onClick={() => void handleAutoFillDeptPhotos(dept, false)}
                          className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#0F3D75]/35 bg-[#EFF4FA] px-3 py-2.5 text-xs font-bold text-[#0F3D75] transition hover:bg-[#0F3D75] hover:text-white disabled:cursor-wait disabled:opacity-60 sm:min-h-0"
                        >
                          <Wand2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            {loadingDeptPhotos
                              ? "공식 DSLR 화보 매칭 중…"
                              : `${dept && dept !== "충남도립대학교" ? `${dept} 공식 추천 화보` : "충남도립대 공식 추천 화보"} 4장 한 번에 자동 담기 (검증 완료)`}
                          </span>
                        </button>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <button
                            id="campus-photo-lib-btn"
                            type="button"
                            disabled={studioBusy}
                            onClick={() => {
                              setPhotoLibOpenerSelector("#campus-photo-lib-btn");
                              setPhotoLibraryOpen(true);
                            }}
                            className="flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#0F3D75]/25 bg-white py-3 text-xs font-semibold text-[#0F3D75] transition hover:bg-[#0F3D75]/[0.05] disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <FolderOpen className="h-4 w-4" aria-hidden="true" />
                            <span>충남도립대 공식 사진함 직접 고르기</span>
                          </button>
                          <button
                            type="button"
                            disabled={studioBusy}
                            aria-busy={uploadingPhoto}
                            onClick={() => {
                              if (!photoConsentConfirmed) {
                                setFileError(
                                  "내 PC 개인 사진 업로드 시 아래 '초상권·사용 동의' 확인란에 체크해 주세요. (공식 사진함은 동의 불필요)",
                                );
                                return;
                              }
                              setFileError(null);
                              photoInputRef.current?.click();
                            }}
                            aria-label="사진 파일 올리기 또는 끌어다 놓기"
                            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed py-3.5 text-xs font-medium transition disabled:cursor-wait disabled:opacity-60 ${
                              photoDragging
                                ? "border-[#0F3D75] bg-white text-[#0F3D75]"
                                : "hairline-strong text-[#475569] hover:bg-[#F8FAFC]"
                            }`}
                          >
                            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {uploadingPhoto
                                ? "업로드 중…"
                                : photoDragging
                                  ? "여기에 놓기"
                                  : "내 PC 사진 올리기"}
                            </span>
                          </button>
                        </div>
                        {/* 초상권 동의 확인 — PC 업로드용 보조 영역으로 하단 분리해 공식 사진 선택 흐름 방해 제거 */}
                        <div className="rounded-lg border hairline bg-[#F8FAFC] px-3 py-1.5 text-[0.6875rem] text-[#475569]">
                          <label className="inline-flex min-h-8 cursor-pointer items-center gap-2 font-medium text-[#334155] sm:min-h-0">
                            <input
                              type="checkbox"
                              checked={photoConsentConfirmed}
                              onChange={(e) => {
                                setPhotoConsentConfirmed(e.target.checked);
                                if (e.target.checked) setFileError(null);
                              }}
                              className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-slate-300 accent-[#0F3D75]"
                            />
                            <span>내 PC 사진 직접 업로드 시 초상권·사용 동의 확인 (공식 사진함은 사전 검증 완료)</span>
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {fileError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-[0.8125rem] font-medium text-[#C81E1E]"
                >
                  {fileError}
                </div>
              )}

              {/* Bottom Flow Buttons (무료 여부 명시) */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t hairline pt-5 text-sm">
                <button
                  type="button"
                  disabled={studioBusy}
                  onClick={() => goToStep(2)}
                  className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border hairline-strong bg-white px-5 font-semibold text-[#0F172A] hover:bg-[#EEF2F6] disabled:cursor-wait disabled:opacity-60 md:w-auto"
                >
                  <Sparkles className="h-4 w-4 text-[#0F3D75]" aria-hidden="true" />
                  <span>
                    {loadingClarify ? "AI 질문 준비 중…" : "AI 질문으로 내용 다듬기 (무료)"}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={studioBusy || estOverCostLimit}
                  title={estOverCostLimit ? step3SubmitDisabledReason : undefined}
                  onClick={goGenerateProposals}
                  className="hidden h-11 cursor-pointer items-center gap-1 rounded-lg bg-[#0F3D75] px-6 font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55 md:inline-flex"
                >
                  <span>
                    {generatingProposals
                      ? "3가지 대본 시안 생성 중…"
                      : "3가지 대본 시안 먼저 보기 (무료)"}
                  </span>
                  {!generatingProposals && <span aria-hidden="true">→</span>}
                </button>
              </div>
            </div>

            {/* 9-2. 우측 스티키 실시간 미리보기 및 영상 속성·비용 패널 (4/12 칼럼 · 768~900px 행정 PC 스크롤 + 예상 제작비 하단 고정) */}
            <div className="space-y-3 lg:sticky lg:top-[4.5rem] lg:col-span-4 lg:max-h-[calc(100dvh-5.5rem)] lg:self-start lg:overflow-y-auto lg:pr-1">
              {/* 실시간 프레임 미리보기 (본편 16:9·9:16 + 대표 사진 + AI 표기 + 자막 / 공식 엔딩카드 전환) */}
              <div className="space-y-2">
                {previewMode === "ending" ? (
                  <div
                    className={`relative flex flex-col items-center justify-center overflow-hidden rounded-xl border border-[#D4AF37]/40 p-4 text-center text-white shadow-md ${
                      aspectRatio === "9:16"
                        ? "mx-auto aspect-[9/16] w-full max-w-[160px]"
                        : "mx-auto aspect-video w-full lg:max-w-[300px]"
                    }`}
                    style={{
                      background: "linear-gradient(145deg, #0F2744 0%, #09182C 100%)",
                    }}
                  >
                    <span className="mb-1.5 rounded-full border border-[#D4AF37]/50 bg-[#D4AF37]/15 px-2 py-0.5 text-[0.625rem] font-semibold tracking-wide text-[#FDE68A]">
                      공식 엔딩카드 · 2.5초 (무료)
                    </span>
                    <div className="text-sm font-bold tracking-tight text-white">
                      충남도립대학교
                    </div>
                    <div className="mt-0.5 text-xs font-semibold text-[#FDE68A]">{dept}</div>
                    <div className="my-2 h-0.5 w-10 rounded-full bg-[#D4AF37]" />
                    <div className="text-[0.6875rem] font-medium text-white/90">
                      2027 신입생 수시 · 정시 모집
                    </div>
                    <div className="mt-0.5 text-[0.625rem] text-white/65">ipsi.cnsu.ac.kr</div>
                  </div>
                ) : (
                  <div
                    className={`relative flex flex-col justify-between overflow-hidden rounded-xl p-3.5 text-white shadow-md transition-colors ${
                      aspectRatio === "9:16"
                        ? "mx-auto aspect-[9/16] w-full max-w-[160px]"
                        : "mx-auto aspect-video w-full lg:max-w-[300px]"
                    }`}
                    style={
                      primaryPreviewPhoto
                        ? undefined
                        : {
                            background: "linear-gradient(135deg, #163052 0%, #0B111A 100%)",
                          }
                    }
                  >
                    {primaryPreviewPhoto && (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={primaryPreviewPhoto}
                          alt="대표 장면 미리보기"
                          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                        />
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/35"
                        />
                      </>
                    )}

                    <div className="tnum relative z-10 flex flex-wrap items-center justify-between gap-1 text-[0.625rem] text-white/95">
                      <span className="rounded bg-black/60 px-1.5 py-0.5 font-medium backdrop-blur-xs">
                        {durationSec}초 · {aspectRatio} · {resolution}
                      </span>
                      {(policy.enforceAiWatermark || showAiWatermark) && (
                        <span
                          title={policy.aiWatermarkText || "AI 생성 영상"}
                          className="max-w-full truncate rounded bg-black/60 px-1.5 py-0.5 font-medium backdrop-blur-xs"
                        >
                          {policy.aiWatermarkText || "AI 생성 영상"}
                        </span>
                      )}
                    </div>
                    <div className="relative z-10 text-center text-xs font-semibold text-white/85 drop-shadow-xs">
                      충남도립대학교 · {dept}
                    </div>
                    <div className="relative z-10 flex flex-col items-center gap-1">
                      {tvcfTemplate !== "none" && (
                        <span className="rounded-full bg-indigo-500/85 px-2 py-0.5 text-[0.625rem] font-bold text-white shadow-xs backdrop-blur-xs">
                          TVCF · {TVCF_TEMPLATES.find((t) => t.code === tvcfTemplate)?.label ?? tvcfTemplate}
                        </span>
                      )}
                      {subtitleStyle === "none" ? (
                        <span className="rounded-full bg-black/55 px-2.5 py-0.5 text-[0.6875rem] font-medium text-white/85">
                          자막 없음 (검수실 무료 추가)
                        </span>
                      ) : (
                        <span
                          className="line-clamp-2 max-w-[94%] overflow-hidden break-words rounded-md px-2.5 py-1 text-center text-xs leading-snug font-bold shadow-sm"
                          style={(() => {
                            const norm = normalizeSubtitleStyleCode(subtitleStyle);
                            switch (norm) {
                              case "cinema_serif":
                                return {
                                  backgroundColor: "transparent",
                                  color: "#F8F4EC",
                                  fontFamily: '"Gowun Batang", serif',
                                  textShadow: "0 2px 6px rgba(0,0,0,0.9)",
                                };
                              case "cinema_gradient":
                                return {
                                  background: "linear-gradient(to top, rgba(0,0,0,0.78), rgba(0,0,0,0.22))",
                                  color: "#FFFFFF",
                                  width: "100%",
                                };
                              case "glass_pill":
                                return {
                                  backgroundColor: "rgba(15, 23, 42, 0.72)",
                                  color: "#FFFFFF",
                                  borderRadius: "9999px",
                                  border: "1px solid rgba(255,255,255,0.24)",
                                };
                              case "cnsu_badge":
                                return {
                                  backgroundColor: "#0F3D75",
                                  color: "#FFFFFF",
                                  borderRadius: "8px",
                                };
                              case "shorts_pop":
                                return {
                                  backgroundColor: "transparent",
                                  color: "#FFFFFF",
                                  fontFamily: '"Black Han Sans", sans-serif',
                                  textShadow: "0 2px 0 #0B1220, 0 0 8px rgba(250,204,21,0.55)",
                                };
                              case "highlight_yellow":
                                return {
                                  backgroundColor: "#FACC15",
                                  color: "#111827",
                                  borderRadius: "6px",
                                };
                              case "dual_speaker":
                                return {
                                  backgroundColor: "rgba(15, 23, 42, 0.78)",
                                  color: "#F8FAFC",
                                  borderLeft: "3px solid #38BDF8",
                                };
                              default:
                                return {
                                  backgroundColor: "transparent",
                                  color: "#FFFFFF",
                                  textShadow: "0 2px 6px rgba(0,0,0,0.92)",
                                };
                            }
                          })()}
                        >
                          {liveSubtitleText}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Compact preview mode toggle */}
                <div className="flex items-center justify-center">
                  <div
                    role="group"
                    aria-label="미리보기 화면 전환"
                    className="inline-flex rounded-lg bg-[#EEF2F6] p-0.5 text-xs"
                  >
                    <button
                      type="button"
                      aria-pressed={previewMode === "main"}
                      onClick={() => setPreviewMode("main")}
                      className={`inline-flex min-h-11 cursor-pointer items-center rounded-md px-2.5 py-1 font-medium transition sm:min-h-0 ${
                        previewMode === "main"
                          ? "bg-white font-semibold text-[#0F172A] shadow-2xs"
                          : "text-[#64748B] hover:text-[#0F172A]"
                      }`}
                    >
                      본편 미리보기
                    </button>
                    <button
                      type="button"
                      aria-pressed={previewMode === "ending"}
                      onClick={() => setPreviewMode("ending")}
                      className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition sm:min-h-0 ${
                        previewMode === "ending"
                          ? "bg-white font-semibold text-[#0F172A] shadow-2xs"
                          : "text-[#64748B] hover:text-[#0F172A]"
                      }`}
                    >
                      <span>엔딩카드 미리보기</span>
                      {includeEndingCard && (
                        <span
                          aria-label="적용 중"
                          className="h-1.5 w-1.5 rounded-full bg-[#157347]"
                        />
                      )}
                    </button>
                  </div>
                </div>
                {previewMode === "ending" && (
                  <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border hairline bg-[#F8FAFC] px-3 py-2 text-xs">
                    <span className="font-medium text-[#334155]">
                      영상 끝에 공식 엔딩카드 포함{" "}
                      <span className="font-semibold text-[#157347]">(2.5초 · 무료)</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={includeEndingCard}
                      onChange={(e) => {
                        setIncludeEndingCard(e.target.checked);
                        markDirty(false);
                      }}
                      className="h-4 w-4 cursor-pointer accent-[#0F3D75]"
                    />
                  </label>
                )}
              </div>

              {/* Properties Panel (3 깔끔한 그룹 + 하단 예상 제작비 고정) */}
              <div className="surface-panel divide-y divide-hairline p-3.5 text-sm sm:p-4">
                {/* GROUP 1: 영상 규격 (길이 슬라이더 · 화질 · 비율) */}
                <div className="space-y-2.5 pb-2.5">
                  <DurationSlider
                    value={durationSec}
                    disabled={studioBusy}
                    onChange={(d) => {
                      setDurationSec(d);
                      markDirty();
                    }}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <span className="whitespace-nowrap text-[0.8125rem] font-medium text-[#334155]">
                      화질
                    </span>
                    <div
                      role="group"
                      aria-label="영상 화질 선택"
                      className="inline-flex rounded-lg bg-[#EEF2F6] p-0.5"
                    >
                      {VIDEO_RESOLUTIONS.map((resOpt) => (
                        <button
                          key={resOpt.code}
                          type="button"
                          aria-pressed={resolution === resOpt.code}
                          onClick={() => {
                            setResolution(resOpt.code);
                            markDirty(false);
                          }}
                          className={`tnum min-h-11 sm:min-h-0 cursor-pointer whitespace-nowrap rounded-md px-2.5 py-2 sm:py-1 text-[0.8125rem] font-medium transition ${
                            resolution === resOpt.code
                              ? "bg-white font-semibold text-[#0F172A] shadow-xs"
                              : "text-[#475569] hover:text-[#0F172A]"
                          }`}
                        >
                          {resOpt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="whitespace-nowrap text-[0.8125rem] font-medium text-[#334155]">
                      비율
                    </span>
                    <div
                      role="group"
                      aria-label="화면 비율 선택"
                      className="inline-flex rounded-lg bg-[#EEF2F6] p-0.5"
                    >
                      {ASPECT_RATIOS.map((ar) => (
                        <button
                          key={ar.code}
                          type="button"
                          aria-pressed={aspectRatio === ar.code}
                          onClick={() => {
                            setAspectRatio(ar.code);
                            markDirty();
                          }}
                          className={`tnum min-h-11 sm:min-h-0 cursor-pointer whitespace-nowrap rounded-md px-2.5 py-2 sm:py-1 text-[0.8125rem] font-medium transition ${
                            aspectRatio === ar.code
                              ? "bg-white font-semibold text-[#0F172A] shadow-xs"
                              : "text-[#475569] hover:text-[#0F172A]"
                          }`}
                        >
                          {ar.short}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* GROUP 2: 배경음악 · 시네마 자막 · TVCF 모션 (Kling 4.0 네이티브 음성 통합) */}
                <div className="space-y-2.5 py-2.5">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <label
                          htmlFor="studio-bgm"
                          className="whitespace-nowrap text-[0.8125rem] font-medium text-[#334155]"
                        >
                          배경음악
                        </label>
                        <InfoTip
                          label="배경음악 · Kling 자체 오디오 안내"
                          text="기본값(배경음악 없음)은 Kling 4.0이 영상 장면에 어울리는 한국어 음성·배경음악·환경음을 직접 함께 생성합니다. 특정 분위기를 고르면 Kling 음악 대신 로컬 GPU AI가 맞춤 연주곡을 작곡해 입힙니다 (무료)."
                        />
                      </div>
                      <Select
                        id="studio-bgm"
                        aria-label="배경음악"
                        compact
                        wrapperClassName="min-w-0 flex-1 sm:w-48 sm:flex-none"
                        value={bgmPreset}
                        onChange={(e) => {
                          setBgmPreset(e.target.value as BgmPresetCode);
                          markDirty(false);
                        }}
                      >
                        {BGM_PRESETS.map((b) => (
                          <option key={b.code} value={b.code}>
                            {b.label}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <p className="text-[0.6875rem] text-[#64748B]">
                      {bgmPreset === "none"
                        ? "기본값: Kling이 한국어 음성·배경음을 직접 자연스럽게 생성합니다."
                        : "분위기에 맞춰 매 영상 새 AI 연주곡을 작곡하고 대사 구간에서 자동 덕킹(볼륨 조절)합니다 (무료)."}
                    </p>
                    {tvcfTemplate !== "none" && bgmPreset === "none" && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1.5 text-[0.6875rem] text-indigo-950">
                        <span>
                          TVCF 모션에는 AI 자동 덕킹 배경음악을 얹으면 방송 광고 에너지가 훨씬 살아납니다 (무료).
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setBgmPreset("trendy_beat");
                            markDirty(false);
                          }}
                          className="shrink-0 cursor-pointer rounded-md bg-indigo-600 px-2 py-0.5 font-semibold text-white hover:bg-indigo-700"
                        >
                          경쾌한 숏폼 음악 적용
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      id="studio-subtitle-style-label"
                      htmlFor="studio-subtitle-style"
                      className="whitespace-nowrap text-[0.8125rem] font-medium text-[#334155]"
                    >
                      시네마 자막
                    </label>
                    <SubtitleStyleSelect
                      id="studio-subtitle-style"
                      ariaLabelledBy="studio-subtitle-style-label"
                      value={subtitleStyle}
                      disabled={studioBusy}
                      onChange={(st) => {
                        setSubtitleStyle(st);
                        setPreviewMode("main");
                        markDirty(false);
                      }}
                      className="min-w-0 flex-1 sm:w-48 sm:flex-none"
                    />
                  </div>

                  <div className="pt-1">
                    <TvcfTemplatePicker
                      value={tvcfTemplate}
                      disabled={studioBusy}
                      compact
                      onChange={(tpl) => {
                        setTvcfTemplate(tpl);
                        setPreviewMode("main");
                        markDirty(false);
                      }}
                    />
                  </div>

                  {/* v5.0: 시네마 색보정 룩 & 720p→1080p CAS 무료 마스터링 사전 지정 */}
                  <div className="space-y-2 rounded-lg border hairline bg-[#F8FAFC] p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="studio-color-look"
                        className="whitespace-nowrap text-xs font-semibold text-[#334155]"
                      >
                        시네마 색보정 (무료)
                      </label>
                      <Select
                        id="studio-color-look"
                        compact
                        wrapperClassName="min-w-0 flex-1 sm:w-44 sm:flex-none"
                        value={colorLook}
                        onChange={(e) => {
                          setColorLook(e.target.value as CinemaColorLookCode);
                          markDirty(false);
                        }}
                      >
                        <option value="auto">자동 추천 (템플릿 최적)</option>
                        <option value="clean_campus">클린 캠퍼스 (녹색 편향 제거)</option>
                        <option value="warm_golden">골든아워 웜 톤 (감성)</option>
                        <option value="cinema_2383">Kodak 2383 영화 색감</option>
                        <option value="vibrant_pop">비비드 팝 (숏폼 선명)</option>
                        <option value="none">보정 없음 (원본)</option>
                      </Select>
                    </div>
                    <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-[#334155]">
                      <span>
                        <strong>1080p CAS 무료 업스케일</strong>
                        <span className="ml-1 text-[0.6875rem] text-[#64748B]">
                          (720p 비용으로 1080p 초선명 출력)
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        checked={upscaleTo1080p}
                        onChange={(e) => {
                          setUpscaleTo1080p(e.target.checked);
                          markDirty(false);
                        }}
                        className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-[#0F3D75]"
                      />
                    </label>
                  </div>
                </div>

                {/* GROUP 3: 완료일 · 부가 옵션 (제어형 접이식 — 검증 오류 시 자동 펼침) */}
                <div className="py-2">
                  <button
                    type="button"
                    aria-expanded={advancedOptionsOpen}
                    aria-controls="studio-advanced-options-panel"
                    onClick={() => setAdvancedOptionsOpen((v) => !v)}
                    className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 text-left text-xs text-[#475569] hover:text-[#0F172A] sm:min-h-0"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-semibold text-[#334155]">완료일 · 부가 옵션</span>
                      <span className="tnum ml-2 text-[#64748B]">
                        {desiredPublishDate ? desiredPublishDate.slice(5) : "미정"} · AI표기{" "}
                        {policy.enforceAiWatermark || showAiWatermark ? "ON" : "OFF"} · 엔딩{" "}
                        {includeEndingCard ? "ON" : "OFF"}
                      </span>
                    </div>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#64748B] transition-transform ${
                        advancedOptionsOpen ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {advancedOptionsOpen && (
                  <div
                    id="studio-advanced-options-panel"
                    className="mt-3 space-y-3 border-t hairline pt-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="studio-publish-date"
                          className="whitespace-nowrap text-[0.8125rem] font-medium text-[#334155]"
                        >
                          희망 완료일
                        </label>
                        <input
                          id="studio-publish-date"
                          type="date"
                          min={todayKst}
                          value={desiredPublishDate}
                          aria-invalid={Boolean(desiredPublishDate && desiredPublishDate < todayKst)}
                          aria-describedby={
                            desiredPublishDate && desiredPublishDate < todayKst
                              ? "studio-publish-date-error"
                              : undefined
                          }
                          onChange={(e) => {
                            setDesiredPublishDate(e.target.value);
                            markDirty(false);
                          }}
                          onBlur={() => {
                            if (desiredPublishDate && desiredPublishDate < todayKst) {
                              setValidationError(
                                `희망 완료일은 오늘(${todayKst}) 이후 날짜로 선택해 주세요.`,
                              );
                            }
                          }}
                          className={`tnum h-9 rounded-lg border px-2.5 text-[0.8125rem] focus:border-[#0F3D75] ${
                            desiredPublishDate && desiredPublishDate < todayKst
                              ? "border-[#C81E1E] bg-red-50/40"
                              : "hairline-strong"
                          }`}
                        />
                      </div>
                      {desiredPublishDate && desiredPublishDate < todayKst && (
                        <p
                          id="studio-publish-date-error"
                          role="alert"
                          className="text-right text-xs font-medium text-[#C81E1E]"
                        >
                          {`오늘(${todayKst}) 이후 날짜를 선택해 주세요.`}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <label
                          htmlFor="studio-ai-watermark"
                          className="text-[0.8125rem] font-medium text-[#334155]"
                        >
                          AI 표기
                        </label>
                        <InfoTip
                          align="right"
                          label="AI 표기 정책 안내"
                          text="AI 기본법 제31조에 따라 영상 우측 상단에 AI 생성 안내 문구를 표시합니다."
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        {policy.enforceAiWatermark && (
                          <span className="rounded bg-[#0F3D75]/10 px-2 py-0.5 text-[0.6875rem] font-semibold text-[#0F3D75]">
                            필수 정책
                          </span>
                        )}
                        <input
                          id="studio-ai-watermark"
                          type="checkbox"
                          checked={policy.enforceAiWatermark ? true : showAiWatermark}
                          disabled={policy.enforceAiWatermark}
                          onChange={(e) => {
                            setShowAiWatermark(e.target.checked);
                            markDirty(false);
                          }}
                          className="h-4 w-4 accent-[#0F3D75] disabled:cursor-not-allowed"
                        />
                      </div>
                    </div>

                    {/* v2.19 공식 그래픽 엔딩카드 2.5초 ($0 FFmpeg 합성) */}
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="studio-ending-card"
                        className="cursor-pointer text-[0.8125rem] font-medium text-[#334155]"
                      >
                        공식 엔딩카드 (2.5초)
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-emerald-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-[#157347]">
                          무료
                        </span>
                        <input
                          id="studio-ending-card"
                          type="checkbox"
                          checked={includeEndingCard}
                          onChange={(e) => {
                            setIncludeEndingCard(e.target.checked);
                            if (e.target.checked) setPreviewMode("ending");
                            markDirty(false);
                          }}
                          className="h-4 w-4 cursor-pointer accent-[#0F3D75]"
                        />
                      </div>
                    </div>
                  </div>
                  )}
                </div>

                {/* KRW-First Cost Breakdown (무료/유료 경계 명확화 · 768px 노트북에서도 하단 고정 노출) */}
                <div className="space-y-1 pt-2.5 lg:sticky lg:bottom-0 lg:z-10 lg:-mx-4 lg:-mb-4 lg:rounded-b-2xl lg:border-t lg:border-slate-200/80 lg:bg-white/95 lg:px-4 lg:py-2.5 lg:backdrop-blur-xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[0.8125rem] font-semibold text-[#334155]">
                        {existingAccumulatedCost > 0 ? "누적 포함 예상 제작비" : "예상 제작비"}
                      </span>
                      <InfoTip
                        align="right"
                        side="top"
                        label="예상 제작비 안내"
                        text={`AI 질문과 3가지 대본 시안 비교는 무료(0원)입니다. 최종 3단계에서 '영상 제작 요청'을 확정할 때만 선택한 1안에 대해 ${resolution}(${durationSec}초) 제작비가 발생합니다. (${EXCHANGE_RATE_LABEL})`}
                      />
                    </div>
                    <span
                      className={`tnum text-base font-bold ${
                        estOverCostLimit ? "text-[#C81E1E]" : "text-[#0F3D75]"
                      }`}
                    >
                      {formatKrwApprox(estProjectedTotalCost)}
                    </span>
                  </div>
                  <div className="space-y-0.5 text-xs text-[#475569]">
                    {existingAccumulatedCost > 0 && (
                      <div className="tnum flex justify-between">
                        <span>기존 누적 제작비</span>
                        <span>{formatKrwApprox(existingAccumulatedCost)}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span>지금 단계 (AI 질문 · 3안 시안 비교)</span>
                      <strong className="font-semibold text-[#157347]">무료 (0원)</strong>
                    </div>
                    <div className="tnum flex justify-between">
                      <span>최종 영상 제작 요청 시 ({resolution})</span>
                      <span>{formatKrwApprox(estPendingAddCost)}</span>
                    </div>
                  </div>
                  {estOverCostLimit && (
                    <p role="alert" className="text-xs font-medium text-[#C81E1E]">
                      1건 최대 한도({formatKrwApprox(policy.costLimitUsd)}) 초과 — 화질 또는 길이를 낮춰 주세요.
                    </p>
                  )}
                  {!estOverCostLimit &&
                    currentUser?.role === "ADMIN" &&
                    resolution === "1080p" &&
                    policy.costLimitUsd < 15 && (
                      <p className="text-xs leading-snug text-[#475569]">
                        참고: 고화질 30초 제작 후 전체 재수정까지 쓰려면 시스템 설정의 건당 한도를 약 21,000원 이상으로 두는 것을 권장합니다.
                      </p>
                    )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================
            10. STEP 2 JSX: 10항목 AI 기획 코치 (멀티턴 맞춤 질문 · 문서 팩트 · 사진 보강)
           ======================================================================== */}
        {step === 2 && (
          <div className="mx-auto max-w-4xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight text-[#0F172A]">
                  <Sparkles className="h-5 w-5 text-[#0F3D75]" aria-hidden="true" />
                  <span>AI 기획 도우미 · 맞춤 질문</span>
                </h2>
                <span className="tnum rounded-full border hairline bg-white px-2.5 py-0.5 text-xs font-semibold text-[#475569]">
                  {`질문 ${coachTurn}/${coachMaxTurns}단계`}
                </span>
                <span
                  className={`tnum rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    liveCoachReady
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-[#0F3D75]/10 text-[#0F3D75]"
                  }`}
                >
                  {`완성도 ${liveCoachScore}%`}
                </span>
              </div>
              <button
                type="button"
                disabled={loadingClarify || generatingProposals || busyUpload || estOverCostLimit}
                title={estOverCostLimit ? step3SubmitDisabledReason : undefined}
                onClick={goGenerateProposals}
                className="inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center text-sm font-semibold text-[#475569] hover:text-[#0F172A] hover:underline disabled:cursor-not-allowed disabled:opacity-45"
              >
                질문 건너뛰고 시안 보기 <span aria-hidden="true">→</span>
              </button>
            </div>

            {/* 10-1. 10개 기획 핵심 항목 점검 카드 (미완료 항목 우선 표시, 완료 항목은 기본 접힘 + 비고정 항목 재선택 지원) */}
            <div className="surface-panel space-y-3.5 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-[#0F172A]">
                    영상 기획 핵심 항목 점검 (무료)
                  </div>
                  <p className="mt-0.5 text-xs text-[#475569]">
                    {liveCoachReady
                      ? "필수 항목이 모두 채워졌습니다. 아래 버튼으로 3가지 대본 시안을 무료로 만들어 보세요."
                      : "질문 2~3개에만 답해 주시면 AI가 대본과 장면 구성을 훨씬 정확하게 써 드립니다."}
                  </p>
                </div>
                {completedSlots.length > 0 && (
                  <button
                    type="button"
                    aria-expanded={showCompletedSlots}
                    aria-controls="studio-completed-slots"
                    onClick={() => setShowCompletedSlots((v) => !v)}
                    className="tnum inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-[#065F46] hover:bg-emerald-100/70 sm:min-h-0 sm:px-2.5"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {`완료 ${completedSlots.length}/${coachSlots.length} ${showCompletedSlots ? "접기 ▴" : "보기 ▾"}`}
                    </span>
                  </button>
                )}
              </div>

              {/* Progress bar */}
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
                role="progressbar"
                aria-label="기획 완성도"
                aria-valuenow={liveCoachScore}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    liveCoachReady ? "bg-emerald-600" : "bg-[#0F3D75]"
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, liveCoachScore))}%` }}
                />
              </div>

              {incompleteSlots.length > 0 && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {incompleteSlots.map((slot) => (
                    <div
                      key={slot.key}
                      className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-xs ${
                        slot.required
                          ? "border-amber-200 bg-amber-50/40"
                          : "hairline bg-[#F8FAFC]"
                      }`}
                    >
                      <Circle
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          slot.required ? "text-amber-500" : "text-slate-400"
                        }`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-[#0F172A]">
                            {humanizeCoachText(slot.label)}
                          </span>
                          {slot.required && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-800">
                              필수
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-xs text-[#475569]">
                          {humanizeCoachText(slot.hint)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {showCompletedSlots && completedSlots.length > 0 && (
                <div
                  id="studio-completed-slots"
                  className="grid grid-cols-1 gap-2 border-t hairline pt-3 sm:grid-cols-2"
                >
                  {completedSlots.map((slot) => {
                    const isSystemFixed =
                      slot.key === "formatAndBgm" || slot.key === "safetyAndCompliance";
                    return (
                      <div
                        key={slot.key}
                        className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/40 px-3 py-2 text-xs"
                      >
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[#0F172A]">
                              {humanizeCoachText(slot.label)}
                            </span>
                            {!isSystemFixed && (
                              <button
                                type="button"
                                disabled={studioBusy}
                                onClick={() => {
                                  setCoachSlots((prev) =>
                                    prev.map((item) =>
                                      item.key === slot.key
                                        ? { ...item, filled: false, value: "" }
                                        : item,
                                    ),
                                  );
                                  setQaSelected((prev) => {
                                    const next = { ...prev };
                                    delete next[slot.key];
                                    return next;
                                  });
                                  markDirty();
                                  showToast(
                                    `'${humanizeCoachText(slot.label)}' 항목을 비웠습니다. 아래에서 원하시는 방향을 직접 입력하거나 다시 점검해 보세요.`,
                                  );
                                }}
                                className="shrink-0 cursor-pointer text-[0.6875rem] font-semibold text-[#0F3D75] hover:underline disabled:opacity-45"
                              >
                                다시 선택
                              </button>
                            )}
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-xs text-[#475569]">
                            {humanizeCoachText(slot.value)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 10-2. 첨부 문서에서 자동 추출된 핵심 팩트 선택 칩 (영상 대본 반영 여부 토글) */}
            {allDocFacts.length > 0 && (
              <div className="surface-panel space-y-3 p-5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-bold text-[#0F3D75]">
                    <span>문서에서 찾은 주요 내용</span>
                    <InfoTip
                      label="문서 추출 정보 안내"
                      text="첨부한 문서에서 찾은 핵심 정보입니다. 영상에 넣을 항목만 선택해 주세요."
                    />
                  </div>
                  <span className="text-xs text-[#475569]">
                    추천 항목이 자동 선택되어 있으며 필요에 따라 조정할 수 있습니다.
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {allDocFacts.map((fact) => {
                    const checked = selectedFacts.includes(fact);
                    return (
                      <button
                        key={fact}
                        type="button"
                        aria-pressed={checked}
                        onClick={() => {
                          setSelectedFacts((prev) =>
                            checked ? prev.filter((x) => x !== fact) : [...prev, fact],
                          );
                          markDirty();
                        }}
                        className={`min-h-11 cursor-pointer rounded-lg border px-3 py-1.5 text-[0.8125rem] font-semibold sm:min-h-0 ${
                          checked
                            ? "border-[#0F3D75] bg-[#0F3D75]/10 text-[#0F3D75]"
                            : "hairline-strong bg-[#F8FAFC] text-[#475569]"
                        }`}
                      >
                        {checked ? "✓ " : ""}
                        {fact}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 10-3. Step 2 학교 사진 스트립 (공식 사진함/PC 추가 및 장면 역할·설명 즉시 편집) */}
            <div className="surface-panel space-y-3 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ImageIcon className="h-4 w-4 text-[#0F3D75]" aria-hidden="true" />
                  <span className="text-sm font-bold text-[#0F172A]">영상에 반영할 학교 사진</span>
                  <span className="tnum rounded-full bg-[#0F3D75]/10 px-2 py-0.5 text-xs font-bold text-[#0F3D75]">
                    {photos.length}/6장
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    id="step2-photo-lib-btn"
                    type="button"
                    disabled={studioBusy}
                    onClick={() => {
                      setPhotoLibOpenerSelector("#step2-photo-lib-btn");
                      setPhotoLibraryOpen(true);
                    }}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-md border border-[#0F3D75]/30 bg-[#0F3D75]/[0.06] px-2.5 py-1.5 font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/12 disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-[36px]"
                  >
                    <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>공식 사진함</span>
                  </button>
                  <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-md border hairline bg-[#F8FAFC] px-2.5 py-1.5 text-xs font-medium text-[#334155] sm:min-h-[36px]">
                    <input
                      type="checkbox"
                      disabled={studioBusy}
                      checked={photoConsentConfirmed}
                      onChange={(e) => {
                        setPhotoConsentConfirmed(e.target.checked);
                        if (e.target.checked) setFileError(null);
                      }}
                      className="h-3.5 w-3.5 cursor-pointer rounded border-slate-300 accent-[#0F3D75]"
                    />
                    <span>PC 사진 초상권 동의</span>
                  </label>
                  <button
                    type="button"
                    disabled={studioBusy || photos.length >= 6}
                    onClick={() => {
                      if (!photoConsentConfirmed) {
                        setFileError(
                          "내 PC 사진 업로드 전 'PC 사진 초상권 동의' 확인란에 체크해 주세요.",
                        );
                        showToast("내 PC 사진 업로드 전 'PC 사진 초상권 동의' 확인란에 체크해 주세요.", {
                          type: "warning",
                        });
                        return;
                      }
                      setFileError(null);
                      photoInputRef.current?.click();
                    }}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-md border hairline-strong bg-white px-2.5 py-1.5 font-semibold text-[#0F172A] hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-[36px]"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{uploadingPhoto ? "업로드 중…" : "내 PC 사진 추가"}</span>
                  </button>
                </div>
              </div>
              {fileError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#C81E1E]"
                >
                  {fileError}
                </div>
              )}

              {photos.length === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed hairline-strong bg-[#F8FAFC] px-4 py-3 text-xs text-[#475569]">
                  <span>
                    실제 충남도립대 캠퍼스·강의실 사진을 고르면 다음 단계 대본과 영상 장면에 실제 학교 모습이 자동 반영됩니다.
                  </span>
                  <button
                    type="button"
                    disabled={studioBusy}
                    onClick={() => {
                      setPhotoLibOpenerSelector("#step2-photo-lib-btn");
                      setPhotoLibraryOpen(true);
                    }}
                    className="shrink-0 cursor-pointer font-semibold text-[#0F3D75] hover:underline disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    공식 사진 둘러보기 →
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {photos.map((p, idx) => {
                      const imgSrc = resolveMediaUrl(p.dataUrl || p.imageUrl);
                      const displayName = cleanPhotoDisplayName(p.name);
                      return (
                        <div
                          key={p.id}
                          className="flex items-start gap-2.5 rounded-lg border hairline bg-[#F8FAFC] p-2.5"
                        >
                          <button
                            type="button"
                            onClick={() => setLightboxPhoto(p)}
                            aria-label={`${displayName} 크게 보기`}
                            className="relative aspect-video w-20 shrink-0 cursor-pointer overflow-hidden rounded-md border hairline"
                            style={{ backgroundColor: p.color }}
                          >
                            {imgSrc ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={imgSrc}
                                alt={displayName}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <VideoThumbnail
                                seed={idx + 1}
                                baseColor={p.color}
                                durationSec={durationSec}
                                compact
                              />
                            )}
                            <span className="tnum absolute top-0.5 left-0.5 rounded bg-black/75 px-1.5 py-0.5 text-xs font-bold text-white">
                              {idx + 1}
                            </span>
                          </button>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-center justify-between gap-1">
                              <span
                                title={displayName}
                                className="truncate text-xs font-semibold text-[#0F172A]"
                              >
                                {displayName}
                              </span>
                              <button
                                type="button"
                                disabled={studioBusy}
                                onClick={() => removePhoto(p)}
                                aria-label={`${displayName} 삭제`}
                                className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded text-[#475569] hover:text-[#C81E1E] disabled:cursor-not-allowed disabled:opacity-45 sm:h-7 sm:w-7"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                            <Select
                              aria-label={`${displayName} 역할 선택`}
                              compact
                              wrapperClassName="w-full"
                              disabled={studioBusy}
                              value={p.sceneTag ?? "CAMPUS_AERIAL"}
                              onChange={(e) =>
                                updatePhotoMeta(p.id, {
                                  sceneTag: e.target.value as PhotoSceneTag,
                                })
                              }
                            >
                              {PHOTO_SCENE_TAGS.map((tag) => (
                                <option key={tag.code} value={tag.code}>
                                  {tag.label}
                                </option>
                              ))}
                            </Select>
                            <input
                              type="text"
                              maxLength={300}
                              disabled={studioBusy}
                              aria-label={`${displayName} 설명 입력`}
                              value={p.description ?? ""}
                              onChange={(e) =>
                                updatePhotoMeta(p.id, { description: e.target.value })
                              }
                              placeholder="이 사진의 장소·분위기 설명 입력"
                              className="h-11 w-full rounded-md border hairline bg-white px-2 text-xs text-[#0F172A] placeholder:text-[#475569] focus:border-[#0F3D75] disabled:opacity-55 sm:h-8"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 10-4. 멀티턴 AI 기획 도우미 대화 기록 (최신 메시지 자동 스크롤 + 교직원 친화 문구 순화) */}
            {(interviewTurns.length > 0 || coachMessage) && (
              <div className="surface-panel space-y-2.5 p-4">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F3D75]">
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>AI 기획 도우미 대화 기록</span>
                </div>
                <div
                  ref={coachChatLogRef}
                  role="log"
                  aria-live="polite"
                  aria-label="AI 기획 도우미 대화 기록"
                  className="max-h-52 space-y-2 overflow-y-auto pr-1 text-[0.8125rem]"
                >
                  {interviewTurns.length > 0 ? (
                    interviewTurns.map((turn, idx) => (
                      <div
                        key={`${turn.role}-${idx}`}
                        className={`flex ${
                          turn.role === "user" ? "justify-end" : "justify-start"
                        }`}
                      >
                        <div
                          className={`max-w-[85%] rounded-xl px-3.5 py-2 leading-relaxed ${
                            turn.role === "user"
                              ? "bg-[#0F3D75] text-white"
                              : "border hairline bg-[#F8FAFC] text-[#0F172A]"
                          }`}
                        >
                          {humanizeCoachText(turn.content)}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="rounded-xl border hairline bg-[#F8FAFC] px-3.5 py-2 text-[#0F172A]">
                      {humanizeCoachText(coachMessage)}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Ready Banner */}
            {coachReady && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span>
                    기획 핵심 항목이 모두 준비되었습니다! 아래 버튼으로 3가지 대본 시안을 무료로 확인해 보세요.
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-4">
              {clarifyError && !loadingClarify && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#991B1B]"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="font-bold">AI 맞춤 질문을 불러오지 못했습니다</div>
                    <p className="text-xs text-[#7F1D1D]">{clarifyError}</p>
                  </div>
                  <button
                    type="button"
                    disabled={studioBusy}
                    onClick={() => {
                      lastStep2FingerprintRef.current = null;
                      setClarifyError(null);
                      setClarifyRetrySeq((n) => n + 1);
                    }}
                    className="inline-flex min-h-11 sm:min-h-9 shrink-0 cursor-pointer items-center rounded-lg bg-[#0F3D75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    AI 질문 다시 불러오기
                  </button>
                </div>
              )}
              {loadingClarify && coachSlots.length === 0 ? (
                <div
                  role="status"
                  aria-busy="true"
                  className="surface-panel space-y-3 p-6 text-center text-sm text-[#475569]"
                >
                  <div className="mx-auto h-5 w-56 animate-pulse rounded bg-[#E2E8F0]" />
                  <div className="mx-auto h-10 w-full max-w-md animate-pulse rounded-lg bg-[#F1F5F9]" />
                  <p className="text-xs font-medium text-[#475569]">
                    AI 기획 도우미가 입력하신 내용을 분석해 맞춤 질문을 준비하고 있습니다…
                  </p>
                </div>
              ) : (
                clarifyQuestions.map((q) => {
                  const picked = qaSelected[q.id] ?? [];
                  const selectedIdx =
                    q.mode === "single"
                      ? Math.max(
                          0,
                          q.chips.findIndex((c) => picked.includes(c)),
                        )
                      : 0;
                  return (
                    <div key={q.id} className="surface-panel space-y-3 p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[0.9375rem] font-bold text-[#0F172A]">
                          {humanizeCoachText(q.question)}
                        </div>
                        <span className="rounded-md bg-[#F8FAFC] px-2 py-0.5 text-xs font-medium text-[#475569]">
                          {q.hint}
                        </span>
                      </div>
                      <div
                        role={q.mode === "single" ? "radiogroup" : "group"}
                        aria-label={humanizeCoachText(q.question)}
                        className="flex flex-wrap gap-2 text-[0.8125rem]"
                      >
                        {q.chips.map((chip, cIdx) => {
                          const on = picked.includes(chip);
                          const displayChip = humanizeCoachText(chip);
                          const handleSingleArrowKey = (e: KeyboardEvent<HTMLButtonElement>) => {
                            if (q.mode !== "single") return;
                            const len = q.chips.length;
                            let nextIdx: number | null = null;
                            if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                              nextIdx = (cIdx + 1) % len;
                            } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                              nextIdx = (cIdx - 1 + len) % len;
                            } else if (e.key === "Home") {
                              nextIdx = 0;
                            } else if (e.key === "End") {
                              nextIdx = len - 1;
                            }
                            if (nextIdx !== null) {
                              e.preventDefault();
                              const nextChip = q.chips[nextIdx];
                              setQaSelected((prev) => ({ ...prev, [q.id]: [nextChip] }));
                              markDirty();
                              clarifyRadioRefs.current[q.id]?.[nextIdx]?.focus();
                            }
                          };
                          return (
                            <button
                              key={chip}
                              ref={(el) => {
                                if (!clarifyRadioRefs.current[q.id]) {
                                  clarifyRadioRefs.current[q.id] = [];
                                }
                                clarifyRadioRefs.current[q.id][cIdx] = el;
                              }}
                              type="button"
                              role={q.mode === "single" ? "radio" : undefined}
                              aria-checked={q.mode === "single" ? on : undefined}
                              aria-pressed={q.mode === "multi" ? on : undefined}
                              tabIndex={q.mode === "single" ? (cIdx === selectedIdx ? 0 : -1) : 0}
                              onKeyDown={handleSingleArrowKey}
                              onClick={() => {
                                if (q.mode === "single") {
                                  setQaSelected((prev) => ({ ...prev, [q.id]: [chip] }));
                                  markDirty();
                                  return;
                                }
                                if (on) {
                                  setQaSelected((prev) => ({
                                    ...prev,
                                    [q.id]: (prev[q.id] ?? []).filter((x) => x !== chip),
                                  }));
                                  markDirty();
                                  return;
                                }
                                if (picked.length >= q.maxSelect) {
                                  showToast(`최대 ${q.maxSelect}개까지 선택할 수 있습니다.`, {
                                    type: "warning",
                                  });
                                  return;
                                }
                                setQaSelected((prev) => {
                                  const cur = prev[q.id] ?? [];
                                  if (cur.includes(chip) || cur.length >= q.maxSelect) return prev;
                                  return { ...prev, [q.id]: [...cur, chip] };
                                });
                                markDirty();
                              }}
                              className={`min-h-11 cursor-pointer rounded-lg border px-3.5 py-2 text-left font-semibold transition sm:min-h-0 ${
                                on
                                  ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                                  : "hairline-strong bg-white text-[#0F172A] hover:bg-[#EEF2F6]"
                              }`}
                            >
                              {displayChip}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* 10-5. 자유 답변 입력(한글 IME 조합 중 Enter 전송 방지) · 다음 점검 · 남은 항목 AI 자동 완성 */}
            <div className="surface-panel space-y-3 p-4">
              <label
                htmlFor="coach-free-text"
                className="block text-xs font-bold text-[#334155]"
              >
                추가 요청 · 직접 답변 입력 (선택)
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="coach-free-text"
                  type="text"
                  maxLength={500}
                  value={coachFreeText}
                  onChange={(e) => {
                    setCoachFreeText(e.target.value);
                    markDirty();
                  }}
                  onKeyDown={(e) => {
                    // [WHY] 한글 IME 조합 중(`isComposing` 또는 `keyCode === 229`) Enter 키를 누를 때
                    // 조합 확정 직후 중복 전송이 발생하는 브라우저 이슈를 차단합니다.
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === "Enter" && !e.shiftKey && !loadingClarify) {
                      e.preventDefault();
                      void runPromptCoachTurn();
                    }
                  }}
                  placeholder="예: 1번 본관 사진은 첫 장면에 넣고, 3번 실습실은 선배가 밝게 안내하는 느낌으로"
                  className="h-11 sm:h-10 flex-1 rounded-lg border hairline-strong bg-white px-3 text-sm text-[#0F172A] focus:border-[#0F3D75]"
                />
                <button
                  type="button"
                  disabled={loadingClarify || generatingProposals}
                  onClick={() => void runPromptCoachTurn()}
                  className="inline-flex h-11 sm:h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#0F3D75]/40 bg-[#0F3D75]/[0.05] px-4 text-xs font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/12 disabled:cursor-wait disabled:opacity-55"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {loadingClarify
                      ? "점검 중…"
                      : pendingChipCount > 0
                        ? `선택 ${pendingChipCount}건 반영 · 다음 점검`
                        : "답변 반영하고 다음 점검"}
                  </span>
                </button>
              </div>
              {coachScore < 100 && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[#475569]">
                  <span>모든 항목을 직접 고르기 번거롭다면 AI 추천으로 한 번에 완성할 수 있습니다.</span>
                  <button
                    type="button"
                    disabled={loadingClarify || generatingProposals}
                    onClick={() => void runPromptCoachTurn({ autoFillRemaining: true })}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md border hairline-strong bg-white px-3 py-1.5 font-semibold text-[#334155] hover:border-[#0F3D75]/40 hover:text-[#0F3D75] disabled:opacity-50 sm:min-h-0"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>남은 항목 AI 추천으로 자동 완성</span>
                  </button>
                </div>
              )}
            </div>

            {/* Collapsed Expert-Only Prompt Preview (Hidden by Default for Non-Developers) */}
            {refinedPromptPreview && (
              <details className="surface-panel group overflow-hidden border hairline text-xs">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between bg-[#F8FAFC] px-4 py-3 font-semibold text-[#475569] hover:text-[#0F172A] sm:min-h-0">
                  <span className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[#0F3D75]" aria-hidden="true" />
                    <span>전문가용 상세 지시서 보기 (자동 작성됨 · 수정 불필요)</span>
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-[#475569] group-open:hidden">
                    펼치기 ▾
                  </span>
                  <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-[#475569] group-open:inline">
                    접기 ▴
                  </span>
                </summary>
                <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap border-t hairline bg-[#0F172A] p-4 font-mono text-xs leading-relaxed text-slate-100">
                  {humanizeCoachText(refinedPromptPreview)}
                </pre>
              </details>
            )}

            <div className="hidden justify-between pt-2 text-sm md:flex">
              <button
                type="button"
                disabled={studioBusy}
                onClick={() => changeStep(1)}
                className="h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-5 font-semibold text-[#0F172A] hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span aria-hidden="true">← </span>이전
              </button>
              <button
                type="button"
                disabled={studioBusy || estOverCostLimit}
                title={estOverCostLimit ? step3SubmitDisabledReason : undefined}
                onClick={goGenerateProposals}
                className="h-11 cursor-pointer rounded-lg bg-[#0F3D75] px-6 font-semibold text-white shadow-xs hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-55"
              >
                {generatingProposals
                  ? "3가지 대본 시안 생성 중…"
                  : "3가지 대본 시안 만들기 (무료)"}
                {!generatingProposals && <span aria-hidden="true"> →</span>}
              </button>
            </div>
          </div>
        )}

        {/* ========================================================================
            11. STEP 3 JSX: 3안(A/B/C) 스토리보드 비교 · 5초 컷별 대본/사진/연출 편집 · 최종 제작 요청
           ======================================================================== */}
        {step === 3 && !activeProposal && (
          <div className="surface-panel mx-auto max-w-xl space-y-4 p-10 text-center">
            <h2 className="text-lg font-bold text-[#111827]">생성된 AI 시안이 아직 없습니다</h2>
            <p className="text-sm text-[#475569]">
              1단계 입력 내용을 바탕으로 3가지 시안을 먼저 생성한 뒤 원하는 구성을 선택해 주세요.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={studioBusy}
                onClick={() => changeStep(1)}
                className="h-10 cursor-pointer rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#111827] hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-50"
              >
                1단계로 돌아가기
              </button>
              <button
                type="button"
                disabled={studioBusy || estOverCostLimit}
                title={estOverCostLimit ? step3SubmitDisabledReason : undefined}
                onClick={goGenerateProposals}
                className="min-h-11 cursor-pointer rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-50 sm:h-10 sm:min-h-0"
              >
                {generatingProposals ? "시안 생성 중…" : "3가지 시안 만들기 (무료)"}
              </button>
            </div>
          </div>
        )}

        {step === 3 && activeProposal && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-xl font-bold tracking-tight">시안 선택</h2>
                  <InfoTip
                    label="시안 선택 안내"
                    text="기획 AI로 3가지 장면 구성을 먼저 비교한 뒤, 선택한 1안만 AI 영상으로 제작합니다. 완성 후에도 마음에 안 드는 장면만 골라 다시 만들 수 있습니다."
                  />
                </div>
                <span className="tnum rounded-full bg-[#0F3D75]/10 px-2.5 py-0.5 text-xs font-semibold text-[#0F3D75]">
                  {`${durationSec}초 (${activeProposal.scenes.length}장면 · 5초 단위 편집) · ${resolution === "1080p" ? "고화질 1080p" : "표준 720p"} · ${aspectRatio === "9:16" ? "세로형" : "가로형"}`}
                </span>
              </div>
              <button
                type="button"
                disabled={studioBusy}
                onClick={() => changeStep(1)}
                className="inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center text-sm font-semibold text-[#4B5563] hover:text-[#111827] hover:underline disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span aria-hidden="true">← </span>입력 수정
              </button>
            </div>

            {(proposalsStale || proposalSceneCountMismatch) && (
              <div
                role="status"
                aria-live="polite"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900"
              >
                <span>
                  1·2단계 입력(영상 길이 {durationSec}초 → 5초×{cutCount}장면 등)이 변경되었습니다. 새
                  설정에 맞춰 시안을 다시 생성할 수 있습니다.
                </span>
                <button
                  type="button"
                  disabled={studioBusy || estOverCostLimit}
                  title={estOverCostLimit ? step3SubmitDisabledReason : undefined}
                  onClick={goGenerateProposals}
                  className="min-h-11 cursor-pointer rounded-lg bg-[#0F3D75] px-4 text-xs font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-50 sm:h-9 sm:min-h-0"
                >
                  {generatingProposals ? "생성 중…" : "시안 새로 만들기 (무료)"}
                </button>
              </div>
            )}

            {/* 11-1. A/B/C 3안 비교 라디오 카드 그룹 (키보드 방향키 탐색 · 대본 1줄 요약 · 썸네일 스트립) */}
            <div
              role="radiogroup"
              aria-label="3가지 시안 선택"
              className="grid grid-cols-1 gap-5 lg:grid-cols-3"
            >
              {proposals.map((pr, pIdx) => {
                const selected = pr.id === activeProposal.id;
                const stripCols = pr.scenes.length <= 2 ? "grid-cols-2" : "grid-cols-3";
                return (
                  <div
                    key={pr.id}
                    ref={(el) => {
                      proposalRadioRefs.current[pIdx] = el;
                    }}
                    role="radio"
                    aria-checked={selected}
                    aria-labelledby={`prop-title-${pr.id}`}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => {
                      if (pr.id !== selectedPropId) {
                        setSelectedPropId(pr.id);
                        if (!dirty) setDirty(true);
                      }
                    }}
                    onKeyDown={(e) => handleProposalRadioKeyDown(e, pIdx)}
                    className={`surface-panel cursor-pointer space-y-3 p-5 transition ${
                      selected
                        ? "border-[#0F3D75] ring-2 ring-[#0F3D75]/20"
                        : "hover:border-[#0F3D75]/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div
                        id={`prop-title-${pr.id}`}
                        className="flex min-w-0 flex-wrap items-center gap-1.5"
                      >
                        <span className="rounded bg-[#0F3D75]/10 px-2 py-0.5 text-xs font-bold text-[#0F3D75]">
                          {pr.code}안
                        </span>
                        <span className="truncate text-base font-bold text-[#0F172A]">
                          {formatProposalTitle(pr.code, pr.name)}
                        </span>
                        <span className="tnum text-xs font-medium text-[#475569]">
                          · {pr.scenes.length}장면
                        </span>
                      </div>
                      <span
                        aria-hidden="true"
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                          selected ? "border-[#0F3D75]" : "border-slate-300"
                        }`}
                      >
                        {selected && <span className="h-2.5 w-2.5 rounded-full bg-[#0F3D75]" />}
                      </span>
                    </div>

                    {/* A/B/C 즉시 비교를 위한 장면별 핵심 대본 1줄 요약 (중복 썸네일 12장 폭주 해소) */}
                    <ul className="space-y-1.5 rounded-lg bg-[#F8FAFC] p-3 text-xs leading-relaxed text-[#0F172A]">
                      {pr.scenes.slice(0, 4).map((sc) => (
                        <li key={sc.sceneNo} className="flex items-start gap-2">
                          <span className="tnum shrink-0 rounded bg-white px-1.5 py-0.5 text-xs font-bold text-[#0F3D75] ring-1 ring-slate-200">
                            {sc.sceneNo}
                          </span>
                          <span className="line-clamp-1 flex-1">
                            {sc.narrationKo.trim() ? (
                              sc.narrationKo
                            ) : (
                              <span className="italic text-[#64748B]">(대본 입력 필요)</span>
                            )}
                          </span>
                        </li>
                      ))}
                      {pr.scenes.length > 4 && (
                        <li className="text-xs font-medium text-[#475569]">
                          + {pr.scenes.length - 4}개 장면 더 포함 (선택 후 아래에서 전체 편집)
                        </li>
                      )}
                    </ul>

                    {photos.length >= 1 && (
                      <div className={`grid ${stripCols} gap-1.5`}>
                        {pr.scenes.slice(0, 3).map((sc) => {
                          const mapped = sc.photoId ? photosById.get(sc.photoId) : undefined;
                          const imgSrc = resolveMediaUrl(
                            mapped?.dataUrl || mapped?.imageUrl || sc.imageUrl,
                          );
                          return (
                            <div
                              key={sc.sceneNo}
                              className={`relative overflow-hidden rounded-md bg-[#0B0F17] ${
                                aspectRatio === "9:16" ? "max-h-28" : ""
                              }`}
                            >
                              <VideoThumbnail
                                seed={pIdx * 6 + sc.sceneNo}
                                baseColor={mapped ? mapped.color : sc.bg}
                                imageUrl={imgSrc}
                                durationSec={VIDEO_CUT_SEC}
                                aspectRatio={aspectRatio}
                                verticalFrame={aspectRatio === "9:16"}
                                compact
                              />
                              <span className="tnum absolute top-1 left-1 z-10 rounded bg-black/70 px-1.5 py-0.5 text-xs font-semibold text-white">
                                {sc.sceneNo}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 11-2. 선택된 시안의 5초 컷별 상세 편집 · 실사 사진 연결 · 접이식 영문 화면 지시서 */}
            <div className="surface-panel space-y-5 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="text-base font-bold text-[#111827]">
                    {activeProposal.code}안 5초 장면별 편집 · 사진 연결 (총{" "}
                    {activeProposal.scenes.length}장면)
                  </h3>
                  <span
                    className={`tnum rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      activeProposalOverLimit
                        ? "bg-red-50 text-[#C81E1E] ring-1 ring-red-200"
                        : "bg-[#F8FAFC] text-[#4B5563]"
                    }`}
                  >
                    전체 {activeProposalTotalChars}/{limits.hardMax}자 (공백 제외) · 약{" "}
                    {activeProposalEstSec}초
                  </span>
                </div>
                <span className="tnum text-[0.8125rem] font-semibold text-[#4B5563]">
                  AI 영상 제작 예상 ({resolution === "1080p" ? "고화질 1080p" : "표준 720p"}){" "}
                  <strong className="text-[#0F3D75]">{formatKrwApprox(estVideoCost)}</strong>
                </span>
              </div>

              {/* v6.0 결제 전 $0 Pre-Flight 수험생·공모전 심사위원 AI 사전 진단 & 1클릭 대상급 스토리 자동 강화 바 */}
              {(() => {
                const audit = proposalAudits[activeProposal.id];
                const scoreTierClass =
                  !audit
                    ? "bg-slate-100 text-[#334155]"
                    : audit.appealScore >= 88
                      ? "bg-emerald-600 text-white"
                      : audit.appealScore >= 78
                        ? "bg-[#0F3D75] text-white"
                        : audit.appealScore >= 68
                          ? "bg-amber-500 text-white"
                          : "bg-rose-600 text-white";
                return (
                  <div className="rounded-xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/75 via-sky-50/55 to-white p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0F3D75]">
                            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>결제 전 AI 수험생·심사위원 사전 진단</span>
                          </span>
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[0.6875rem] font-bold text-emerald-800">
                            0원 무료
                          </span>
                          {audit && (
                            <span
                              className={`tnum rounded-full px-2.5 py-0.5 text-xs font-bold shadow-2xs ${scoreTierClass}`}
                            >
                              {audit.appealScore}/100 · {audit.grade}
                            </span>
                          )}
                          {boostScoreDelta && boostScoreDelta.proposalId === activeProposal.id && (
                            <span className="tnum rounded-full bg-emerald-50 px-2 py-0.5 text-[0.6875rem] font-bold text-emerald-700 ring-1 ring-emerald-200">
                              {boostScoreDelta.before}점 → {boostScoreDelta.after}점 강화됨
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#475569]">
                          유료 영상 제작 전에 고3 수험생·공모전 심사 기준으로 3초 훅, L-Cut 액션, 의상 일관성을 무료 진단하고 1클릭으로 대상급 스토리로 끌어올릴 수 있습니다.
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={auditingProposal || boostingProposal || studioBusy}
                          onClick={() => void handleAuditActiveProposal()}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#0F3D75]/30 bg-white px-3 text-xs font-semibold text-[#0F3D75] shadow-2xs transition hover:bg-[#0F3D75]/5 disabled:cursor-wait disabled:opacity-55"
                        >
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            {auditingProposal
                              ? "AI 심사 중…"
                              : audit
                                ? "다시 무료 심사"
                                : "AI 사전 심사 (0원)"}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={boostingProposal || auditingProposal || studioBusy}
                          onClick={() => void handleBoostActiveProposal()}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-3.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#0A2E5C] disabled:cursor-wait disabled:opacity-55"
                        >
                          <Wand2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            {boostingProposal
                              ? "스토리 강화 중…"
                              : "스토리 자동 강화 (0원)"}
                          </span>
                        </button>
                      </div>
                    </div>

                    {audit && (
                      <div className="mt-3 space-y-2.5 border-t border-indigo-200/60 pt-3 text-xs">
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                          {[
                            { label: "3초 훅", val: audit.hookPower },
                            { label: "스토리 공감", val: audit.storyEmotion },
                            { label: "몰입 액션", val: audit.visualAction },
                            { label: "입학 매력", val: audit.enrollDesire },
                            { label: "대학 정체성", val: audit.schoolIdentity },
                          ].map((m) => (
                            <div
                              key={m.label}
                              className="rounded-lg border hairline bg-white/90 px-2.5 py-1.5"
                            >
                              <div className="flex items-center justify-between text-[0.6875rem] text-[#475569]">
                                <span>{m.label}</span>
                                <span className="tnum font-bold text-[#0F172A]">{m.val}/20</span>
                              </div>
                              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className={`h-full rounded-full ${
                                    m.val >= 16
                                      ? "bg-emerald-500"
                                      : m.val >= 13
                                        ? "bg-[#0F3D75]"
                                        : "bg-amber-500"
                                  }`}
                                  style={{ width: `${Math.min(100, Math.round((m.val / 20) * 100))}%` }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem]">
                          <span
                            className={`rounded-md px-2 py-0.5 font-semibold ${
                              audit.lcutActionCount >= 1
                                ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                                : "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                            }`}
                          >
                            L-Cut 몰입 액션 {audit.lcutActionCount}/{audit.totalSceneCount}장면
                          </span>
                          <span
                            className={`rounded-md px-2 py-0.5 font-semibold ${
                              audit.wardrobeLocked
                                ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                                : "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                            }`}
                          >
                            {audit.wardrobeLocked ? "의상 일관성 잠금 OK" : "의상 고정 보강 권장"}
                          </span>
                          {audit.brochureWarnings.length > 0 && (
                            <span className="rounded-md bg-rose-50 px-2 py-0.5 font-semibold text-rose-700 ring-1 ring-rose-200">
                              안내문 표현 경고 {audit.brochureWarnings.length}건
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 gap-2 rounded-lg bg-white/85 p-2.5 ring-1 ring-slate-200/80 sm:grid-cols-2">
                          <div>
                            <div className="text-[0.6875rem] font-bold text-[#0F3D75]">
                              고3 수험생 솔직 반응
                            </div>
                            <p className="mt-0.5 leading-relaxed text-[#0F172A]">
                              “{audit.teenReaction}”
                            </p>
                          </div>
                          <div>
                            <div className="text-[0.6875rem] font-bold text-[#475569]">
                              공모전 심사 총평
                            </div>
                            <p className="mt-0.5 leading-relaxed text-[#334155]">
                              {audit.judgeVerdict}
                            </p>
                          </div>
                        </div>

                        {audit.topImprovements.length > 0 && (
                          <ul className="space-y-1 text-[0.75rem] text-[#334155]">
                            {audit.topImprovements.map((imp, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <span className="mt-0.5 font-bold text-indigo-600">•</span>
                                <span>{imp}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {(() => {
                const isThreeColGrid =
                  aspectRatio !== "9:16" &&
                  (activeProposal.scenes.length === 3 || activeProposal.scenes.length >= 5);
                return (
              <div
                className={`grid grid-cols-1 items-start gap-4 ${
                  activeProposal.scenes.length <= 2
                    ? "sm:grid-cols-2"
                    : isThreeColGrid
                      ? "sm:grid-cols-2 xl:grid-cols-3"
                      : aspectRatio === "9:16"
                        ? "lg:grid-cols-2"
                        : "sm:grid-cols-2"
                }`}
              >
                {activeProposal.scenes.map((sc, sIdx) => {
                  const mapped = sc.photoId ? photosById.get(sc.photoId) : undefined;
                  const imgSrc = resolveMediaUrl(
                    mapped?.dataUrl || mapped?.imageUrl || sc.imageUrl,
                  );
                  const sceneChars = countSpeechChars(sc.narrationKo);
                  const sceneSec = estimateSpeechSec(sc.narrationKo);
                  const sceneTooLong = sceneChars > SCRIPT_CUT_WARN_MAX;
                  const promptOpen = Boolean(openPromptScenes[sc.sceneNo]);
                  const cutStart = (sc.sceneNo - 1) * VIDEO_CUT_SEC;
                  const cutEnd = sc.sceneNo * VIDEO_CUT_SEC;
                  const rangeBadge =
                    sc.timeRangeLabel ??
                    `00:${String(cutStart).padStart(2, "0")}~00:${String(cutEnd).padStart(2, "0")}`;
                  const isVerticalCut = aspectRatio === "9:16";
                  const sceneTitleLabel = mapped
                    ? cleanPhotoDisplayName(mapped.name)
                    : humanizeCoachText(sc.label);

                  return (
                    <div
                      key={sc.sceneNo}
                      className="surface-inset flex flex-col gap-3 p-4 text-sm"
                    >
                      {/* Clean Card Header (장면명 헤더 배치로 9:16 썸네일 가림 제거) */}
                      <div className="flex items-center justify-between gap-2 border-b hairline pb-2.5">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="tnum shrink-0 rounded-md bg-[#0F3D75]/10 px-2 py-0.5 text-xs font-bold text-[#0F3D75]">
                            장면 {sc.sceneNo}
                          </span>
                          <span className="tnum shrink-0 text-xs font-medium text-[#64748B]">
                            {rangeBadge}
                          </span>
                          {(() => {
                            const spk = String(sc.speaker ?? "").toUpperCase();
                            const isLcut = spk === "NARRATOR";
                            const hasDialogueB = activeProposal.scenes.some(
                              (item) => String(item.speaker ?? "").toUpperCase() === "B",
                            );
                            const toggleSceneSpeaker = () => {
                              const nextSpeaker: "NARRATOR" | "A" | "B" = isLcut
                                ? "A"
                                : spk === "A" && hasDialogueB
                                  ? "B"
                                  : "NARRATOR";
                              const nextLabel =
                                nextSpeaker === "NARRATOR"
                                  ? null
                                  : nextSpeaker === "B"
                                    ? "화자 B"
                                    : "정면 발화";
                              setProposals((prev) =>
                                prev.map((p) =>
                                  p.id !== activeProposal.id
                                    ? p
                                    : {
                                        ...p,
                                        scenes: p.scenes.map((item, i) =>
                                          i === sIdx
                                            ? { ...item, speaker: nextSpeaker, speakerLabel: nextLabel }
                                            : item,
                                        ),
                                      },
                                ),
                              );
                              if (!dirty) setDirty(true);
                            };
                            if (isLcut) {
                              return (
                                <button
                                  type="button"
                                  onClick={toggleSceneSpeaker}
                                  title="클릭해 [몰입 액션 · L-Cut 보이스오버] ↔ [정면 발화] 연출을 바로 전환할 수 있습니다."
                                  className="shrink-0 cursor-pointer rounded-md bg-indigo-50 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-indigo-700 ring-1 ring-indigo-200 transition hover:bg-indigo-100"
                                >
                                  {sc.sceneNo > 1 ? "몰입 액션 · L-Cut ⇄" : "오프닝 보이스오버 ⇄"}
                                </button>
                              );
                            }
                            return (
                              <button
                                type="button"
                                onClick={toggleSceneSpeaker}
                                title="클릭해 [정면 발화] ↔ [몰입 액션 · L-Cut 보이스오버] 연출을 바로 전환할 수 있습니다."
                                className="shrink-0 cursor-pointer rounded-md bg-emerald-50 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-emerald-700 ring-1 ring-emerald-200 transition hover:bg-emerald-100"
                              >
                                {sc.speakerLabel || "정면 발화"} ⇄
                              </button>
                            );
                          })()}
                          <span
                            title={sceneTitleLabel}
                            className="truncate text-xs font-medium text-[#334155]"
                          >
                            · {sceneTitleLabel}
                          </span>
                        </div>
                        <span
                          className={`tnum shrink-0 text-xs font-medium ${
                            sceneTooLong ? "text-[#B45309] font-semibold" : "text-[#475569]"
                          }`}
                        >
                          {sceneChars}자 · {sceneSec}초
                        </span>
                      </div>

                      <div
                        className={`flex flex-col gap-3 ${
                          isThreeColGrid ? "" : "sm:flex-row sm:items-start"
                        }`}
                      >
                        {/* 3열 그리드에서는 풀폭 상단 썸네일로 대본 입력칸 폭 보호, 2열/세로형은 좌측 컴팩트 배치 */}
                        <div
                          className={
                            isVerticalCut
                              ? "relative mx-auto w-24 shrink-0 overflow-hidden rounded-lg bg-[#0B0F17] shadow-xs ring-1 ring-slate-900/10 sm:mx-0"
                              : isThreeColGrid
                                ? "relative w-full shrink-0 overflow-hidden rounded-lg bg-[#0B0F17]"
                                : "relative w-full shrink-0 overflow-hidden rounded-lg bg-[#0B0F17] sm:w-40"
                          }
                        >
                          <VideoThumbnail
                            seed={sc.sceneNo + 10}
                            baseColor={mapped ? mapped.color : sc.bg}
                            imageUrl={imgSrc}
                            durationSec={sc.durationSec ?? VIDEO_CUT_SEC}
                            aspectRatio={aspectRatio}
                            verticalFrame={isVerticalCut}
                            compact
                          />
                        </div>

                        {/* Cut Controls */}
                        <div className="min-w-0 flex-1 space-y-2.5">
                          <div>
                            <label
                              htmlFor={`scene-narration-${sc.sceneNo}`}
                              className="mb-1 block text-xs font-semibold text-[#475569]"
                            >
                              {sc.sceneNo}장면 한국어 대본 · 자막
                            </label>
                            <textarea
                              id={`scene-narration-${sc.sceneNo}`}
                              rows={isVerticalCut ? 3 : 2}
                              maxLength={500}
                              value={sc.narrationKo}
                              aria-invalid={sceneChars === 0}
                              aria-describedby={
                                sceneChars === 0 ? `scene-narration-err-${sc.sceneNo}` : undefined
                              }
                              onChange={(e) => {
                                const val = e.target.value;
                                setProposals((prev) =>
                                  prev.map((p) =>
                                    p.id !== activeProposal.id
                                      ? p
                                      : {
                                          ...p,
                                          scenes: p.scenes.map((item, i) =>
                                            i === sIdx ? { ...item, narrationKo: val } : item,
                                          ),
                                        },
                                  ),
                                );
                                if (!dirty) setDirty(true);
                                if (validationError) setValidationError(null);
                              }}
                              className={`w-full resize-none rounded-lg border p-2.5 text-[0.8125rem] leading-relaxed focus:border-[#0F3D75] ${
                                sceneChars === 0
                                  ? "border-[#C81E1E] bg-red-50/40"
                                  : "hairline bg-white"
                              }`}
                            />
                            {sceneChars === 0 && (
                              <p
                                id={`scene-narration-err-${sc.sceneNo}`}
                                role="alert"
                                className="mt-1 text-xs font-medium text-[#C81E1E]"
                              >
                                {sc.sceneNo}장면 대본을 입력해 주세요. 빈 대본은 영상 생성에 사용할 수 없습니다.
                              </p>
                            )}
                            {sceneTooLong && (
                              <p className="mt-1 text-xs font-medium text-[#B45309]">
                                5초 권장 분량(공백 제외 16~20자)을 넘어 말 속도가 빨라질 수 있습니다.
                              </p>
                            )}
                          </div>

                          <div>
                            <label
                              htmlFor={`scene-photo-${sc.sceneNo}`}
                              className="mb-1 block text-xs font-semibold text-[#475569]"
                            >
                              이 장면에 넣을 학교 사진
                            </label>
                            <Select
                              id={`scene-photo-${sc.sceneNo}`}
                              aria-label={`${sc.sceneNo}장면에 넣을 학교 사진`}
                              compact
                              wrapperClassName="w-full"
                              value={sc.photoId ?? ""}
                              onChange={(e) => {
                                const pid = e.target.value || null;
                                const pickedPhoto = pid ? photosById.get(pid) : undefined;
                                setProposals((prev) =>
                                  prev.map((p) =>
                                    p.id !== activeProposal.id
                                      ? p
                                      : {
                                          ...p,
                                          scenes: p.scenes.map((item, i) =>
                                            i === sIdx
                                              ? {
                                                  ...item,
                                                  photoId: pid,
                                                  imageUrl: pid ? pickedPhoto?.imageUrl : undefined,
                                                }
                                              : item,
                                          ),
                                        },
                                  ),
                                );
                                if (!dirty) setDirty(true);
                              }}
                            >
                              <option value="">AI가 장면에 맞춰 자동 생성</option>
                              {photos.map((ph) => (
                                <option key={ph.id} value={ph.id}>
                                  [{getPhotoSceneTagLabel(ph.sceneTag)}] {cleanPhotoDisplayName(ph.name)}
                                </option>
                              ))}
                            </Select>
                            {mapped && (
                              <div className="mt-1.5 flex items-start gap-1.5 rounded-md border hairline bg-white px-2.5 py-1.5 text-xs leading-snug text-[#475569]">
                                <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-[#334155]">
                                  {getPhotoSceneTagLabel(mapped.sceneTag)}
                                </span>
                                <span className="line-clamp-2">
                                  {mapped.description?.trim()
                                    ? mapped.description
                                    : `${cleanPhotoDisplayName(mapped.name)} 실사 반영`}
                                </span>
                              </div>
                            )}
                          </div>

                          {/* Collapsible Expert Visual Prompt */}
                          <div className="border-t hairline pt-2">
                            <button
                              type="button"
                              aria-expanded={promptOpen}
                              aria-controls={`scene-prompt-panel-${sc.sceneNo}`}
                              onClick={() =>
                                setOpenPromptScenes((prev) => ({
                                  ...prev,
                                  [sc.sceneNo]: !prev[sc.sceneNo],
                                }))
                              }
                              className="flex min-h-11 sm:min-h-0 w-full cursor-pointer items-center justify-between py-2 sm:py-0 text-xs font-medium text-[#475569] hover:text-[#0F3D75]"
                            >
                              <span>전문가용 화면 지시서 보기 (자동 작성됨 · 수정 불필요)</span>
                              <ChevronDown
                                aria-hidden="true"
                                className={`h-3.5 w-3.5 transition-transform ${
                                  promptOpen ? "rotate-180" : ""
                                }`}
                              />
                            </button>
                            {promptOpen && (
                              <div id={`scene-prompt-panel-${sc.sceneNo}`} className="mt-2 space-y-1.5">
                                <label htmlFor={`scene-prompt-${sc.sceneNo}`} className="sr-only">
                                  {`${sc.sceneNo}장면 화면 연출 상세 지시 (영문)`}
                                </label>
                                <textarea
                                  id={`scene-prompt-${sc.sceneNo}`}
                                  rows={3}
                                  maxLength={2000}
                                  value={sc.visualPromptEn ?? ""}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setProposals((prev) =>
                                      prev.map((p) =>
                                        p.id !== activeProposal.id
                                          ? p
                                          : {
                                              ...p,
                                              scenes: p.scenes.map((item, i) =>
                                                i === sIdx ? { ...item, visualPromptEn: val } : item,
                                              ),
                                            },
                                      ),
                                    );
                                    if (!dirty) setDirty(true);
                                  }}
                                  placeholder="이 5초 장면의 화면 연출 설명 (선택 입력)"
                                  className="w-full resize-none rounded-lg border hairline bg-white p-2 font-mono text-xs leading-relaxed text-[#374151] focus:border-[#0F3D75]"
                                />
                                <p className="text-xs leading-snug text-[#475569]">
                                  대학생 교복 오출력·화면 내 한글 깨짐 방지를 위해 안전 조건이 자동 적용됩니다.
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
                );
              })()}

              {/* Step 3 Bottom Primary CTA Row + Reassurance Note */}
              <div className="space-y-2 border-t hairline pt-5 text-sm">
                {step3SubmitDisabledReason && !studioBusy && (
                  <p role="status" className="hidden text-right text-xs font-semibold text-[#C81E1E] md:block">
                    {step3SubmitDisabledReason}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={studioBusy}
                    onClick={() => changeStep(2)}
                    className="h-11 w-full cursor-pointer rounded-lg border hairline-strong bg-white px-5 font-semibold text-[#0F172A] hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-50 md:w-auto"
                  >
                    <span aria-hidden="true">← </span>이전 (AI 질문)
                  </button>
                  <div className="hidden flex-wrap items-center gap-3 md:flex">
                    <span className="tnum text-[0.8125rem] text-[#475569]">
                      {activeProposal.code}안 · 5초×{activeProposal.scenes.length}장면 (
                      {resolution === "1080p" ? "고화질 1080p" : "표준 720p"}) ·{" "}
                      <strong className="text-[#0F172A]">예상 {formatKrwApprox(estVideoCost)}</strong>
                    </span>
                    <button
                      type="button"
                      disabled={step3SubmitBlocked}
                      title={step3SubmitDisabledReason}
                      onClick={() => {
                        if (!validateStep1() || step3SubmitBlocked) return;
                        setFinalSubmitConfirmOpen(true);
                      }}
                      className="h-11 cursor-pointer rounded-lg bg-[#0F3D75] px-6 font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {submitting ? "요청 중…" : `영상 제작 요청 (예상 ${formatKrwApprox(estVideoCost)})`}
                    </button>
                  </div>
                </div>
                <p className="text-left text-xs text-[#475569] md:text-right">
                  ※ 버튼을 눌러도 홈페이지에 바로 게시되지 않으며, 완성 후 검수 과정을 거칩니다. (실제 제작 전 최종 확인 창이 한 번 더 열립니다)
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ========================================================================
          12. 모바일 하단 고정 액션바 · 공용 숨김 파일 입력 · 모달 및 안전 확인 대화상자
         ======================================================================== */}

      {/* 12-1. 모바일 전용 하단 고정 주 CTA 바 (md 미만 뷰포트) */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t hairline bg-white/95 px-4 py-3 shadow-lg backdrop-blur-sm md:hidden">
        {step === 1 && (
          <button
            type="button"
            disabled={studioBusy || estOverCostLimit}
            title={estOverCostLimit ? step3SubmitDisabledReason : undefined}
            onClick={goGenerateProposals}
            className="h-11 w-full cursor-pointer rounded-lg bg-[#0F3D75] text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {generatingProposals ? "시안 생성 중…" : "3가지 대본 시안 보기 (무료) →"}
          </button>
        )}
        {step === 2 && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={studioBusy}
              onClick={() => changeStep(1)}
              className="h-11 cursor-pointer rounded-lg border hairline-strong bg-white text-sm font-semibold text-[#0F172A] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span aria-hidden="true">← </span>이전
            </button>
            <button
              type="button"
              disabled={studioBusy || estOverCostLimit}
              title={estOverCostLimit ? step3SubmitDisabledReason : undefined}
              onClick={goGenerateProposals}
              className="h-11 cursor-pointer rounded-lg bg-[#0F3D75] text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {generatingProposals ? "시안 생성 중…" : "3가지 시안 만들기 (무료)"}
            </button>
          </div>
        )}
        {step === 3 && (
          <div className="space-y-1.5">
            {!activeProposal ? (
              <button
                type="button"
                disabled={studioBusy || estOverCostLimit}
                onClick={goGenerateProposals}
                className="h-11 w-full cursor-pointer rounded-lg bg-[#0F3D75] text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {generatingProposals ? "시안 생성 중…" : "3가지 대본 시안 만들기 (무료)"}
              </button>
            ) : (
              <>
                {step3SubmitDisabledReason && !studioBusy && (
                  <p role="status" className="text-center text-xs font-semibold text-[#C81E1E]">
                    {step3SubmitDisabledReason}
                  </p>
                )}
                <button
                  type="button"
                  disabled={step3SubmitBlocked}
                  title={step3SubmitDisabledReason}
                  onClick={() => {
                    if (!validateStep1() || step3SubmitBlocked) return;
                    setFinalSubmitConfirmOpen(true);
                  }}
                  className="h-11 w-full cursor-pointer rounded-lg bg-[#0F3D75] text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {submitting ? "요청 중…" : `영상 제작 요청 (예상 ${formatKrwApprox(estVideoCost)})`}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* 12-2. Step 1·Step 2 공용 숨김 사진 업로드 입력 (단계 전환 시 언마운트되지 않도록 최상위에 상시 마운트) */}
      <input
        ref={photoInputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          void handlePhotoFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {/* 12-3. 충남도립대학교 공식 사진함 v2 모달 (www.cnsu.ac.kr 전체/학교 전체/14개 학과별) */}
      <CampusPhotoHubModal
        open={photoLibraryOpen}
        onClose={() => {
          setPhotoLibraryOpen(false);
          if (photoLibOpenerSelector && typeof document !== "undefined") {
            window.requestAnimationFrame(() => {
              const el = document.querySelector<HTMLElement>(photoLibOpenerSelector);
              el?.focus();
            });
          }
        }}
        activeDept={dept}
        selectedPhotos={photos}
        maxPhotos={6}
        isMockMode={isMockMode}
        onTogglePhoto={handleSelectOfficialAsset}
        onAutoPickRecommended={(assets, notice) => {
          const mapped: RequestPhoto[] = assets.slice(0, 6).map((asset, idx) => ({
            id: `ph-preset-${Date.now()}-${idx}`,
            name: asset.title.endsWith(".jpg") ? asset.title : `${asset.title}.jpg`,
            color: PHOTO_COLORS[idx % PHOTO_COLORS.length],
            imageUrl: asset.imageUrl,
            role: "I2V_REF" as RequestPhoto["role"],
            sceneTag: (asset.sceneTag as PhotoSceneTag) || "CLASSROOM_LAB",
            description: asset.description || asset.title,
          }));
          setPhotos(mapped);
          markDirty();
          if (notice) showToast(notice, { type: "success" });
        }}
      />

      {/* 12-4. 최종 유료 영상 제작 시작 전 확인 대화상자 (시안·비용·소요시간·검수 후 공개 안내) */}
      <ConfirmDialog
        open={finalSubmitConfirmOpen}
        onClose={() => setFinalSubmitConfirmOpen(false)}
        title="AI 홍보영상 제작을 시작할까요?"
        message={[
          `• 선택 시안: ${activeProposal?.code ?? "A"}안 · ${durationSec}초 (${resolution} · ${aspectRatio === "9:16" ? "세로형" : "가로형"})`,
          existingAccumulatedCost > 0
            ? `• 예상 제작비: 이번 추가 ${formatKrwApprox(estVideoCost)} (기존 누적 포함 총 ${formatKrwApprox(estProjectedTotalCost)} · 공식 엔딩카드 ${includeEndingCard ? "포함 · 무료" : "미포함"})`
            : `• 예상 제작비: ${formatKrwApprox(estVideoCost)} (공식 엔딩카드 ${includeEndingCard ? "포함 · 무료" : "미포함"})`,
          `• 소요 시간: ${durationSec <= 15 ? "약 2~3분" : durationSec <= 20 ? "약 3~4분" : "약 4~6분"} 걸리며, 진행 화면을 닫아도 서버에서 안전하게 제작됩니다.`,
          "• 대외 공개 안내: 완성되더라도 학교 홈페이지에 바로 올라가지 않으며, 검수 승인 과정을 거칩니다.",
        ].join("\n")}
        confirmLabel="영상 제작 시작"
        onConfirm={async () => {
          setFinalSubmitConfirmOpen(false);
          await handleFinalSubmit();
        }}
      />

      {/* 12-5. 첨부 사진 크게 보기 라이트박스 모달 */}
      <Modal
        open={Boolean(lightboxPhoto)}
        onClose={() => setLightboxPhoto(null)}
        title={lightboxPhoto ? cleanPhotoDisplayName(lightboxPhoto.name) : "사진 미리보기"}
        maxWidthClass="max-w-lg"
      >
        {lightboxPhoto && (
          <div className="space-y-3">
            <div
              className="flex aspect-video items-center justify-center overflow-hidden rounded-lg text-base font-bold text-white"
              style={{ backgroundColor: lightboxPhoto.color }}
            >
              {(() => {
                const safeLightboxSrc = resolveMediaUrl(
                  lightboxPhoto.dataUrl || lightboxPhoto.imageUrl,
                );
                return safeLightboxSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={safeLightboxSrc}
                    alt={lightboxPhoto.name}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <VideoThumbnail
                    seed={7}
                    baseColor={lightboxPhoto.color}
                    durationSec={durationSec}
                    labelOverlay={lightboxPhoto.name}
                  />
                );
              })()}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#334155]">
              <span className="rounded-md bg-[#0F3D75]/10 px-2 py-0.5 font-semibold text-[#0F3D75]">
                {getPhotoSceneTagLabel(lightboxPhoto.sceneTag)}
              </span>
              <span>
                {lightboxPhoto.description?.trim()
                  ? lightboxPhoto.description
                  : "설명이 아직 입력되지 않았습니다."}
              </span>
            </div>
          </div>
        )}
      </Modal>

      {/* 12-6. 미저장 이탈 보호 확인 대화상자 (임시저장 후 나가기 / 저장 안 하고 나가기 / 계속 작성) */}
      <ConfirmDialog
        open={leaveConfirmOpen}
        onClose={() => setLeaveConfirmOpen(false)}
        title="작성 중인 내용이 저장되지 않았습니다"
        message="지금 나가면 수정한 제목·대본·첨부 내용이 사라집니다. 임시저장 후 이동하시겠습니까?"
        confirmLabel="임시저장 후 나가기"
        secondaryLabel="저장 안 하고 나가기"
        cancelLabel="계속 작성"
        onConfirm={async () => {
          setLeaveConfirmOpen(false);
          await handleSaveDraft(pendingLeaveHref);
        }}
        onSecondary={() => {
          setLeaveConfirmOpen(false);
          clearAutoDraft();
          leavingPageRef.current = true;
          setDirty(false);
          navigateStudioAway(pendingLeaveHref);
        }}
      />

      {/* 12-7. 시나리오 프리셋 덮어쓰기 확인 대화상자 */}
      <ConfirmDialog
        open={pendingPresetIdx !== null}
        onClose={() => setPendingPresetIdx(null)}
        title="템플릿으로 덮어쓸까요?"
        message="현재 입력 중인 제목·내용이 선택한 템플릿 내용으로 바뀝니다."
        confirmLabel="템플릿 적용"
        onConfirm={() => {
          if (pendingPresetIdx !== null) {
            applyPresetImmediately(pendingPresetIdx);
          }
          setPendingPresetIdx(null);
        }}
      />

      {/* 12-8. 첨부 참고 문서 삭제 확인 대화상자 (서버 영구 삭제 실수 방지) */}
      <ConfirmDialog
        open={Boolean(pendingDeleteDoc)}
        onClose={() => {
          if (deletingDocId === null) setPendingDeleteDoc(null);
        }}
        title="첨부 문서를 삭제할까요?"
        message={
          pendingDeleteDoc
            ? `‘${pendingDeleteDoc.name}’ 문서와 이 문서에서 추출된 핵심 정보(${pendingDeleteDoc.facts.length}건)가 삭제됩니다.`
            : ""
        }
        confirmLabel="문서 삭제"
        danger
        onConfirm={async () => {
          const targetDoc = pendingDeleteDoc;
          setPendingDeleteDoc(null);
          if (!targetDoc || deletingDocRef.current || uploadingDocRef.current || studioBusy) return;
          deletingDocRef.current = true;
          setDeletingDocId(targetDoc.id);
          try {
            const currentId = draftRequestIdRef.current ?? draftRequestId;
            if (!isMockMode && currentId) {
              const ok = await deleteDocument(currentId, targetDoc.id);
              if (!mountedRef.current || !ok) return;
            }
            if (!mountedRef.current) return;
            // 삭제된 문서에서만 유래한 팩트를 `extraExtractedFacts` 및 `selectedFacts`에서도 함께 정리
            // (다른 남아 있는 문서에도 중복 포함된 팩트는 유지)
            const remainingDocs = documentsRef.current.filter((item) => item.id !== targetDoc.id);
            const removedFacts = new Set(targetDoc.facts);
            const remainingDocFacts = new Set(remainingDocs.flatMap((doc) => doc.facts));
            const nextExtraFacts =
              remainingDocs.length === 0
                ? []
                : extraExtractedFactsRef.current.filter(
                    (f) => !removedFacts.has(f) || remainingDocFacts.has(f),
                  );
            const allowedFactSet = new Set([...remainingDocFacts, ...nextExtraFacts]);
            setDocuments((prev) => prev.filter((item) => item.id !== targetDoc.id));
            setExtraExtractedFacts(nextExtraFacts);
            setSelectedFacts((prev) => prev.filter((fact) => allowedFactSet.has(fact)));
            markDirty();
          } finally {
            deletingDocRef.current = false;
            if (mountedRef.current) setDeletingDocId(null);
          }
        }}
      />
    </div>
  );
}
