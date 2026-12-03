"use client";

import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Play,
  Square,
  Upload,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type DragEvent } from "react";

import { getSmartRequestRoute } from "@/components/layout/command-palette";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { VideoThumbnail } from "@/components/ui/video-thumbnail";
import type { ClarifyQuestionDto } from "@/lib/api";
import { buildSmartProposals, canEditRequest, canViewRequest, useAppStore } from "@/lib/mock-store";
import { playVoicePreview, stopVoicePreview } from "@/lib/utils/audio-preview";
import {
  addDays,
  EXCHANGE_RATE_LABEL,
  formatKrwApprox,
  formatKstTimeOnly,
  formatUsd,
  getTodayKstStr,
} from "@/lib/utils/date";
import { BEFORE_NAVIGATE_EVENT } from "@/lib/utils/nav-guard";
import {
  ASPECT_RATIOS,
  BGM_PRESETS,
  calcOmniClipsCostUsd,
  calcOmniPreview360pCostUsd,
  CAMPUS_PHOTO_LIBRARY,
  CNSU_DEPARTMENTS,
  getCutCountForDuration,
  OMNI_CUT_SEC,
  REJECT_REASONS,
  SCRIPT_CHAR_LIMITS,
  SUBTITLE_STYLES,
  TTS_VOICES,
  VIDEO_RESOLUTIONS,
  type AspectRatioCode,
  type BgmPresetCode,
  type ContentRequestItem,
  type ProposalVariant,
  type RequestDocument,
  type RequestPhoto,
  type ScriptMode,
  type SubtitleStyleCode,
  type VideoDurationSec,
  type VideoResolution,
} from "@/types/domain";

const CNSU_PRESETS = [
  {
    label: "수시 1차 전액장학금",
    dept: "입학홍보처",
    title: "2027 수시 1차 전액장학금 안내",
    purpose: "수시 1차 원서접수 일정과 전액장학금·기숙사 혜택을 수험생에게 안내",
    dur: 20 as VideoDurationSec,
    script:
      "전국 최초 전액장학금으로 꿈을 키우는 충남도립대학교! 2027 수시 1차 원서접수가 9월 8일부터 시작됩니다. 등록금 걱정 없이 내일을 준비하세요.",
  },
  {
    label: "컴퓨터공학과",
    dept: "컴퓨터공학과",
    title: "컴퓨터공학과 실무 프로젝트 · 면접 40%",
    purpose: "IT·AI 관심 수험생 대상 실무 실습실과 면접 40% 전형 홍보",
    dur: 15 as VideoDurationSec,
    script:
      "실무 중심 코딩과 AI 프로젝트! 충남도립대학교 컴퓨터공학과에서 현장형 개발자로 성장하세요.",
  },
  {
    label: "자치·경찰행정",
    dept: "자치행정학과",
    title: "공직 진출 명문, 자치·경찰행정학과",
    purpose: "공무원·공기업 진로 희망 수험생 대상 공립대 공직 지원 프로그램 안내",
    dur: 20 as VideoDurationSec,
    script:
      "충청남도가 설립한 공립대학의 힘! 체계적인 공무원 시험 지원과 장학 혜택으로 공직의 꿈을 이루세요.",
  },
  {
    label: "호텔조리·작업치료",
    dept: "호텔조리제빵학과",
    title: "면접 80%로 나를 보여주다",
    purpose: "면접 비중 80% 학과 특성 및 최신 실습 환경 소개",
    dur: 30 as VideoDurationSec,
    script:
      "내신보다 열정과 가능성으로 평가받는 기회! 충남도립대학교 호텔조리제빵학과와 작업치료학과는 면접 80%로 여러분의 잠재력을 봅니다. 칠갑산 캠퍼스에서 현장 전문가의 꿈을 시작하세요.",
  },
];

const CLARIFY_QUESTIONS = [
  {
    id: "q1",
    question: "1. 가장 강조할 핵심 강점은 무엇인가요?",
    mode: "multi" as const,
    maxSelect: 2,
    hint: "최대 2개 선택",
    chips: ["등록금 0원 (전액장학금)", "공직·취업 높은 합격률", "최신 실습실·기숙사", "면접 중심 선발"],
  },
  {
    id: "q2",
    question: "2. 영상 분위기는 어느 쪽이 좋을까요?",
    mode: "single" as const,
    maxSelect: 1,
    hint: "1개 선택",
    chips: ["신뢰감 있는 공식 안내", "빠르고 경쾌한 숏폼", "따뜻한 캠퍼스 감성"],
  },
  {
    id: "q3",
    question: "3. 마무리 행동 유도(CTA)는 무엇인가요?",
    mode: "single" as const,
    maxSelect: 1,
    hint: "1개 선택",
    chips: ["입학처 홈페이지 확인", "수시 원서접수 일정 강조", "입시설명회 신청"],
  },
];

const PHOTO_COLORS = ["#1B365D", "#1E4337", "#2B3A4A", "#3A2D42", "#2D3E50", "#4A3F35"];

const DEFAULT_MOCK_QA_SELECTED: Record<string, string[]> = {
  q1: ["등록금 0원 (전액장학금)"],
  q2: ["신뢰감 있는 공식 안내"],
  q3: ["입학처 홈페이지 확인"],
};

function defaultPublishDate(): string {
  return addDays(getTodayKstStr(), 7);
}

export function RequestStudio({
  existing,
  initialStep = 1,
}: {
  existing?: ContentRequestItem;
  initialStep?: 1 | 2 | 3;
}) {
  const router = useRouter();
  const {
    isMockMode,
    requests,
    createOrUpdateRequest,
    uploadDocument,
    deleteDocument,
    uploadPhoto,
    fetchClarifyQuestions,
    generateProposalsForRequest,
    saveProposalEdits,
    currentUser,
    policy,
    showToast,
  } = useAppStore();

  const [draftRequestId, setDraftRequestId] = useState<number | undefined>(existing?.id);
  const autoDraftKey = `cnsu_studio_autodraft_${existing?.id ?? "new"}`;

  const [step, setStep] = useState<1 | 2 | 3>(existing ? initialStep : 1);
  const [dirty, setDirty] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [loadingClarify, setLoadingClarify] = useState(false);
  const [generatingProposals, setGeneratingProposals] = useState(false);
  const [autoSavedAt, setAutoSavedAt] = useState<string | null>(null);
  const [restorableDraft, setRestorableDraft] = useState<{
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
    desiredPublishDate?: string;
    showAiWatermark?: boolean;
    documents?: RequestDocument[];
    photos?: RequestPhoto[];
    skippedLocalPhotoCount?: number;
    selectedFacts?: string[];
    qaSelected?: Record<string, string[]>;
    proposals?: ProposalVariant[];
    selectedPropId?: string;
    proposalsGenerated?: boolean;
    step?: 1 | 2 | 3;
    savedAt: string;
  } | null>(null);

  const [activePresetIdx, setActivePresetIdx] = useState<number | null>(null);
  const [pendingPresetIdx, setPendingPresetIdx] = useState<number | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [pendingLeaveHref, setPendingLeaveHref] = useState("/requests");
  const [photoLibraryOpen, setPhotoLibraryOpen] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [playingVoice, setPlayingVoice] = useState(false);
  const [proposalsGenerated, setProposalsGenerated] = useState(Boolean(existing?.proposals?.length));
  const [proposalsStale, setProposalsStale] = useState(false);
  const [openPromptScenes, setOpenPromptScenes] = useState<Record<number, boolean>>({});

  // Drag-and-drop highlight states
  const [docDragging, setDocDragging] = useState(false);
  const [photoDragging, setPhotoDragging] = useState(false);

  // Step 1 form state
  const [title, setTitle] = useState(existing?.title ?? "");
  const [dept, setDept] = useState(existing?.dept ?? currentUser?.dept ?? "입학홍보처");
  const [purpose, setPurpose] = useState(existing?.purpose ?? "");
  const [durationSec, setDurationSec] = useState<VideoDurationSec>(existing?.durationSec ?? 20);
  const [resolution, setResolution] = useState<VideoResolution>(existing?.resolution ?? "720p");
  const [aspectRatio, setAspectRatio] = useState<AspectRatioCode>(existing?.aspectRatio ?? "16:9");
  const [bgmPreset, setBgmPreset] = useState<BgmPresetCode>(
    existing?.bgmPreset ?? "campus_bright",
  );
  const [scriptMode, setScriptMode] = useState<ScriptMode>(existing?.scriptMode ?? "AI");
  const [scriptText, setScriptText] = useState(existing?.scriptText ?? "");
  const [ttsVoice, setTtsVoice] = useState(existing?.ttsVoice ?? "ko_female_bright");
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyleCode>(
    existing?.subtitleStyle ?? "clean_white",
  );
  const [showAiWatermark, setShowAiWatermark] = useState(
    policy.enforceAiWatermark ? true : (existing?.showAiWatermark ?? policy.aiWatermarkEnabled),
  );
  const [desiredPublishDate, setDesiredPublishDate] = useState(
    existing?.desiredPublishDate ?? defaultPublishDate(),
  );

  const [documents, setDocuments] = useState<RequestDocument[]>(existing?.documents ?? []);
  const [photos, setPhotos] = useState<RequestPhoto[]>(existing?.photos ?? []);
  const [fileError, setFileError] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<RequestPhoto | null>(null);

  // Step 2 clarify state (실서버 모드에서는 /requests/{id}/clarify 응답으로 동적 채움)
  const [clarifyQuestions, setClarifyQuestions] = useState<ClarifyQuestionDto[]>(() =>
    isMockMode ? CLARIFY_QUESTIONS.map((q) => ({ ...q, chips: [...q.chips] })) : [],
  );
  const [extraExtractedFacts, setExtraExtractedFacts] = useState<string[]>([]);
  const [selectedFacts, setSelectedFacts] = useState<string[]>(
    () => existing?.documents?.flatMap((d) => d.facts.slice(0, 2)) ?? [],
  );
  const [qaSelected, setQaSelected] = useState<Record<string, string[]>>(
    (): Record<string, string[]> => (isMockMode ? { ...DEFAULT_MOCK_QA_SELECTED } : {}),
  );

  // Step 3 proposals state (실서버 모드에서는 하드코딩 없이 /requests/{id}/proposals 응답 사용)
  const [proposals, setProposals] = useState<ProposalVariant[]>(() => {
    if (existing?.proposals?.length) return existing.proposals;
    return isMockMode
      ? buildSmartProposals({
          title: existing?.title ?? "",
          dept,
          purpose: existing?.purpose ?? "",
          durationSec: existing?.durationSec ?? 20,
        })
      : [];
  });
  const [selectedPropId, setSelectedPropId] = useState<string>(
    existing?.selectedProposalId ?? existing?.proposals?.[0]?.id ?? "prop-a",
  );

  const docInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const objectUrlsRef = useRef<string[]>([]);
  const duplicateAppliedRef = useRef(false);
  const savingDraftRef = useRef(false);
  const submittingRef = useRef(false);

  // /requests/new?duplicate={id} 직접 URL 진입 시 기존 요청 내용 사전 채움
  useEffect(() => {
    if (existing || !currentUser || duplicateAppliedRef.current) return;
    if (typeof window === "undefined") return;
    const dupParam = new URLSearchParams(window.location.search).get("duplicate");
    if (!dupParam) return;
    const dupId = Number(dupParam);
    if (!Number.isInteger(dupId) || dupId <= 0) return;
    const src = requests.find((r) => r.id === dupId);
    if (!src) return;
    duplicateAppliedRef.current = true;
    if (!canViewRequest(src, currentUser)) {
      showToast("복제할 요청에 접근할 권한이 없습니다.", { type: "warning" });
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      const today = getTodayKstStr();
      const safeDate =
        src.desiredPublishDate && src.desiredPublishDate >= today
          ? src.desiredPublishDate
          : addDays(today, 7);
      setTitle(`${src.title} (복사본)`);
      setDept(src.dept);
      setPurpose(src.purpose);
      setDurationSec(src.durationSec);
      setResolution(src.resolution ?? "720p");
      setAspectRatio(src.aspectRatio ?? "16:9");
      setBgmPreset(src.bgmPreset ?? "campus_bright");
      setScriptMode(src.scriptMode);
      setScriptText(src.scriptText);
      setTtsVoice(src.ttsVoice);
      setSubtitleStyle(src.subtitleStyle);
      setShowAiWatermark(policy.enforceAiWatermark ? true : src.showAiWatermark);
      setDesiredPublishDate(safeDate);
      setDocuments(src.documents.map((d) => ({ ...d, facts: [...d.facts] })));
      setPhotos(src.photos.map((p) => ({ ...p })));
      setSelectedFacts(Array.from(new Set(src.documents.flatMap((d) => d.facts.slice(0, 2)))));
      setProposals([]);
      setProposalsGenerated(false);
      setProposalsStale(false);
      setRestorableDraft(null);
      setDirty(true);
      showToast("기존 요청 내용을 불러왔어요. 날짜와 문구만 수정해 바로 제작할 수 있어요.", {
        type: "success",
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [existing, currentUser, requests, policy.enforceAiWatermark, showToast]);

  // 복구 가능한 자동 임시저장본 확인 (신규 작성 및 수정 모드 모두 지원)
  useEffect(() => {
    if (
      !existing &&
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("duplicate")
    ) {
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      try {
        const raw = window.localStorage.getItem(autoDraftKey);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed.title !== "string") return;

        if (existing) {
          const initialSelectedPropId =
            existing.selectedProposalId ?? existing.proposals?.[0]?.id ?? "prop-a";
          const initialWatermark = policy.enforceAiWatermark ? true : existing.showAiWatermark;
          const initialFacts = existing.documents.flatMap((d) => d.facts.slice(0, 2));
          const initialQa = isMockMode ? DEFAULT_MOCK_QA_SELECTED : {};
          const normalizePhotos = (list: RequestPhoto[]) =>
            list.map((p) => ({
              id: p.id,
              name: p.name,
              role: p.role,
              imageUrl: p.imageUrl ?? "",
            }));

          const differsFromExisting =
            parsed.title !== existing.title ||
            parsed.dept !== existing.dept ||
            parsed.purpose !== existing.purpose ||
            parsed.durationSec !== existing.durationSec ||
            (parsed.resolution && parsed.resolution !== (existing.resolution ?? "720p")) ||
            (parsed.aspectRatio && parsed.aspectRatio !== (existing.aspectRatio ?? "16:9")) ||
            (parsed.bgmPreset && parsed.bgmPreset !== (existing.bgmPreset ?? "campus_bright")) ||
            parsed.scriptMode !== existing.scriptMode ||
            parsed.scriptText !== existing.scriptText ||
            (parsed.ttsVoice && parsed.ttsVoice !== existing.ttsVoice) ||
            (parsed.subtitleStyle && parsed.subtitleStyle !== existing.subtitleStyle) ||
            (parsed.desiredPublishDate &&
              parsed.desiredPublishDate !== existing.desiredPublishDate) ||
            (typeof parsed.showAiWatermark === "boolean" &&
              parsed.showAiWatermark !== initialWatermark) ||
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
  }, [existing, autoDraftKey, isMockMode, policy.enforceAiWatermark]);

  // 작성 중 자동 임시저장 (3초 유휴 시 자동 저장)
  useEffect(() => {
    if (!dirty || submitting) return;
    const timer = window.setTimeout(() => {
      try {
        const savedAt = formatKstTimeOnly();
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
        const persistableProposals: ProposalVariant[] = proposals.map((pr) => ({
          ...pr,
          scenes: pr.scenes.map((sc) => ({
            ...sc,
            imageUrl:
              sc.imageUrl && !sc.imageUrl.startsWith("blob:") ? sc.imageUrl : undefined,
          })),
        }));
        window.localStorage.setItem(
          autoDraftKey,
          JSON.stringify({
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
            desiredPublishDate,
            showAiWatermark,
            documents,
            photos: persistablePhotos,
            skippedLocalPhotoCount,
            selectedFacts,
            qaSelected,
            proposals: persistableProposals,
            selectedPropId,
            proposalsGenerated,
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
    desiredPublishDate,
    showAiWatermark,
    documents,
    photos,
    selectedFacts,
    qaSelected,
    proposals,
    selectedPropId,
    proposalsGenerated,
    step,
  ]);

  // 브라우저 탭 닫기 이탈 방지 + Ctrl+K 프로그래밍 이동 보호 + 언마운트 시 ObjectURL & 음성 정리
  useEffect(() => {
    const urlsRef = objectUrlsRef;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirty || submitting) return;
      e.preventDefault();
    };
    const onBeforeNavigate = (e: Event) => {
      if (!dirty || submitting || savingDraft) return;
      const targetHref = (e as CustomEvent<{ href?: string }>).detail?.href;
      if (!targetHref || !targetHref.startsWith("/") || targetHref.startsWith("//")) return;
      e.preventDefault();
      setPendingLeaveHref(targetHref);
      setLeaveConfirmOpen(true);
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener(BEFORE_NAVIGATE_EVENT, onBeforeNavigate);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener(BEFORE_NAVIGATE_EVENT, onBeforeNavigate);
      stopVoicePreview();
      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      urlsRef.current = [];
    };
  }, [dirty, submitting, savingDraft]);

  const hasAccess =
    currentUser &&
    currentUser.role !== "REVIEWER" &&
    (!existing || canEditRequest(existing, currentUser));

  if (!hasAccess) {
    const canViewExisting = Boolean(existing && currentUser && canViewRequest(existing, currentUser));
    const smartTarget =
      canViewExisting && existing && currentUser
        ? getSmartRequestRoute(existing, currentUser.role)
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
            {currentUser?.role === "REVIEWER"
              ? "검수자 계정은 영상을 생성하거나 수정할 수 없습니다."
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

  const clearAutoDraft = () => {
    try {
      window.localStorage.removeItem(autoDraftKey);
    } catch {
      // ignore
    }
    setRestorableDraft(null);
  };

  const markDirty = () => {
    if (!dirty) setDirty(true);
    if (proposalsGenerated) setProposalsStale(true);
    if (validationError) setValidationError(null);
  };

  const applyPresetImmediately = (idx: number) => {
    const p = CNSU_PRESETS[idx];
    setTitle(p.title);
    setDept(p.dept);
    setPurpose(p.purpose);
    setDurationSec(p.dur);
    if (scriptMode === "MANUAL") {
      setScriptText(p.script);
    }
    setActivePresetIdx(idx);
    setDirty(true);
    if (proposalsGenerated) setProposalsStale(true);
    setValidationError(null);
    showToast(`‘${p.label}’ 템플릿을 불러왔어요.`, { type: "success" });
  };

  const requestPreset = (idx: number) => {
    const hasTyped = Boolean(title.trim() || purpose.trim() || (scriptMode === "MANUAL" && scriptText.trim()));
    if (hasTyped && activePresetIdx !== idx) {
      setPendingPresetIdx(idx);
      return;
    }
    applyPresetImmediately(idx);
  };

  /** 실서버 모드에서 문서/질문/시안 API 호출 전에 서버 DRAFT ID를 1회 확보 */
  const ensureServerDraftId = async (): Promise<number | null> => {
    if (isMockMode) return draftRequestId ?? 0;
    if (draftRequestId) return draftRequestId;
    const res = await createOrUpdateRequest({
      title: title.trim() || "작성 중인 입시 홍보영상",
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
      showAiWatermark: policy.enforceAiWatermark ? true : showAiWatermark,
      desiredPublishDate,
      documents,
      photos,
      proposals,
      selectedProposalId: null,
      status: "DRAFT",
    });
    if (!res.ok) {
      showToast(res.error, { type: "error" });
      return null;
    }
    setDraftRequestId(res.item.id);
    return res.item.id;
  };

  const handleDocFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || uploadingDoc) return;
    setFileError(null);
    const allowed = [".pdf", ".docx", ".hwp", ".hwpx", ".txt", ".md"];
    const validFiles: File[] = [];

    for (const f of Array.from(files)) {
      if (documents.length + validFiles.length >= 3) {
        setFileError("참고 문서는 최대 3개까지 올릴 수 있어요.");
        break;
      }
      const ext = "." + (f.name.split(".").pop()?.toLowerCase() ?? "");
      if (!allowed.includes(ext)) {
        setFileError("PDF · DOCX · HWP · HWPX · TXT 파일만 지원해요.");
        continue;
      }
      if (f.size > 15 * 1024 * 1024) {
        setFileError("문서는 파일당 15MB 이하만 가능해요.");
        continue;
      }
      validFiles.push(f);
    }

    if (validFiles.length === 0) return;

    setUploadingDoc(true);
    try {
      const serverReqId = await ensureServerDraftId();
      if (serverReqId === null) return;

      const uploaded: RequestDocument[] = [];
      for (const f of validFiles) {
        const res = await uploadDocument(serverReqId, f);
        if (!res.ok) {
          setFileError(res.error);
          continue;
        }
        uploaded.push(res.doc);
      }

      if (uploaded.length > 0) {
        setDocuments((prev) => [...prev, ...uploaded]);
        setSelectedFacts((prev) =>
          Array.from(new Set([...prev, ...uploaded.flatMap((d) => d.facts)])),
        );
        markDirty();
        showToast(`참고 문서 ${uploaded.length}건에서 핵심 정보를 추출했어요.`, { type: "success" });
      }
    } finally {
      setUploadingDoc(false);
    }
  };

  /** 시연 모드: URL.createObjectURL / 실서버 모드: POST /uploads/presign → S3 PUT */
  const handlePhotoFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || uploadingPhoto) return;
    setFileError(null);
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    const validFiles: File[] = [];

    for (const f of Array.from(files)) {
      if (photos.length + validFiles.length >= 6) {
        setFileError("사진은 최대 6장까지 올릴 수 있어요.");
        break;
      }
      if (!allowed.includes(f.type)) {
        setFileError("JPG · PNG · WebP 이미지만 가능해요.");
        continue;
      }
      if (f.size > 10 * 1024 * 1024) {
        setFileError("사진은 장당 10MB 이하만 가능해요.");
        continue;
      }
      validFiles.push(f);
    }

    if (validFiles.length === 0) return;

    setUploadingPhoto(true);
    try {
      const added: RequestPhoto[] = [];
      for (const f of validFiles) {
        const res = await uploadPhoto(f);
        if (!res.ok) {
          setFileError(res.error);
          continue;
        }
        if (res.publicUrl.startsWith("blob:")) {
          objectUrlsRef.current.push(res.publicUrl);
        }
        added.push({
          id: `ph-${Date.now()}-${Math.random()}`,
          name: f.name,
          color: PHOTO_COLORS[(photos.length + added.length) % PHOTO_COLORS.length],
          ...(res.publicUrl.startsWith("blob:")
            ? { dataUrl: res.publicUrl }
            : { imageUrl: res.publicUrl }),
          role: "I2V_REF",
        });
      }

      if (added.length > 0) {
        setPhotos((prev) => [...prev, ...added].slice(0, 6));
        markDirty();
        showToast(`사진 ${added.length}장을 추가했어요.`, { type: "success" });
      }
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleDocDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDocDragging(false);
    handleDocFiles(e.dataTransfer.files);
  };

  const handlePhotoDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setPhotoDragging(false);
    handlePhotoFiles(e.dataTransfer.files);
  };

  const addFromLibrary = (item: (typeof CAMPUS_PHOTO_LIBRARY)[number]) => {
    if (photos.length >= 6) {
      showToast("사진은 최대 6장까지 등록할 수 있어요.", { type: "warning" });
      return;
    }
    if (photos.some((p) => p.name === item.name)) {
      showToast("이미 추가된 학교 사진이에요.", { type: "warning" });
      return;
    }
    setPhotos((prev) => [
      ...prev,
      {
        id: `ph-${Date.now()}-${item.id}`,
        name: item.name,
        color: item.color,
        imageUrl: item.imageUrl,
        role: "I2V_REF",
      },
    ]);
    markDirty();
    showToast(`‘${item.name}’을(를) 추가했어요.`, { type: "success" });
  };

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

  const todayKst = getTodayKstStr();
  const limits = SCRIPT_CHAR_LIMITS[durationSec];
  const cutCount = getCutCountForDuration(durationSec);
  const charLen = scriptText.trim().length;
  const estSec = +(charLen / 5.2).toFixed(1);
  const estProposalCost = 0.01;
  const estPreview360pCost = calcOmniPreview360pCostUsd(durationSec);
  const estSingleCutCost = calcOmniClipsCostUsd(OMNI_CUT_SEC, resolution);
  const estVideoCost = calcOmniClipsCostUsd(durationSec, resolution);
  const estTotalCost = +(estProposalCost + estVideoCost).toFixed(2);
  const activeProposal = proposals.find((p) => p.id === selectedPropId) ?? proposals[0];
  const allDocFacts = Array.from(
    new Set([...documents.flatMap((d) => d.facts), ...extraExtractedFacts]),
  );
  const lastRejection = existing?.reviews.find((r) => r.decision === "REJECTED");
  const lastRejectReasonLabel = lastRejection?.reasonCode
    ? REJECT_REASONS.find((r) => r.code === lastRejection.reasonCode)?.label
    : null;

  // Step 3 전체 장면 글자수 합계 및 빈 컷 대본 검증
  const activeProposalTotalChars = activeProposal
    ? activeProposal.scenes.reduce((sum, sc) => sum + sc.narrationKo.trim().length, 0)
    : 0;
  const activeProposalEstSec = +(activeProposalTotalChars / 5.2).toFixed(1);
  const activeProposalOverLimit = activeProposalTotalChars > limits.hardMax;
  const emptyCutIndex = activeProposal
    ? activeProposal.scenes.findIndex((sc) => sc.narrationKo.trim().length === 0)
    : -1;
  const hasEmptyCut = emptyCutIndex >= 0;
  const step3SubmitBlocked = submitting || activeProposalOverLimit || hasEmptyCut;
  const step3SubmitDisabledReason = hasEmptyCut
    ? `컷 ${emptyCutIndex + 1}의 대본이 비어 있습니다. 모든 컷의 대본을 입력해 주세요.`
    : activeProposalOverLimit
      ? `대본 합계(${activeProposalTotalChars}자)를 ${limits.hardMax}자 이하로 줄여주세요.`
      : undefined;

  // 1번 업로드/공용 사진 → 우측 실시간 프리뷰 배경 반영
  const primaryPreviewPhoto = photos[0]?.dataUrl || photos[0]?.imageUrl || null;
  // AI 모드일 때는 숨겨진 scriptText를 절대 노출하지 않음
  const liveSubtitleText =
    scriptMode === "MANUAL"
      ? scriptText.trim() || title.trim() || "입력한 대본이 여기에 미리보기로 표시됩니다"
      : title.trim() || purpose.trim() || "영상 제목 또는 핵심 내용을 입력해 보세요";

  const validateStep1 = (): boolean => {
    if (!title.trim()) {
      setValidationError("영상 제목을 입력해 주세요.");
      setStep(1);
      return false;
    }
    if (desiredPublishDate && desiredPublishDate < todayKst) {
      setValidationError(`희망 배포일은 오늘(${todayKst}) 이후 날짜로 선택해 주세요.`);
      setStep(1);
      return false;
    }
    if (scriptMode === "MANUAL") {
      if (!scriptText.trim()) {
        setValidationError("직접 입력 모드에서는 대본을 입력해 주세요.");
        setStep(1);
        return false;
      }
      if (charLen > limits.hardMax) {
        setValidationError(`${durationSec}초 영상 기준 최대 ${limits.hardMax}자까지 입력할 수 있어요.`);
        setStep(1);
        return false;
      }
    }
    setValidationError(null);
    return true;
  };

  const goGenerateProposals = async () => {
    if (generatingProposals) return;
    if (!validateStep1()) return;

    setGeneratingProposals(true);
    try {
      const serverReqId = await ensureServerDraftId();
      if (serverReqId === null) return;

      const res = await generateProposalsForRequest(serverReqId, {
        title: title.trim(),
        dept,
        purpose: purpose.trim(),
        durationSec,
        resolution,
        aspectRatio,
        bgmPreset,
        scriptMode,
        scriptText,
        selectedFacts,
        clarifyAnswers: qaSelected,
      });
      if (!res.ok) {
        showToast(res.error, { type: "error" });
        return;
      }
      if (res.proposals.length === 0) {
        showToast("생성된 시안이 없습니다. 잠시 후 다시 시도해 주세요.", { type: "warning" });
        return;
      }
      setProposals(res.proposals);
      setSelectedPropId(res.proposals[0].id);
      setProposalsGenerated(true);
      setProposalsStale(false);
      setOpenPromptScenes({});
      setStep(3);
      const costText = formatKrwApprox(res.generationCostUsd ?? estProposalCost);
      showToast(
        `${durationSec}초(5초×${cutCount}컷) 기준 ${res.proposals.length}가지 시안을 만들었어요. (${costText})`,
        { type: "success" },
      );
    } finally {
      setGeneratingProposals(false);
    }
  };

  const goToStep = async (target: 1 | 2 | 3) => {
    if (target === 1) {
      setStep(1);
      return;
    }
    if (!validateStep1()) return;

    if (target === 2) {
      if (!isMockMode) {
        if (loadingClarify) return;
        setLoadingClarify(true);
        try {
          const serverReqId = await ensureServerDraftId();
          if (serverReqId === null) return;
          const res = await fetchClarifyQuestions(serverReqId, {
            title: title.trim(),
            dept,
            purpose: purpose.trim(),
            durationSec,
            documentIds: documents.map((d) => d.id),
          });
          if (!res.ok) {
            showToast(res.error, { type: "error" });
            return;
          }
          setClarifyQuestions(res.data.questions);
          if (res.data.extractedFacts?.length) {
            setExtraExtractedFacts(res.data.extractedFacts);
            setSelectedFacts((prev) => Array.from(new Set([...prev, ...res.data.extractedFacts!])));
          }
        } finally {
          setLoadingClarify(false);
        }
      }
      setStep(2);
      return;
    }

    if (target === 3 && (!proposalsGenerated || proposalsStale || proposals.length === 0)) {
      await goGenerateProposals();
      return;
    }
    setStep(target);
  };

  const handleSaveDraft = async (redirectTo = "/requests") => {
    if (savingDraftRef.current || submittingRef.current || savingDraft || submitting) return;
    if (!title.trim()) {
      setValidationError("임시저장하려면 영상 제목을 입력해 주세요.");
      setStep(1);
      return;
    }
    savingDraftRef.current = true;
    setSavingDraft(true);
    let navigatingAway = false;
    try {
      const res = await createOrUpdateRequest({
        id: draftRequestId,
        title: title.trim(),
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
        showAiWatermark: policy.enforceAiWatermark ? true : showAiWatermark,
        desiredPublishDate,
        documents,
        photos,
        proposals,
        selectedProposalId: step === 3 ? selectedPropId : null,
        status: step === 3 ? "PROPOSAL_READY" : "DRAFT",
      });
      if (!res.ok) {
        showToast(res.error, { type: "error" });
        return;
      }
      setDraftRequestId(res.item.id);
      clearAutoDraft();
      setDirty(false);
      showToast(step === 3 ? "시안 선택 상태로 저장했어요." : "임시저장했어요.", { type: "success" });
      navigatingAway = true;
      router.push(redirectTo);
    } finally {
      if (!navigatingAway) {
        savingDraftRef.current = false;
        setSavingDraft(false);
      }
    }
  };

  const handleFinalSubmit = async () => {
    if (submittingRef.current || savingDraftRef.current || submitting || savingDraft) return;
    if (!validateStep1()) return;
    if (!activeProposal) {
      setValidationError("먼저 3단계 시안을 생성하고 선택해 주세요.");
      return;
    }
    if (hasEmptyCut) {
      setValidationError(
        `컷 ${emptyCutIndex + 1}의 대본이 비어 있습니다. 모든 컷의 대본을 입력해 주세요.`,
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
      if (!isMockMode && draftRequestId) {
        await saveProposalEdits(
          draftRequestId,
          activeProposal.id,
          activeProposal.scenes.map((sc) => ({
            sceneNo: sc.sceneNo,
            narrationKo: sc.narrationKo,
            visualPromptEn: sc.visualPromptEn,
            photoId: sc.photoId,
          })),
        );
      }

      const res = await createOrUpdateRequest({
        id: draftRequestId,
        title: title.trim(),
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
        showAiWatermark: policy.enforceAiWatermark ? true : showAiWatermark,
        desiredPublishDate,
        documents,
        photos,
        proposals,
        selectedProposalId: activeProposal.id,
        status: "GENERATING",
      });
      if (!res.ok) {
        showToast(res.error, { type: "error" });
        return;
      }
      setDraftRequestId(res.item.id);
      clearAutoDraft();
      setDirty(false);
      showToast(`Gemini Omni 5초×${cutCount}컷 병렬 제작을 시작했어요.`, { type: "success" });
      navigatingAway = true;
      router.push(`/requests/${res.item.id}/progress`);
    } finally {
      if (!navigatingAway) {
        submittingRef.current = false;
        setSubmitting(false);
      }
    }
  };

  const handleLeave = () => {
    if (dirty && !submitting) {
      setPendingLeaveHref("/requests");
      setLeaveConfirmOpen(true);
      return;
    }
    router.push("/requests");
  };

  const handleVoiceToggle = () => {
    if (playingVoice) {
      stopVoicePreview();
      setPlayingVoice(false);
      return;
    }
    const v = TTS_VOICES.find((x) => x.code === ttsVoice) ?? TTS_VOICES[0];
    playVoicePreview(v.code, v.name, {
      onStart: () => setPlayingVoice(true),
      onEnd: () => setPlayingVoice(false),
    });
  };

  const stepShortLabel = step === 1 ? "1/3 입력" : step === 2 ? "2/3 AI 질문" : "3/3 시안 선택";

  return (
    <div className="min-h-screen bg-[#F6F8FA] pb-24 md:pb-16">
      {/* Responsive Focus Mode Header (Single-row 56px + synced CTA disabled guard) */}
      <header className="sticky top-0 z-30 border-b hairline bg-white/95 backdrop-blur-sm">
        <div className="portal-container flex h-14 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3 sm:gap-5">
            <button
              type="button"
              onClick={handleLeave}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-sm font-medium text-[#475569] hover:bg-[#EEF2F6] hover:text-[#0F172A]"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span>나가기</span>
            </button>
            <span className="text-slate-300">|</span>

            <h1 className="hidden truncate text-[15px] font-bold tracking-tight text-[#0F172A] lg:block">
              {existing ? "영상 요청 수정" : "새 영상 만들기"}
            </h1>

            {/* Mobile compact step pill */}
            <span className="tnum shrink-0 whitespace-nowrap rounded-md bg-[#0F3D75]/10 px-2.5 py-1 text-xs font-semibold text-[#0F3D75] md:hidden">
              {stepShortLabel}
            </span>

            {/* Desktop 3-step stepper */}
            <div className="hidden items-center gap-1.5 text-[13px] md:flex">
              {(
                [
                  { n: 1, label: "1. 입력" },
                  { n: 2, label: "2. AI 질문" },
                  { n: 3, label: "3. 시안 선택" },
                ] as const
              ).map((item, i) => (
                <div key={item.n} className="flex shrink-0 items-center gap-1.5">
                  {i > 0 && <span className="text-slate-300">›</span>}
                  <button
                    type="button"
                    onClick={() => goToStep(item.n)}
                    className={`shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3 py-1.5 font-medium transition ${
                      step === item.n
                        ? "bg-[#0F3D75] font-semibold text-white"
                        : "text-[#475569] hover:bg-[#EEF2F6]"
                    }`}
                  >
                    {item.label}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 text-[13px]">
            {autoSavedAt && (
              <span className="tnum hidden text-xs text-[#64748B] xl:inline">
                자동 저장됨 · {autoSavedAt}
              </span>
            )}
            <button
              type="button"
              disabled={savingDraft || submitting}
              onClick={() => handleSaveDraft()}
              className="h-9 shrink-0 cursor-pointer whitespace-nowrap rounded-lg border hairline-strong bg-white px-3.5 font-medium text-[#0F172A] hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-50 sm:px-4"
            >
              {savingDraft ? "저장 중…" : "임시저장"}
            </button>
            {step === 3 && (
              <button
                type="button"
                disabled={step3SubmitBlocked}
                title={step3SubmitDisabledReason}
                onClick={handleFinalSubmit}
                className="hidden h-9 shrink-0 cursor-pointer whitespace-nowrap rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-50 md:inline-flex md:items-center"
              >
                {submitting ? "요청 중…" : `영상 만들기 (${formatKrwApprox(estVideoCost)})`}
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="portal-container py-6 lg:py-7">
        {/* Mobile/Tablet visible page heading */}
        <div className="mb-4 flex items-center justify-between lg:hidden">
          <h1 className="text-xl font-bold tracking-tight text-[#111827]">
            {existing ? "영상 요청 수정" : "새 영상 만들기"}
          </h1>
          {autoSavedAt && (
            <span className="tnum text-xs text-[#6B7280]">자동 저장 · {autoSavedAt}</span>
          )}
        </div>

        {/* Auto-draft Restore Banner */}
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
                  if (restorableDraft.bgmPreset) setBgmPreset(restorableDraft.bgmPreset);
                  setScriptMode(restorableDraft.scriptMode);
                  setScriptText(restorableDraft.scriptText);
                  if (restorableDraft.ttsVoice) setTtsVoice(restorableDraft.ttsVoice);
                  if (restorableDraft.subtitleStyle) {
                    setSubtitleStyle(restorableDraft.subtitleStyle);
                  }
                  if (restorableDraft.desiredPublishDate) {
                    setDesiredPublishDate(restorableDraft.desiredPublishDate);
                  }
                  if (typeof restorableDraft.showAiWatermark === "boolean") {
                    setShowAiWatermark(
                      policy.enforceAiWatermark ? true : restorableDraft.showAiWatermark,
                    );
                  }
                  if (Array.isArray(restorableDraft.documents)) {
                    setDocuments(restorableDraft.documents);
                    setSelectedFacts(
                      Array.from(
                        new Set(restorableDraft.documents.flatMap((d) => d.facts.slice(0, 2))),
                      ),
                    );
                  }
                  if (Array.isArray(restorableDraft.photos)) {
                    setPhotos(restorableDraft.photos);
                  }
                  if (Array.isArray(restorableDraft.selectedFacts)) {
                    setSelectedFacts(restorableDraft.selectedFacts);
                  }
                  if (restorableDraft.qaSelected && typeof restorableDraft.qaSelected === "object") {
                    setQaSelected(restorableDraft.qaSelected);
                  }
                  const hasRestoredProposals =
                    Boolean(restorableDraft.proposalsGenerated) &&
                    Array.isArray(restorableDraft.proposals) &&
                    restorableDraft.proposals.length > 0;
                  if (hasRestoredProposals && restorableDraft.proposals) {
                    setProposals(restorableDraft.proposals);
                    if (restorableDraft.selectedPropId) {
                      setSelectedPropId(restorableDraft.selectedPropId);
                    }
                    setProposalsGenerated(true);
                    setProposalsStale(false);
                    if (restorableDraft.step === 2 || restorableDraft.step === 3) {
                      setStep(restorableDraft.step);
                    }
                  } else if (restorableDraft.step === 2) {
                    setStep(2);
                  }
                  const skipped = restorableDraft.skippedLocalPhotoCount ?? 0;
                  setRestorableDraft(null);
                  setDirty(true);
                  if (!hasRestoredProposals && proposalsGenerated) {
                    setProposalsStale(true);
                  }
                  showToast(
                    skipped > 0
                      ? `자동 저장된 작성본을 복구했어요. (직접 업로드한 로컬 사진 ${skipped}장은 보안상 다시 첨부해 주세요.)`
                      : hasRestoredProposals
                        ? "자동 저장된 작성본과 3단계 시안 편집 내역을 복구했어요."
                        : "자동 저장된 작성본을 복구했어요.",
                    { type: skipped > 0 ? "warning" : "success" },
                  );
                }}
                className="h-8 cursor-pointer rounded-lg bg-[#0F3D75] px-3 font-semibold text-white"
              >
                불러오기
              </button>
              <button
                type="button"
                onClick={clearAutoDraft}
                className="h-8 cursor-pointer rounded-lg border hairline-strong bg-white px-3 font-semibold text-[#4B5563]"
              >
                무시
              </button>
            </div>
          </div>
        )}

        {/* Rich Rejection Context Banner */}
        {existing?.status === "REJECTED" && lastRejection && (
          <div className="mb-6 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-[#991B1B]">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold">수정 요청 사유</span>
                {lastRejectReasonLabel && (
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-[#B91C1C] ring-1 ring-red-200">
                    {lastRejectReasonLabel}
                  </span>
                )}
                <span className="tnum text-xs text-red-700/80">
                  {lastRejection.reviewerName} · {lastRejection.createdAt}
                </span>
              </div>
              <p className="text-[#7F1D1D]">{lastRejection.comment}</p>
            </div>
            <Link
              href={`/requests/${existing.id}/review`}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 text-xs font-semibold text-[#991B1B] hover:bg-red-100/50"
            >
              <span>이전 생성본(v{existing.currentVersion}) 보기</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}

        {/* Inline Validation Alert */}
        {validationError && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-red-200 bg-red-50 px-5 py-3 text-sm font-medium text-[#C81E1E]"
          >
            {validationError}
          </div>
        )}

        {/* STEP 1: INPUT */}
        {step === 1 && (
          <div className="grid grid-cols-1 gap-7 lg:grid-cols-12">
            {/* Left Main Document Canvas */}
            <div className="surface-panel space-y-7 p-5 sm:p-7 lg:col-span-8">
              {/* Quick CNSU Department Templates */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#4B5563]">
                  자주 쓰는 템플릿으로 채우기 (선택)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {CNSU_PRESETS.map((p, i) => {
                    const isActive = activePresetIdx === i;
                    return (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => requestPreset(i)}
                        className={`cursor-pointer rounded-lg border px-3 py-1.5 text-[13px] font-semibold transition ${
                          isActive
                            ? "border-[#0F3D75] bg-[#0F3D75]/10 text-[#0F3D75]"
                            : "hairline-strong bg-[#F8FAFC] text-[#111827] hover:border-[#0F3D75] hover:bg-white hover:text-[#0F3D75]"
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Title + Dept + Purpose */}
              <div className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <label
                      htmlFor="studio-title"
                      className="mb-1 block text-xs font-semibold text-[#4B5563]"
                    >
                      영상 제목 <span className="text-[#C81E1E]">*</span>
                    </label>
                    <input
                      id="studio-title"
                      value={title}
                      onChange={(e) => {
                        setTitle(e.target.value);
                        markDirty();
                      }}
                      placeholder="예: 2027 수시 1차 전액장학금 안내"
                      className="w-full border-b hairline-strong pb-2 text-xl font-bold tracking-tight text-[#111827] outline-none placeholder:font-medium placeholder:text-[#9CA3AF] focus:border-[#0F3D75] sm:text-2xl"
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
                      value={dept}
                      onChange={(e) => {
                        setDept(e.target.value);
                        markDirty();
                      }}
                      wrapperClassName="w-full"
                    >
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
                    value={purpose}
                    onChange={(e) => {
                      setPurpose(e.target.value);
                      markDirty();
                    }}
                    placeholder="수험생에게 꼭 알리고 싶은 일정·장학금·전형 강점을 한두 줄로 적어주세요"
                    className="w-full resize-none rounded-lg border hairline bg-[#F8FAFC] p-4 text-[15px] leading-relaxed outline-none focus:border-[#0F3D75] focus:bg-white"
                  />
                </div>
              </div>

              {/* Script Mode Toggle */}
              <div className="space-y-3 border-t hairline pt-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className="text-[15px] font-bold text-[#111827]">대본</span>
                    <div className="inline-flex rounded-lg bg-[#EEF2F6] p-1 text-[13px]">
                      <button
                        type="button"
                        onClick={() => {
                          setScriptMode("AI");
                          markDirty();
                        }}
                        className={`cursor-pointer rounded-md px-3 py-1 font-semibold transition ${
                          scriptMode === "AI" ? "bg-white text-[#111827] shadow-xs" : "text-[#4B5563]"
                        }`}
                      >
                        AI 작성
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setScriptMode("MANUAL");
                          markDirty();
                        }}
                        className={`cursor-pointer rounded-md px-3 py-1 font-semibold transition ${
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
                      className={`tnum text-[13px] font-semibold ${
                        charLen > limits.hardMax
                          ? "text-[#C81E1E]"
                          : charLen >= limits.recommendedMin
                            ? "text-[#157347]"
                            : "text-[#B45309]"
                      }`}
                    >
                      {charLen}/{limits.hardMax}자 · 약 {estSec}초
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
                      value={scriptText}
                      onChange={(e) => {
                        setScriptText(e.target.value);
                        markDirty();
                      }}
                      placeholder={`${durationSec}초 기준 권장 ${limits.recommendedMin}~${limits.recommendedMax}자 · 입력한 대본이 3단계 시안에 바로 반영됩니다`}
                      className="w-full resize-none rounded-lg border hairline bg-[#F8FAFC] p-4 text-[15px] leading-relaxed outline-none focus:border-[#0F3D75] focus:bg-white"
                    />
                    {/* Slim 4px char meter with recommended zone indicator */}
                    <div className="relative h-1 w-full overflow-hidden rounded-full bg-[#EEF2F6]">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.min(100, Math.round((charLen / limits.hardMax) * 100))}%`,
                          backgroundColor:
                            charLen > limits.hardMax
                              ? "#C81E1E"
                              : charLen >= limits.recommendedMin
                                ? "#157347"
                                : "#B45309",
                        }}
                      />
                    </div>
                    <div className="tnum flex justify-between text-[11px] text-[#6B7280]">
                      <span>권장 {limits.recommendedMin}~{limits.recommendedMax}자</span>
                      <span>최대 {limits.hardMax}자</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Drag-and-Drop Reference Docs & Campus Photos */}
              <div className="grid grid-cols-1 gap-7 border-t hairline pt-6 sm:grid-cols-2">
                {/* Reference Documents with Drag & Drop */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDocDragging(true);
                  }}
                  onDragLeave={() => setDocDragging(false)}
                  onDrop={handleDocDrop}
                  className={`space-y-3 rounded-xl transition ${
                    docDragging ? "bg-[#0F3D75]/[0.05] p-2.5 ring-2 ring-[#0F3D75]/40" : ""
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <FileText className="h-4 w-4 text-[#4B5563]" />
                      <span className="text-[15px] font-bold text-[#111827]">참고 문서</span>
                      <span className="tnum text-[13px] text-[#6B7280]">{documents.length}/3</span>
                      <InfoTip text="모집요강·학과 안내서를 끌어다 놓거나 올리면 날짜·장학금·전형비율을 자동 추출해 대본에 반영합니다. (PDF·DOCX·HWP·HWPX·TXT, 15MB 이하)" />
                    </div>
                    <button
                      type="button"
                      onClick={() => docInputRef.current?.click()}
                      className="inline-flex cursor-pointer items-center gap-1 text-[13px] font-semibold text-[#0F3D75] hover:underline"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>추가</span>
                    </button>
                    <input
                      ref={docInputRef}
                      type="file"
                      accept=".pdf,.docx,.hwp,.hwpx,.txt,.md"
                      className="hidden"
                      onChange={(e) => {
                        handleDocFiles(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </div>

                  <div className="space-y-2 text-[13px]">
                    {documents.map((d) => (
                      <div key={d.id} className="surface-inset space-y-2 px-3.5 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate font-medium text-[#0F172A]">{d.name}</div>
                            <div className="text-xs text-[#157347]">
                              핵심 정보 {d.facts.length}건 추출
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!isMockMode && draftRequestId) {
                                const ok = await deleteDocument(draftRequestId, d.id);
                                if (!ok) return;
                              }
                              setDocuments((prev) => prev.filter((item) => item.id !== d.id));
                              markDirty();
                            }}
                            aria-label={`${d.name} 삭제`}
                            className="cursor-pointer p-1 text-[#64748B] hover:text-[#C81E1E]"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                        {/* 1단계에서 추출된 핵심 팩트 2~3개 즉시 미리보기 */}
                        {d.facts.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {d.facts.slice(0, 3).map((fact) => (
                              <span
                                key={fact}
                                className="max-w-full truncate rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-[#334155] ring-1 ring-slate-200"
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
                        disabled={uploadingDoc}
                        onClick={() => docInputRef.current?.click()}
                        className={`w-full cursor-pointer rounded-lg border border-dashed py-5 text-[13px] font-medium transition disabled:cursor-wait disabled:opacity-60 ${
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

                {/* School Photos with Drag & Drop */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setPhotoDragging(true);
                  }}
                  onDragLeave={() => setPhotoDragging(false)}
                  onDrop={handlePhotoDrop}
                  className={`space-y-3 rounded-xl transition ${
                    photoDragging ? "bg-[#0F3D75]/[0.05] p-2.5 ring-2 ring-[#0F3D75]/40" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <ImageIcon className="h-4 w-4 text-[#4B5563]" />
                      <span className="text-[15px] font-bold text-[#111827]">사진</span>
                      <span className="tnum text-[13px] text-[#6B7280]">{photos.length}/6</span>
                      <InfoTip text="실제 캠퍼스·실습실 사진을 최대 6장 끌어다 놓거나 공용 사진함에서 고를 수 있어요. 1번 사진은 우측 미리보기에 바로 반영됩니다." />
                    </div>
                    <div className="flex items-center gap-2 text-[13px]">
                      <button
                        type="button"
                        onClick={() => setPhotoLibraryOpen(true)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border hairline-strong bg-white px-2 py-1 text-xs font-semibold text-[#111827] hover:bg-[#EEF2F6]"
                      >
                        <FolderOpen className="h-3.5 w-3.5 text-[#0F3D75]" />
                        <span>공용 사진함</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#0F3D75] hover:underline"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>추가</span>
                      </button>
                    </div>
                    <input
                      ref={photoInputRef}
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        handlePhotoFiles(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {photos.map((p, idx) => {
                      const imgSrc = p.dataUrl || p.imageUrl || null;
                      return (
                        <div
                          key={p.id}
                          className="group relative aspect-video overflow-hidden rounded-lg border hairline"
                          style={{ backgroundColor: p.color }}
                        >
                          <button
                            type="button"
                            onClick={() => setLightboxPhoto(p)}
                            aria-label={`${p.name} 크게 보기`}
                            className="block h-full w-full cursor-pointer text-left"
                          >
                            {imgSrc ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={imgSrc}
                                alt={p.name}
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
                              <span className="absolute top-1 left-1 z-10 rounded bg-[#0F3D75]/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                대표
                              </span>
                            )}
                            <span className="absolute inset-x-0 bottom-0 truncate bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white">
                              {idx + 1}. {p.name}
                            </span>
                          </button>
                          <div className="absolute top-1 right-1 flex gap-0.5 opacity-100 transition sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                            {idx > 0 && (
                              <button
                                type="button"
                                onClick={() => movePhoto(idx, -1)}
                                aria-label={`${p.name} 앞으로 이동`}
                                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded bg-black/75 text-white hover:bg-[#0F3D75]"
                              >
                                <ChevronLeft className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {idx < photos.length - 1 && (
                              <button
                                type="button"
                                onClick={() => movePhoto(idx, 1)}
                                aria-label={`${p.name} 뒤로 이동`}
                                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded bg-black/75 text-white hover:bg-[#0F3D75]"
                              >
                                <ChevronRight className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                if (p.dataUrl?.startsWith("blob:")) {
                                  URL.revokeObjectURL(p.dataUrl);
                                }
                                setPhotos((prev) => prev.filter((item) => item.id !== p.id));
                                markDirty();
                              }}
                              aria-label={`${p.name} 삭제`}
                              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded bg-black/75 text-white hover:bg-[#C81E1E]"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {photos.length < 6 && (
                      <button
                        type="button"
                        disabled={uploadingPhoto}
                        onClick={() => photoInputRef.current?.click()}
                        aria-label="사진 파일 올리기 또는 끌어다 놓기"
                        className={`flex aspect-video cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed text-xs font-medium transition disabled:cursor-wait disabled:opacity-60 ${
                          photoDragging
                            ? "border-[#0F3D75] bg-white text-[#0F3D75]"
                            : "hairline-strong text-[#4B5563] hover:bg-[#F8FAFC]"
                        }`}
                      >
                        <span className="text-base leading-none">+</span>
                        <span>
                          {uploadingPhoto ? "업로드 중…" : photoDragging ? "여기에 놓기" : "올리기"}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {fileError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-[13px] font-medium text-[#C81E1E]"
                >
                  {fileError}
                </div>
              )}

              {/* Bottom Flow Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t hairline pt-5 text-sm">
                <button
                  type="button"
                  disabled={loadingClarify || generatingProposals}
                  onClick={() => goToStep(2)}
                  className="h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-5 font-semibold hover:bg-[#EEF2F6] disabled:cursor-wait disabled:opacity-60"
                >
                  {loadingClarify ? "AI 질문 생성 중…" : "AI 질문으로 구체화 (선택)"}
                </button>
                <button
                  type="button"
                  disabled={generatingProposals || loadingClarify}
                  onClick={goGenerateProposals}
                  className="h-11 cursor-pointer rounded-lg bg-[#0F3D75] px-6 font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C] active:scale-[0.98] disabled:cursor-wait disabled:opacity-60"
                >
                  {generatingProposals ? "3가지 시안 생성 중…" : "3가지 시안 만들기 →"}
                </button>
              </div>
            </div>

            {/* Right Sticky Preview & Properties Panel */}
            <div className="space-y-5 lg:sticky lg:top-24 lg:col-span-4 lg:self-start">
              {/* Live Frame Preview (Supports 16:9 & 9:16 + 1st photo + subtitle & AI watermark) */}
              <div
                className={`relative flex flex-col justify-between overflow-hidden rounded-xl p-4 text-white shadow-md transition-all ${
                  aspectRatio === "9:16"
                    ? "mx-auto aspect-[9/16] max-w-[235px]"
                    : "aspect-video w-full"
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

                <div className="tnum relative z-10 flex flex-wrap items-center justify-between gap-1 text-[11px] text-white/90">
                  <span className="rounded bg-black/55 px-2 py-0.5 font-medium backdrop-blur-xs">
                    {durationSec}초 ({cutCount}컷) · {aspectRatio} · {resolution}
                  </span>
                  {(policy.enforceAiWatermark || showAiWatermark) && (
                    <span
                      title={policy.aiWatermarkText}
                      className="rounded bg-black/50 px-2 py-0.5 font-medium backdrop-blur-xs"
                    >
                      AI 생성 영상
                    </span>
                  )}
                </div>
                <div className="relative z-10 text-center text-[13px] font-semibold text-white/80 drop-shadow-xs">
                  충남도립대학교 · {dept}
                </div>
                <div className="relative z-10 flex justify-center">
                  <span
                    className="max-w-[94%] truncate rounded-md px-3 py-1.5 text-[13px] font-bold shadow-sm"
                    style={{
                      backgroundColor:
                        subtitleStyle === "highlight_yellow"
                          ? "#FACC15"
                          : subtitleStyle === "navy_bar"
                            ? "#0F3D75"
                            : "rgba(0,0,0,0.75)",
                      color: subtitleStyle === "highlight_yellow" ? "#111827" : "#FFFFFF",
                    }}
                  >
                    {liveSubtitleText}
                  </span>
                </div>
              </div>

              {/* Properties Panel */}
              <div className="surface-panel divide-y divide-hairline p-5 text-sm">
                <div className="flex items-center justify-between pb-3.5">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-[#4B5563]">길이</span>
                    <span className="tnum rounded bg-[#0F3D75]/10 px-1.5 py-0.5 text-[11px] font-semibold text-[#0F3D75]">
                      5초×{cutCount}컷
                    </span>
                  </div>
                  <div className="inline-flex rounded-lg bg-[#EEF2F6] p-0.5">
                    {([15, 20, 30] as VideoDurationSec[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => {
                          setDurationSec(d);
                          markDirty();
                        }}
                        className={`tnum cursor-pointer rounded-md px-3 py-1 text-[13px] font-semibold transition ${
                          durationSec === d
                            ? "bg-white text-[#111827] shadow-xs"
                            : "text-[#4B5563] hover:text-[#111827]"
                        }`}
                      >
                        {d}초
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between py-3.5">
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium text-[#475569]">화질</span>
                    <InfoTip
                      align="right"
                      text="Gemini Omni 1.2 Flash 공식 단가 기준 720p는 $0.070/초(가성비 최적), 1080p는 $0.104/초입니다."
                    />
                  </div>
                  <div className="inline-flex rounded-lg bg-[#EEF2F6] p-0.5">
                    {VIDEO_RESOLUTIONS.map((resOpt) => (
                      <button
                        key={resOpt.code}
                        type="button"
                        onClick={() => {
                          setResolution(resOpt.code);
                          markDirty();
                        }}
                        className={`tnum cursor-pointer rounded-md px-2.5 py-1 text-[13px] font-medium transition ${
                          resolution === resOpt.code
                            ? "bg-white font-semibold text-[#0F172A] shadow-xs"
                            : "text-[#475569] hover:text-[#0F172A]"
                        }`}
                      >
                        {resOpt.code === "720p" ? "720p 표준" : "1080p 고화질"}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between py-3.5">
                  <span className="font-medium text-[#475569]">비율</span>
                  <div className="inline-flex rounded-lg bg-[#EEF2F6] p-0.5">
                    {ASPECT_RATIOS.map((ar) => (
                      <button
                        key={ar.code}
                        type="button"
                        onClick={() => {
                          setAspectRatio(ar.code);
                          markDirty();
                        }}
                        className={`tnum cursor-pointer rounded-md px-2.5 py-1 text-[13px] font-medium transition ${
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

                <div className="flex items-center justify-between gap-3 py-3.5">
                  <div className="flex shrink-0 items-center gap-1.5">
                    <label htmlFor="studio-bgm" className="font-medium text-[#475569]">
                      배경음악
                    </label>
                    <InfoTip
                      align="right"
                      text="5초 컷마다 음악이 끊기지 않도록 Omni 클립은 무음(현장음)으로 뽑고, FFmpeg 합성 시 전체 길이에 맞춰 통 BGM을 자연스럽게 깔아줍니다."
                    />
                  </div>
                  <Select
                    id="studio-bgm"
                    compact
                    wrapperClassName="w-48"
                    value={bgmPreset}
                    onChange={(e) => {
                      setBgmPreset(e.target.value as BgmPresetCode);
                      markDirty();
                    }}
                  >
                    {BGM_PRESETS.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.label}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="flex items-center justify-between gap-3 py-3.5">
                  <div className="flex shrink-0 items-center gap-1.5">
                    <label htmlFor="studio-voice" className="font-medium text-[#475569]">
                      목소리
                    </label>
                    {playingVoice && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#0F3D75]/10 px-1.5 py-0.5 text-[11px] font-semibold text-[#0F3D75]">
                        <span className="dot-pulse h-1.5 w-1.5 rounded-full bg-[#0F3D75]" />
                        재생 중
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Select
                      id="studio-voice"
                      compact
                      wrapperClassName="w-40"
                      value={ttsVoice}
                      onChange={(e) => {
                        stopVoicePreview();
                        setPlayingVoice(false);
                        setTtsVoice(e.target.value);
                        markDirty();
                      }}
                    >
                      {TTS_VOICES.map((v) => (
                        <option key={v.code} value={v.code}>
                          {v.name}
                        </option>
                      ))}
                    </Select>
                    <button
                      type="button"
                      aria-label={playingVoice ? "미리듣기 정지" : "목소리 미리듣기"}
                      title={playingVoice ? "정지" : "미리듣기 (PC 스피커 확인)"}
                      onClick={handleVoiceToggle}
                      className={`flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border transition ${
                        playingVoice
                          ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                          : "hairline-strong bg-white text-[#0F3D75] hover:bg-[#EEF2F6]"
                      }`}
                    >
                      {playingVoice ? (
                        <Square className="h-3.5 w-3.5 fill-current" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between py-3.5">
                  <span className="font-semibold text-[#4B5563]">자막</span>
                  <div className="inline-flex rounded-lg bg-[#EEF2F6] p-0.5">
                    {SUBTITLE_STYLES.map((st) => (
                      <button
                        key={st.code}
                        type="button"
                        onClick={() => {
                          setSubtitleStyle(st.code);
                          markDirty();
                        }}
                        className={`cursor-pointer rounded-md px-2.5 py-1 text-[13px] font-semibold transition ${
                          subtitleStyle === st.code
                            ? "bg-white text-[#111827] shadow-xs"
                            : "text-[#4B5563] hover:text-[#111827]"
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between py-3.5">
                  <label htmlFor="studio-publish-date" className="font-semibold text-[#4B5563]">
                    희망 배포일
                  </label>
                  <input
                    id="studio-publish-date"
                    type="date"
                    min={todayKst}
                    value={desiredPublishDate}
                    onChange={(e) => {
                      setDesiredPublishDate(e.target.value);
                      markDirty();
                    }}
                    className="tnum h-9 rounded-lg border hairline-strong px-2.5 text-[13px] outline-none focus:border-[#0F3D75]"
                  />
                </div>

                <div className="flex items-center justify-between py-3.5">
                  <div className="flex items-center gap-1.5">
                    <label htmlFor="studio-ai-watermark" className="font-semibold text-[#4B5563]">
                      AI 표기
                    </label>
                    <InfoTip
                      align="right"
                      text="AI 기본법 제31조에 따라 영상 우측 상단에 AI 생성 안내 문구를 표시합니다."
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    {policy.enforceAiWatermark && (
                      <span className="rounded bg-[#0F3D75]/10 px-2 py-0.5 text-[11px] font-semibold text-[#0F3D75]">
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
                        markDirty();
                      }}
                      className="h-4 w-4 accent-[#0F3D75] disabled:cursor-not-allowed"
                    />
                  </div>
                </div>

                {/* KRW-First Cost Breakdown (Gemini Omni 1.2 Flash) */}
                <div className="space-y-1.5 pt-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-[#4B5563]">총 예상 비용</span>
                      <InfoTip
                        align="right"
                        text={`Gemini 3.5 Flash-Lite 3안 기획(${formatUsd(estProposalCost)}) 후 최종 1개만 Omni ${resolution}(5초×${cutCount}컷)로 병렬 생성합니다. 360p 프리뷰 시 ${formatUsd(estPreview360pCost)}, 완성 후 특정 1컷(5초)만 재생성 시 ${formatKrwApprox(estSingleCutCost)}(${formatUsd(estSingleCutCost)})만 듭니다. (${EXCHANGE_RATE_LABEL})`}
                      />
                    </div>
                    <span className="tnum text-base font-bold text-[#0F3D75]">
                      {formatKrwApprox(estTotalCost)}
                    </span>
                  </div>
                  <div className="tnum flex justify-between text-xs text-[#6B7280]">
                    <span>
                      기획 {formatUsd(estProposalCost)} + Omni({resolution}) {formatUsd(estVideoCost)}
                    </span>
                    <span>총 {formatUsd(estTotalCost)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: OPTIONAL AI CLARIFICATION (Explicit Single vs Multi-select Rules) */}
        {step === 2 && (
          <div className="mx-auto max-w-3xl space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold tracking-tight">AI 보충 질문 (선택)</h2>
              <button
                type="button"
                onClick={goGenerateProposals}
                className="cursor-pointer text-sm font-semibold text-[#4B5563] hover:text-[#111827] hover:underline"
              >
                건너뛰기 →
              </button>
            </div>

            {allDocFacts.length > 0 && (
              <div className="surface-panel space-y-3 p-5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-bold text-[#0F3D75]">
                    <span>문서 추출 정보</span>
                    <InfoTip text="첨부한 문서에서 찾은 핵심 정보입니다. 영상에 넣을 항목만 체크하세요." />
                  </div>
                  <span className="text-xs text-[#6B7280]">
                    AI 추천 항목 자동 선택됨 · 필요에 따라 선택/해제하세요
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
                        className={`cursor-pointer rounded-lg border px-3 py-1.5 text-[13px] font-semibold ${
                          checked
                            ? "border-[#0F3D75] bg-[#0F3D75]/10 text-[#0F3D75]"
                            : "hairline-strong bg-[#F8FAFC] text-[#4B5563]"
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

            <div className="space-y-4">
              {clarifyQuestions.length === 0 ? (
                <div className="surface-panel p-8 text-center text-sm text-[#4B5563]">
                  추가로 필요한 보충 질문이 없습니다. 바로 3가지 시안을 만들어 보세요.
                </div>
              ) : (
                clarifyQuestions.map((q) => {
                  const picked = qaSelected[q.id] ?? [];
                  return (
                    <div key={q.id} className="surface-panel space-y-3 p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[15px] font-bold text-[#111827]">{q.question}</div>
                        <span className="rounded-md bg-[#F8FAFC] px-2 py-0.5 text-xs font-medium text-[#6B7280]">
                          {q.hint}
                        </span>
                      </div>
                      <div
                        role={q.mode === "single" ? "radiogroup" : "group"}
                        aria-label={q.question}
                        className="flex flex-wrap gap-2 text-[13px]"
                      >
                        {q.chips.map((chip) => {
                          const on = picked.includes(chip);
                          return (
                            <button
                              key={chip}
                              type="button"
                              role={q.mode === "single" ? "radio" : undefined}
                              aria-checked={q.mode === "single" ? on : undefined}
                              aria-pressed={q.mode === "multi" ? on : undefined}
                              onClick={() => {
                                setQaSelected((prev) => {
                                  if (q.mode === "single") {
                                    return { ...prev, [q.id]: [chip] };
                                  }
                                  if (on) {
                                    return { ...prev, [q.id]: picked.filter((x) => x !== chip) };
                                  }
                                  if (picked.length >= q.maxSelect) {
                                    showToast(`최대 ${q.maxSelect}개까지 선택할 수 있어요.`, {
                                      type: "warning",
                                    });
                                    return prev;
                                  }
                                  return { ...prev, [q.id]: [...picked, chip] };
                                });
                                markDirty();
                              }}
                              className={`cursor-pointer rounded-lg border px-3.5 py-2 font-semibold transition ${
                                on
                                  ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                                  : "hairline-strong bg-white text-[#111827] hover:bg-[#EEF2F6]"
                              }`}
                            >
                              {chip}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex justify-between pt-2 text-sm">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-5 font-semibold hover:bg-[#EEF2F6]"
              >
                ← 이전
              </button>
              <button
                type="button"
                disabled={generatingProposals}
                onClick={goGenerateProposals}
                className="h-11 cursor-pointer rounded-lg bg-[#0F3D75] px-6 font-semibold text-white shadow-xs hover:bg-[#0A2E5C] disabled:cursor-wait disabled:opacity-60"
              >
                {generatingProposals ? "3가지 시안 생성 중…" : "3가지 시안 만들기 →"}
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: 3-PROPOSAL STORYBOARD SELECTION (5s × N-cut Gemini Omni Architecture) */}
        {step === 3 && activeProposal && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-bold tracking-tight">시안 선택</h2>
                <span className="tnum rounded-full bg-[#0F3D75]/10 px-2.5 py-0.5 text-xs font-semibold text-[#0F3D75]">
                  {durationSec}초 = 5초 × {activeProposal.scenes.length}컷 병렬 구성 · {resolution} ·{" "}
                  {aspectRatio}
                </span>
                <InfoTip text="Gemini 3.5 Flash-Lite로 3가지 5초 단위 콘티를 먼저 기획(약 15원)한 뒤, 선택한 1안만 Gemini Omni 1.2 Flash로 병렬 생성합니다. 완성 후에도 특정 5초 컷만 골라 저렴하게 재생성할 수 있습니다." />
              </div>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="cursor-pointer text-sm font-semibold text-[#4B5563] hover:text-[#111827] hover:underline"
              >
                ← 입력 수정
              </button>
            </div>

            {proposalsStale && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900">
                <span>
                  1·2단계 입력(영상 길이 {durationSec}초 → 5초×{cutCount}컷 등)이 변경되었습니다. 새
                  설정에 맞춰 시안을 다시 생성할 수 있습니다.
                </span>
                <button
                  type="button"
                  onClick={goGenerateProposals}
                  className="h-9 cursor-pointer rounded-lg bg-[#0F3D75] px-4 text-xs font-semibold text-white"
                >
                  시안 새로 만들기
                </button>
              </div>
            )}

            {/* Keyboard-accessible Radio Group for 3 Proposal Variants */}
            <div
              role="radiogroup"
              aria-label="3가지 시안 선택"
              className="grid grid-cols-1 gap-5 lg:grid-cols-3"
            >
              {proposals.map((pr, pIdx) => {
                const selected = pr.id === selectedPropId;
                const stripCols =
                  pr.scenes.length === 4
                    ? aspectRatio === "9:16"
                      ? "grid-cols-4"
                      : "grid-cols-2"
                    : "grid-cols-3";
                return (
                  <div
                    key={pr.id}
                    role="radio"
                    aria-checked={selected}
                    tabIndex={0}
                    onClick={() => {
                      if (pr.id !== selectedPropId) {
                        setSelectedPropId(pr.id);
                        if (!dirty) setDirty(true);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        if (pr.id !== selectedPropId) {
                          setSelectedPropId(pr.id);
                          if (!dirty) setDirty(true);
                        }
                      }
                    }}
                    className={`surface-panel cursor-pointer space-y-3.5 p-5 transition ${
                      selected
                        ? "border-[#0F3D75] ring-2 ring-[#0F3D75]/20"
                        : "hover:border-[#0F3D75]/40"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="min-w-0">
                        <span className="text-[13px] font-bold text-[#0F3D75]">{pr.code}안</span>
                        <span className="ml-2 text-base font-bold text-[#111827]">{pr.name}</span>
                        <span className="tnum ml-2 text-xs font-medium text-[#6B7280]">
                          {pr.scenes.length}컷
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
                    <div className={`grid ${stripCols} gap-2`}>
                      {pr.scenes.map((sc) => {
                        const mapped = photos.find((p) => p.id === sc.photoId);
                        const imgSrc = mapped?.dataUrl || mapped?.imageUrl || sc.imageUrl || null;
                        return (
                          <div
                            key={sc.sceneNo}
                            className="relative overflow-hidden rounded-md bg-[#0B0F17]"
                          >
                            <VideoThumbnail
                              seed={pIdx * 6 + sc.sceneNo}
                              baseColor={mapped ? mapped.color : sc.bg}
                              imageUrl={imgSrc}
                              durationSec={OMNI_CUT_SEC}
                              aspectRatio={aspectRatio}
                              verticalFrame={aspectRatio === "9:16"}
                              compact
                            />
                            <span className="tnum absolute top-1 left-1 z-10 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-white/95">
                              {aspectRatio === "9:16"
                                ? `컷${sc.sceneNo}`
                                : (sc.timeRangeLabel ?? `컷${sc.sceneNo}`)}
                            </span>
                            {aspectRatio !== "9:16" && (
                              <span className="absolute bottom-1 left-1 z-10 max-w-[90%] truncate rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white">
                                {mapped ? mapped.name : sc.label}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <p className="line-clamp-2 text-[13px] leading-relaxed text-[#4B5563]">
                      {pr.scenes[0]?.narrationKo}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Selected Variant 5s Cut Customization with Live Char/Time Validation & Omni Prompt */}
            <div className="surface-panel space-y-5 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-base font-bold text-[#111827]">
                    {activeProposal.code}안 5초 컷별 편집 · 사진 연결 (총 {activeProposal.scenes.length}
                    컷)
                  </span>
                  <span
                    className={`tnum rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      activeProposalOverLimit
                        ? "bg-red-50 text-[#C81E1E] ring-1 ring-red-200"
                        : "bg-[#F8FAFC] text-[#4B5563]"
                    }`}
                  >
                    전체 {activeProposalTotalChars}/{limits.hardMax}자 · 약 {activeProposalEstSec}초
                  </span>
                </div>
                <span className="tnum text-[13px] font-semibold text-[#4B5563]">
                  Omni {resolution} 렌더링{" "}
                  <strong className="text-[#0F3D75]">{formatKrwApprox(estVideoCost)}</strong> (
                  {formatUsd(estVideoCost)})
                </span>
              </div>

              <div
                className={`grid grid-cols-1 gap-4 ${
                  aspectRatio === "9:16"
                    ? "lg:grid-cols-2"
                    : activeProposal.scenes.length === 4
                      ? "sm:grid-cols-2"
                      : "sm:grid-cols-2 lg:grid-cols-3"
                }`}
              >
                {activeProposal.scenes.map((sc, sIdx) => {
                  const mapped = photos.find((p) => p.id === sc.photoId);
                  const imgSrc = mapped?.dataUrl || mapped?.imageUrl || sc.imageUrl || null;
                  const sceneChars = sc.narrationKo.trim().length;
                  const sceneSec = +(sceneChars / 5.2).toFixed(1);
                  const promptOpen = Boolean(openPromptScenes[sc.sceneNo]);
                  const cutStart = (sc.sceneNo - 1) * OMNI_CUT_SEC;
                  const cutEnd = sc.sceneNo * OMNI_CUT_SEC;
                  const rangeBadge =
                    sc.timeRangeLabel ??
                    `00:${String(cutStart).padStart(2, "0")}~00:${String(cutEnd).padStart(2, "0")}`;
                  const isVerticalCut = aspectRatio === "9:16";

                  return (
                    <div
                      key={sc.sceneNo}
                      className="surface-inset flex flex-col justify-between gap-3 p-4 text-sm"
                    >
                      {/* Clean Card Header — Keeps media 100% unobstructed */}
                      <div className="flex items-center justify-between gap-2 border-b hairline pb-2.5">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="tnum shrink-0 rounded-md bg-[#0F3D75]/10 px-2 py-0.5 text-xs font-bold text-[#0F3D75]">
                            컷 {sc.sceneNo}
                          </span>
                          <span className="tnum truncate text-xs font-medium text-[#64748B]">
                            {rangeBadge}
                          </span>
                        </div>
                        <span className="tnum shrink-0 text-xs font-medium text-[#475569]">
                          {sceneChars}자 · 약 {sceneSec}초
                        </span>
                      </div>

                      <div
                        className={
                          isVerticalCut
                            ? "flex flex-col gap-3.5 sm:flex-row sm:items-start"
                            : "space-y-3"
                        }
                      >
                        {/* Media Preview: Zero dead black sidebars on 9:16 */}
                        <div
                          className={
                            isVerticalCut
                              ? "relative mx-auto w-28 shrink-0 overflow-hidden rounded-lg bg-[#0B0F17] shadow-xs ring-1 ring-slate-900/10 sm:mx-0 sm:w-32"
                              : "relative overflow-hidden rounded-lg bg-[#0B0F17]"
                          }
                        >
                          <VideoThumbnail
                            seed={sc.sceneNo + 10}
                            baseColor={mapped ? mapped.color : sc.bg}
                            imageUrl={imgSrc}
                            durationSec={sc.durationSec ?? OMNI_CUT_SEC}
                            aspectRatio={aspectRatio}
                            verticalFrame={isVerticalCut}
                            compact
                          />
                          <span
                            title={mapped ? `참조 사진: ${mapped.name}` : sc.label}
                            className="absolute right-1.5 bottom-1.5 left-1.5 z-10 truncate rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs"
                          >
                            {mapped ? mapped.name : sc.label}
                          </span>
                        </div>

                        {/* Cut Controls: Script + Reference Photo + Collapsible English Prompt */}
                        <div className="min-w-0 flex-1 space-y-3">
                          <div>
                            <label
                              htmlFor={`scene-narration-${sc.sceneNo}`}
                              className="mb-1 block text-xs font-semibold text-[#475569]"
                            >
                              컷 {sc.sceneNo} 한국어 대본·자막
                            </label>
                            <textarea
                              id={`scene-narration-${sc.sceneNo}`}
                              rows={isVerticalCut ? 3 : 2}
                              value={sc.narrationKo}
                              aria-invalid={sceneChars === 0}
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
                              className={`w-full resize-none rounded-lg border p-2.5 text-[13px] leading-relaxed outline-none focus:border-[#0F3D75] ${
                                sceneChars === 0
                                  ? "border-[#C81E1E] bg-red-50/40"
                                  : "hairline bg-white"
                              }`}
                            />
                            {sceneChars === 0 && (
                              <p
                                role="alert"
                                className="mt-1 text-xs font-medium text-[#C81E1E]"
                              >
                                컷 {sc.sceneNo} 대본을 입력해 주세요. 빈 대본은 영상 생성에 사용할 수 없습니다.
                              </p>
                            )}
                          </div>

                          <div>
                            <label
                              htmlFor={`scene-photo-${sc.sceneNo}`}
                              className="mb-1 block text-xs font-semibold text-[#475569]"
                            >
                              참조 사진 (Omni I2V)
                            </label>
                            <Select
                              id={`scene-photo-${sc.sceneNo}`}
                              compact
                              wrapperClassName="w-full"
                              value={sc.photoId ?? ""}
                              onChange={(e) => {
                                const pid = e.target.value || null;
                                setProposals((prev) =>
                                  prev.map((p) =>
                                    p.id !== activeProposal.id
                                      ? p
                                      : {
                                          ...p,
                                          scenes: p.scenes.map((item, i) =>
                                            i === sIdx ? { ...item, photoId: pid } : item,
                                          ),
                                        },
                                  ),
                                );
                                if (!dirty) setDirty(true);
                              }}
                            >
                              <option value="">AI 키프레임 자동 생성</option>
                              {photos.map((ph) => (
                                <option key={ph.id} value={ph.id}>
                                  학교 사진: {ph.name}
                                </option>
                              ))}
                            </Select>
                          </div>

                          {/* Collapsible English Visual Prompt for Gemini Omni 1.2 Flash */}
                          <div className="border-t hairline pt-2.5">
                            <button
                              type="button"
                              aria-expanded={promptOpen}
                              onClick={() =>
                                setOpenPromptScenes((prev) => ({
                                  ...prev,
                                  [sc.sceneNo]: !prev[sc.sceneNo],
                                }))
                              }
                              className="flex w-full cursor-pointer items-center justify-between text-xs font-semibold text-[#475569] hover:text-[#0F3D75]"
                            >
                              <span>영문 영상 프롬프트 (Omni 5s)</span>
                              <ChevronDown
                                className={`h-3.5 w-3.5 transition-transform ${
                                  promptOpen ? "rotate-180" : ""
                                }`}
                              />
                            </button>
                            {promptOpen && (
                              <div className="mt-2 space-y-1.5">
                                <label htmlFor={`scene-prompt-${sc.sceneNo}`} className="sr-only">
                                  컷 {sc.sceneNo} 영문 영상 프롬프트
                                </label>
                                <textarea
                                  id={`scene-prompt-${sc.sceneNo}`}
                                  rows={3}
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
                                  placeholder="English cinematic prompt for Gemini Omni 1.2 Flash (5s cut)"
                                  className="w-full resize-none rounded-lg border hairline bg-white p-2 font-mono text-[11px] leading-relaxed text-[#374151] outline-none focus:border-[#0F3D75]"
                                />
                                <p className="text-[11px] leading-snug text-[#64748B]">
                                  한글 깨짐·음악 끊김 방지를 위해{" "}
                                  <code className="rounded bg-white px-1 text-[10px]">
                                    no music, no text
                                  </code>{" "}
                                  조건이 자동 유지됩니다.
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

              {/* Step 3 Bottom Primary CTA Row */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t hairline pt-5 text-sm">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-5 font-semibold hover:bg-[#EEF2F6]"
                >
                  ← 이전 (AI 질문)
                </button>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="tnum text-[13px] text-[#4B5563]">
                    {activeProposal.code}안 · 5초×{activeProposal.scenes.length}컷 ({resolution}) ·{" "}
                    {formatKrwApprox(estVideoCost)} ({formatUsd(estVideoCost)})
                  </span>
                  <button
                    type="button"
                    disabled={step3SubmitBlocked}
                    title={step3SubmitDisabledReason}
                    onClick={handleFinalSubmit}
                    className="h-11 cursor-pointer rounded-lg bg-[#0F3D75] px-6 font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {submitting ? "요청 중…" : `영상 만들기 (${formatKrwApprox(estVideoCost)})`}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Sticky Bottom Action Bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t hairline bg-white/95 px-4 py-3 shadow-lg backdrop-blur-sm md:hidden">
        {step === 1 && (
          <button
            type="button"
            disabled={generatingProposals || loadingClarify}
            onClick={goGenerateProposals}
            className="h-11 w-full cursor-pointer rounded-lg bg-[#0F3D75] text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {generatingProposals ? "시안 생성 중…" : "3가지 시안 만들기 →"}
          </button>
        )}
        {step === 2 && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={generatingProposals || loadingClarify}
              onClick={() => setStep(1)}
              className="h-11 cursor-pointer rounded-lg border hairline-strong bg-white text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              ← 이전
            </button>
            <button
              type="button"
              disabled={generatingProposals || loadingClarify}
              onClick={goGenerateProposals}
              className="h-11 cursor-pointer rounded-lg bg-[#0F3D75] text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {generatingProposals ? "시안 생성 중…" : "3가지 시안 만들기"}
            </button>
          </div>
        )}
        {step === 3 && (
          <button
            type="button"
            disabled={step3SubmitBlocked}
            title={step3SubmitDisabledReason}
            onClick={handleFinalSubmit}
            className="h-11 w-full cursor-pointer rounded-lg bg-[#0F3D75] text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? "요청 중…" : `영상 만들기 (${formatKrwApprox(estVideoCost)})`}
          </button>
        )}
      </div>

      {/* Campus Public Photo Library Modal (Real Editorial Campus Photos) */}
      <Modal
        open={photoLibraryOpen}
        onClose={() => setPhotoLibraryOpen(false)}
        title="충남도립대 공용 사진함"
        description="원하는 학교 공식 사진을 선택하면 영상 장면에 바로 배치할 수 있습니다."
        maxWidthClass="max-w-2xl"
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {CAMPUS_PHOTO_LIBRARY.map((item, idx) => {
            const added = photos.some((p) => p.name === item.name);
            return (
              <button
                key={item.id}
                type="button"
                disabled={added}
                onClick={() => addFromLibrary(item)}
                className="group overflow-hidden rounded-xl border hairline text-left transition hover:border-[#0F3D75] disabled:cursor-not-allowed disabled:opacity-55"
              >
                <VideoThumbnail
                  seed={idx + 20}
                  baseColor={item.color}
                  imageUrl={item.imageUrl}
                  durationSec={20}
                  compact
                />
                <div className="p-2.5">
                  <div className="truncate text-[13px] font-semibold text-[#111827]">
                    {item.name}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-xs text-[#6B7280]">
                    <span>{item.category}</span>
                    <span className="font-semibold text-[#0F3D75]">
                      {added ? "추가됨" : "+ 선택"}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </Modal>

      {/* Photo Lightbox Modal */}
      <Modal
        open={Boolean(lightboxPhoto)}
        onClose={() => setLightboxPhoto(null)}
        title={lightboxPhoto?.name ?? "사진 미리보기"}
        maxWidthClass="max-w-lg"
      >
        {lightboxPhoto && (
          <div
            className="flex aspect-video items-center justify-center overflow-hidden rounded-lg text-base font-bold text-white"
            style={{ backgroundColor: lightboxPhoto.color }}
          >
            {lightboxPhoto.dataUrl || lightboxPhoto.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={lightboxPhoto.dataUrl || lightboxPhoto.imageUrl}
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
            )}
          </div>
        )}
      </Modal>

      {/* Unsaved Leave Confirm Dialog */}
      <ConfirmDialog
        open={leaveConfirmOpen}
        onClose={() => setLeaveConfirmOpen(false)}
        title="작성 중인 내용이 저장되지 않았습니다"
        message="지금 나가면 수정한 제목·대본·첨부 내용이 사라집니다. 임시저장 후 이동하시겠습니까?"
        confirmLabel="임시저장 후 나가기"
        secondaryLabel="저장 안 하고 나가기"
        cancelLabel="계속 작성"
        onConfirm={() => {
          setLeaveConfirmOpen(false);
          handleSaveDraft(pendingLeaveHref);
        }}
        onSecondary={() => {
          setLeaveConfirmOpen(false);
          clearAutoDraft();
          setDirty(false);
          router.push(pendingLeaveHref);
        }}
      />

      {/* Preset Overwrite Confirm Dialog */}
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
    </div>
  );
}
