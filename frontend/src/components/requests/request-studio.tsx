"use client";

import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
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
import { useEffect, useRef, useState } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { VideoThumbnail } from "@/components/ui/video-thumbnail";
import { buildSmartProposals, canEditRequest, useAppStore } from "@/lib/mock-store";
import { playVoicePreview, stopVoicePreview } from "@/lib/utils/audio-preview";
import { formatKrwApprox, formatUsd, getTodayKstStr } from "@/lib/utils/date";
import {
  CAMPUS_PHOTO_LIBRARY,
  CNSU_DEPARTMENTS,
  SCRIPT_CHAR_LIMITS,
  SUBTITLE_STYLES,
  TTS_VOICES,
  type ContentRequestItem,
  type ProposalVariant,
  type RequestDocument,
  type RequestPhoto,
  type ScriptMode,
  type SubtitleStyleCode,
  type VideoDurationSec,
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
    chips: ["등록금 0원 (전액장학금)", "공직·취업 높은 합격률", "최신 실습실·기숙사", "면접 중심 선발"],
  },
  {
    id: "q2",
    question: "2. 영상 분위기는 어느 쪽이 좋을까요?",
    chips: ["신뢰감 있는 공식 안내", "빠르고 경쾌한 숏폼", "따뜻한 캠퍼스 감성"],
  },
  {
    id: "q3",
    question: "3. 마무리 행동 유도(CTA)는 무엇인가요?",
    chips: ["입학처 홈페이지 확인", "수시 원서접수 일정 강조", "입시설명회 신청"],
  },
];

const PHOTO_COLORS = ["#1B365D", "#1E4337", "#2B3A4A", "#3A2D42", "#2D3E50", "#4A3F35"];

function defaultPublishDate(): string {
  const today = getTodayKstStr();
  const [y, m, d] = today.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 7));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(
    dt.getUTCDate(),
  ).padStart(2, "0")}`;
}

export function RequestStudio({
  existing,
  initialStep = 1,
}: {
  existing?: ContentRequestItem;
  initialStep?: 1 | 2 | 3;
}) {
  const router = useRouter();
  const { createOrUpdateRequest, currentUser, policy, showToast } = useAppStore();

  const [step, setStep] = useState<1 | 2 | 3>(existing ? initialStep : 1);
  const [dirty, setDirty] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [activePresetIdx, setActivePresetIdx] = useState<number | null>(null);
  const [pendingPresetIdx, setPendingPresetIdx] = useState<number | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [photoLibraryOpen, setPhotoLibraryOpen] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [playingVoice, setPlayingVoice] = useState(false);
  const [proposalsGenerated, setProposalsGenerated] = useState(Boolean(existing?.proposals?.length));
  const [proposalsStale, setProposalsStale] = useState(false);

  // Step 1 form state — 신규 요청은 빈 폼으로 시작해 기존 영상과 혼동 방지
  const [title, setTitle] = useState(existing?.title ?? "");
  const [dept, setDept] = useState(existing?.dept ?? currentUser?.dept ?? "입학홍보처");
  const [purpose, setPurpose] = useState(existing?.purpose ?? "");
  const [durationSec, setDurationSec] = useState<VideoDurationSec>(existing?.durationSec ?? 20);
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

  // Step 2 clarify state
  const [selectedFacts, setSelectedFacts] = useState<string[]>(() =>
    existing?.documents?.flatMap((d) => d.facts.slice(0, 2)) ?? [],
  );
  const [qaSelected, setQaSelected] = useState<Record<string, string[]>>({
    q1: ["등록금 0원 (전액장학금)"],
    q2: ["신뢰감 있는 공식 안내"],
    q3: ["입학처 홈페이지 확인"],
  });

  // Step 3 proposals state
  const [proposals, setProposals] = useState<ProposalVariant[]>(() =>
    existing?.proposals?.length
      ? existing.proposals
      : buildSmartProposals({ title: existing?.title ?? "", dept, purpose: existing?.purpose ?? "" }),
  );
  const [selectedPropId, setSelectedPropId] = useState<string>(
    existing?.selectedProposalId ?? "prop-a",
  );

  const docInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  // 브라우저 탭 닫기 이탈 방지 + 언마운트 시 음성 정지
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirty || submitting) return;
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      stopVoicePreview();
    };
  }, [dirty, submitting]);

  // RBAC 권한 가드: 검수자 또는 편집 권한 없는 요청 차단
  const hasAccess =
    currentUser &&
    currentUser.role !== "REVIEWER" &&
    (!existing || canEditRequest(existing, currentUser));

  if (!hasAccess) {
    return (
      <div className="min-h-screen bg-[#F3F3EF] px-6 py-20">
        <div className="surface-panel mx-auto max-w-md space-y-4 p-10 text-center">
          <h1 className="text-lg font-bold text-[#111418]">접근 권한이 없습니다</h1>
          <p className="text-sm text-[#525965]">
            {currentUser?.role === "REVIEWER"
              ? "검수자 계정은 영상을 생성하거나 수정할 수 없습니다."
              : "이 요청을 수정할 권한이 없거나 이미 제작·배포가 진행된 상태입니다."}
          </p>
          <Link
            href="/requests"
            className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
          >
            제작 현황으로 이동
          </Link>
        </div>
      </div>
    );
  }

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
    setScriptText(p.script);
    setActivePresetIdx(idx);
    setDirty(true);
    if (proposalsGenerated) setProposalsStale(true);
    setValidationError(null);
    showToast(`‘${p.label}’ 템플릿을 불러왔어요.`);
  };

  const requestPreset = (idx: number) => {
    const hasTyped = Boolean(title.trim() || purpose.trim() || scriptText.trim());
    if (hasTyped && activePresetIdx !== idx) {
      setPendingPresetIdx(idx);
      return;
    }
    applyPresetImmediately(idx);
  };

  const handleDocFiles = (files: FileList | null) => {
    if (!files) return;
    setFileError(null);
    const allowed = [".pdf", ".docx", ".hwp", ".hwpx", ".txt", ".md"];
    const next: RequestDocument[] = [];
    for (const f of Array.from(files)) {
      if (documents.length + next.length >= 3) {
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
      const extracted = [
        `${f.name.replace(/\.[^.]+$/, "")} 주요 일정 반영`,
        "전액장학금 · 공립대 등록금 혜택",
      ];
      next.push({
        id: `doc-${Date.now()}-${Math.random()}`,
        name: f.name,
        sizeLabel: `${Math.max(0.1, f.size / (1024 * 1024)).toFixed(1)}MB`,
        facts: extracted,
      });
    }
    if (next.length) {
      setDocuments((prev) => [...prev, ...next]);
      setSelectedFacts((prev) => Array.from(new Set([...prev, ...next.flatMap((d) => d.facts)])));
      markDirty();
      showToast(`참고 문서 ${next.length}건에서 핵심 정보를 추출했어요.`);
    }
  };

  const handlePhotoFiles = (files: FileList | null) => {
    if (!files) return;
    setFileError(null);
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    for (const f of Array.from(files)) {
      if (photos.length >= 6) {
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
      const reader = new FileReader();
      reader.onload = () => {
        setPhotos((prev) => {
          if (prev.length >= 6) return prev;
          return [
            ...prev,
            {
              id: `ph-${Date.now()}-${Math.random()}`,
              name: f.name,
              color: PHOTO_COLORS[prev.length % PHOTO_COLORS.length],
              dataUrl: typeof reader.result === "string" ? reader.result : undefined,
              role: "I2V_REF",
            },
          ];
        });
        markDirty();
      };
      reader.readAsDataURL(f);
    }
  };

  const addFromLibrary = (item: (typeof CAMPUS_PHOTO_LIBRARY)[number]) => {
    if (photos.length >= 6) {
      showToast("사진은 최대 6장까지 등록할 수 있어요.");
      return;
    }
    if (photos.some((p) => p.name === item.name)) {
      showToast("이미 추가된 학교 사진이에요.");
      return;
    }
    setPhotos((prev) => [
      ...prev,
      {
        id: `ph-${Date.now()}-${item.id}`,
        name: item.name,
        color: item.color,
        role: "I2V_REF",
      },
    ]);
    markDirty();
    showToast(`‘${item.name}’을(를) 추가했어요.`);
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

  const limits = SCRIPT_CHAR_LIMITS[durationSec];
  const charLen = scriptText.trim().length;
  const estSec = +(charLen / 5.2).toFixed(1);
  const estProposalCost = 0.03;
  const estVideoCost = +(durationSec * 0.084).toFixed(2);
  const estTotalCost = +(estProposalCost + estVideoCost).toFixed(2);
  const activeProposal = proposals.find((p) => p.id === selectedPropId) ?? proposals[0];
  const allDocFacts = Array.from(new Set(documents.flatMap((d) => d.facts)));
  const lastRejection = existing?.reviews.find((r) => r.decision === "REJECTED");

  const validateStep1 = (): boolean => {
    if (!title.trim()) {
      setValidationError("영상 제목을 입력해 주세요.");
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

  const goGenerateProposals = () => {
    if (!validateStep1()) return;
    const generated = buildSmartProposals({
      title: title.trim(),
      dept,
      purpose: purpose.trim(),
      durationSec,
      scriptMode,
      scriptText,
      selectedFacts,
      qaSelected,
    });
    setProposals(generated);
    setSelectedPropId(generated[0].id);
    setProposalsGenerated(true);
    setProposalsStale(false);
    setStep(3);
    showToast(`입력 내용을 반영해 3가지 시안을 만들었어요. (${formatUsd(estProposalCost)})`);
  };

  const goToStep = (target: 1 | 2 | 3) => {
    if (target === 1) {
      setStep(1);
      return;
    }
    if (!validateStep1()) return;
    if (target === 3 && (!proposalsGenerated || proposalsStale)) {
      goGenerateProposals();
      return;
    }
    setStep(target);
  };

  const handleSaveDraft = (redirectTo = "/requests") => {
    if (!title.trim()) {
      setValidationError("임시저장하려면 영상 제목을 입력해 주세요.");
      setStep(1);
      return;
    }
    const res = createOrUpdateRequest({
      id: existing?.id,
      title: title.trim(),
      dept,
      purpose,
      durationSec,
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
      showToast(res.error);
      return;
    }
    setDirty(false);
    showToast(step === 3 ? "시안 선택 상태로 저장했어요." : "임시저장했어요.");
    router.push(redirectTo);
  };

  const handleFinalSubmit = () => {
    if (submitting) return;
    if (!validateStep1()) return;

    setSubmitting(true);
    const res = createOrUpdateRequest({
      id: existing?.id,
      title: title.trim(),
      dept,
      purpose,
      durationSec,
      scriptMode,
      scriptText,
      ttsVoice,
      subtitleStyle,
      showAiWatermark: policy.enforceAiWatermark ? true : showAiWatermark,
      desiredPublishDate,
      documents,
      photos,
      proposals,
      selectedProposalId: selectedPropId,
      status: "GENERATING",
    });
    if (!res.ok) {
      setSubmitting(false);
      showToast(res.error);
      return;
    }
    setDirty(false);
    showToast("영상 제작을 시작했어요.");
    router.push(`/requests/${res.item.id}/progress`);
  };

  const handleLeave = () => {
    if (dirty && !submitting) {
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
    <div className="min-h-screen bg-[#F3F3EF] pb-24 md:pb-16">
      {/* Responsive Focus Mode Header (Zero Wrapping on Mobile & Desktop) */}
      <header className="sticky top-0 z-30 border-b hairline bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-2 px-4 sm:px-6 lg:px-10">
          <div className="flex min-w-0 items-center gap-3 sm:gap-5">
            <button
              type="button"
              onClick={handleLeave}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-sm font-semibold text-[#525965] hover:bg-[#ECEBE5] hover:text-[#111418]"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span>나가기</span>
            </button>
            <span className="text-slate-300">|</span>

            {/* Mobile compact step pill */}
            <span className="tnum shrink-0 whitespace-nowrap rounded-md bg-[#0F3D75]/10 px-2.5 py-1 text-xs font-bold text-[#0F3D75] md:hidden">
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
                    className={`shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3 py-1.5 font-semibold ${
                      step === item.n
                        ? "bg-[#0F3D75] text-white"
                        : "text-[#525965] hover:bg-[#ECEBE5]"
                    }`}
                  >
                    {item.label}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 text-[13px]">
            <button
              type="button"
              onClick={() => handleSaveDraft()}
              className="h-9 shrink-0 cursor-pointer whitespace-nowrap rounded-lg border hairline-strong bg-white px-3.5 font-semibold hover:bg-[#ECEBE5] sm:px-4"
            >
              임시저장
            </button>
            {step === 3 && (
              <button
                type="button"
                disabled={submitting}
                onClick={handleFinalSubmit}
                className="hidden h-9 shrink-0 cursor-pointer whitespace-nowrap rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] disabled:opacity-50 md:inline-flex md:items-center"
              >
                {submitting ? "요청 중…" : `영상 만들기 (${formatUsd(estVideoCost)})`}
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
        {/* Rejection Feedback Banner */}
        {existing?.status === "REJECTED" && lastRejection && (
          <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-5 py-3.5 text-sm text-[#991B1B]">
            <span className="font-bold">수정 요청 사유:</span> {lastRejection.comment}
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
                <div className="text-xs font-semibold text-[#525965]">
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
                            : "hairline-strong bg-[#FAF9F7] text-[#111418] hover:border-[#0F3D75] hover:bg-white hover:text-[#0F3D75]"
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
                      className="mb-1 block text-xs font-semibold text-[#525965]"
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
                      className="w-full border-b hairline-strong pb-2 text-xl font-bold tracking-tight text-[#111418] outline-none placeholder:font-medium placeholder:text-[#9CA3AF] focus:border-[#0F3D75] sm:text-2xl"
                    />
                  </div>
                  <div className="sm:w-44">
                    <label
                      htmlFor="studio-dept"
                      className="mb-1 block text-xs font-semibold text-[#525965]"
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
                    className="mb-1.5 block text-xs font-semibold text-[#525965]"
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
                    className="w-full resize-none rounded-lg border hairline bg-[#FAF9F7] p-4 text-[15px] leading-relaxed outline-none focus:border-[#0F3D75] focus:bg-white"
                  />
                </div>
              </div>

              {/* Script Mode Toggle */}
              <div className="space-y-3 border-t hairline pt-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className="text-[15px] font-bold text-[#111418]">대본</span>
                    <div className="inline-flex rounded-lg bg-[#ECEBE5] p-1 text-[13px]">
                      <button
                        type="button"
                        onClick={() => {
                          setScriptMode("AI");
                          markDirty();
                        }}
                        className={`cursor-pointer rounded-md px-3 py-1 font-semibold ${
                          scriptMode === "AI" ? "bg-white text-[#111418] shadow-xs" : "text-[#525965]"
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
                        className={`cursor-pointer rounded-md px-3 py-1 font-semibold ${
                          scriptMode === "MANUAL"
                            ? "bg-white text-[#111418] shadow-xs"
                            : "text-[#525965]"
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
                      className="w-full resize-none rounded-lg border hairline bg-[#FAF9F7] p-4 text-[15px] leading-relaxed outline-none focus:border-[#0F3D75] focus:bg-white"
                    />
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#ECEBE5]">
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
                  </div>
                )}
              </div>

              {/* Reference Docs & Campus Photos */}
              <div className="grid grid-cols-1 gap-7 border-t hairline pt-6 sm:grid-cols-2">
                {/* Reference Documents */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <FileText className="h-4 w-4 text-[#525965]" />
                      <span className="text-[15px] font-bold text-[#111418]">참고 문서</span>
                      <span className="tnum text-[13px] text-[#525965]">{documents.length}/3</span>
                      <InfoTip text="모집요강·학과 안내서를 올리면 날짜·장학금·전형비율을 자동 추출해 대본에 반영합니다. (PDF·DOCX·HWP·HWPX·TXT, 15MB 이하)" />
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
                      <div
                        key={d.id}
                        className="flex items-center justify-between gap-2 rounded-lg border hairline bg-[#FAF9F7] px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-[#111418]">{d.name}</div>
                          <div className="text-xs text-[#157347]">
                            핵심 정보 {d.facts.length}건 추출
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setDocuments((prev) => prev.filter((item) => item.id !== d.id));
                            markDirty();
                          }}
                          aria-label={`${d.name} 삭제`}
                          className="cursor-pointer p-1 text-[#525965] hover:text-[#C81E1E]"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                    {documents.length === 0 && (
                      <button
                        type="button"
                        onClick={() => docInputRef.current?.click()}
                        className="w-full cursor-pointer rounded-lg border border-dashed hairline-strong py-5 text-[13px] font-medium text-[#525965] hover:bg-[#FAF9F7]"
                      >
                        + 모집요강·안내서 올리기
                      </button>
                    )}
                  </div>
                </div>

                {/* School Photos */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <ImageIcon className="h-4 w-4 text-[#525965]" />
                      <span className="text-[15px] font-bold text-[#111418]">사진</span>
                      <span className="tnum text-[13px] text-[#525965]">{photos.length}/6</span>
                      <InfoTip text="실제 캠퍼스·실습실·로고 사진을 최대 6장 올릴 수 있어요. 3단계 시안 선택에서 원하는 장면에 직접 배치할 수 있습니다. (JPG·PNG·WebP, 10MB 이하)" />
                    </div>
                    <div className="flex items-center gap-2 text-[13px]">
                      <button
                        type="button"
                        onClick={() => setPhotoLibraryOpen(true)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border hairline-strong bg-white px-2 py-1 text-xs font-semibold text-[#111418] hover:bg-[#ECEBE5]"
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
                    {photos.map((p, idx) => (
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
                          {p.dataUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={p.dataUrl}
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
                          <span className="absolute inset-x-0 bottom-0 truncate bg-black/65 px-2 py-0.5 text-[11px] font-medium text-white">
                            {idx + 1}. {p.name}
                          </span>
                        </button>
                        {/* 터치(모바일) 상시 표시 + 데스크톱 호버/키보드 포커스 노출 */}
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
                    ))}
                    {photos.length < 6 && (
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        aria-label="사진 파일 올리기"
                        className="flex aspect-video cursor-pointer items-center justify-center rounded-lg border border-dashed hairline-strong text-base text-[#525965] hover:bg-[#FAF9F7]"
                      >
                        +
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {fileError && (
                <div className="rounded-lg bg-red-50 px-4 py-2.5 text-[13px] font-medium text-[#C81E1E]">
                  {fileError}
                </div>
              )}

              {/* Bottom Flow Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t hairline pt-5 text-sm">
                <button
                  type="button"
                  onClick={() => goToStep(2)}
                  className="h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-5 font-semibold hover:bg-[#ECEBE5]"
                >
                  AI 질문으로 구체화 (선택)
                </button>
                <button
                  type="button"
                  onClick={goGenerateProposals}
                  className="h-11 cursor-pointer rounded-lg bg-[#0F3D75] px-6 font-semibold text-white shadow-xs hover:bg-[#0A2E5C]"
                >
                  3가지 시안 만들기 →
                </button>
              </div>
            </div>

            {/* Right Slim Preview & Options */}
            <div className="space-y-5 lg:col-span-4">
              {/* Live 16:9 Frame Preview */}
              <div
                className="relative flex aspect-video flex-col justify-between overflow-hidden rounded-xl p-4 text-white shadow-md"
                style={{
                  background: "linear-gradient(135deg, #163052 0%, #0B111A 100%)",
                }}
              >
                <div className="tnum relative z-10 flex items-center justify-between text-xs text-white/80">
                  <span className="rounded bg-black/40 px-2 py-0.5">{durationSec}초 · 16:9</span>
                  {(policy.enforceAiWatermark || showAiWatermark) && (
                    <span className="rounded bg-white/15 px-2 py-0.5 font-medium">AI 생성 영상</span>
                  )}
                </div>
                <div className="relative z-10 text-center text-[13px] font-medium text-white/60">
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
                            : "rgba(0,0,0,0.7)",
                      color: subtitleStyle === "highlight_yellow" ? "#111418" : "#FFFFFF",
                    }}
                  >
                    {scriptText || title || "영상 자막 미리보기"}
                  </span>
                </div>
              </div>

              {/* Clean Properties Panel with light hairline dividers */}
              <div className="surface-panel divide-y divide-hairline p-5 text-sm">
                <div className="flex items-center justify-between pb-3.5">
                  <span className="font-semibold text-[#525965]">길이</span>
                  <div className="inline-flex gap-1.5">
                    {([15, 20, 30] as VideoDurationSec[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => {
                          setDurationSec(d);
                          markDirty();
                        }}
                        className={`tnum cursor-pointer rounded-lg border px-3 py-1.5 text-[13px] font-semibold ${
                          durationSec === d
                            ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                            : "hairline-strong bg-white text-[#111418] hover:bg-[#FAF9F7]"
                        }`}
                      >
                        {d}초
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 py-3.5">
                  <label htmlFor="studio-voice" className="shrink-0 font-semibold text-[#525965]">
                    목소리
                  </label>
                  <div className="flex items-center gap-2">
                    <Select
                      id="studio-voice"
                      compact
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
                      title={playingVoice ? "정지" : "미리듣기"}
                      onClick={handleVoiceToggle}
                      className={`flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border transition ${
                        playingVoice
                          ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                          : "hairline-strong bg-white text-[#0F3D75] hover:bg-[#ECEBE5]"
                      }`}
                    >
                      {playingVoice ? <Square className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between py-3.5">
                  <span className="font-semibold text-[#525965]">자막</span>
                  <div className="inline-flex gap-1.5">
                    {SUBTITLE_STYLES.map((st) => (
                      <button
                        key={st.code}
                        type="button"
                        onClick={() => {
                          setSubtitleStyle(st.code);
                          markDirty();
                        }}
                        className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-[13px] font-semibold ${
                          subtitleStyle === st.code
                            ? "border-[#111418] bg-[#111418] text-white"
                            : "hairline-strong bg-white text-[#111418] hover:bg-[#FAF9F7]"
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between py-3.5">
                  <label htmlFor="studio-publish-date" className="font-semibold text-[#525965]">
                    희망 배포일
                  </label>
                  <input
                    id="studio-publish-date"
                    type="date"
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
                    <label htmlFor="studio-ai-watermark" className="font-semibold text-[#525965]">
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

                <div className="space-y-1.5 pt-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-[#525965]">총 예상 비용</span>
                      <InfoTip
                        align="right"
                        text="3가지 시안 비교는 키프레임 이미지로 $0.03만 들고, 최종 고른 1개만 영상으로 생성합니다."
                      />
                    </div>
                    <span className="tnum text-base font-bold text-[#0F3D75]">
                      {formatUsd(estTotalCost)}
                    </span>
                  </div>
                  <div className="tnum flex justify-between text-xs text-[#525965]">
                    <span>
                      시안 {formatUsd(estProposalCost)} + 영상 {formatUsd(estVideoCost)}
                    </span>
                    <span>{formatKrwApprox(estTotalCost)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: OPTIONAL 3-CHIP AI CLARIFICATION */}
        {step === 2 && (
          <div className="mx-auto max-w-3xl space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold tracking-tight">AI 보충 질문 (선택)</h2>
              <button
                type="button"
                onClick={goGenerateProposals}
                className="cursor-pointer text-sm font-semibold text-[#525965] hover:text-[#111418] hover:underline"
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
                  <span className="text-xs text-[#525965]">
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
                        onClick={() => {
                          setSelectedFacts((prev) =>
                            checked ? prev.filter((x) => x !== fact) : [...prev, fact],
                          );
                          markDirty();
                        }}
                        className={`cursor-pointer rounded-lg border px-3 py-1.5 text-[13px] font-semibold ${
                          checked
                            ? "border-[#0F3D75] bg-[#0F3D75]/10 text-[#0F3D75]"
                            : "hairline-strong bg-[#FAF9F7] text-[#525965]"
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
              {CLARIFY_QUESTIONS.map((q) => {
                const picked = qaSelected[q.id] ?? [];
                return (
                  <div key={q.id} className="surface-panel space-y-3 p-5">
                    <div className="text-[15px] font-bold text-[#111418]">{q.question}</div>
                    <div className="flex flex-wrap gap-2 text-[13px]">
                      {q.chips.map((chip) => {
                        const on = picked.includes(chip);
                        return (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => {
                              setQaSelected((prev) => ({
                                ...prev,
                                [q.id]: on ? picked.filter((x) => x !== chip) : [...picked, chip],
                              }));
                              markDirty();
                            }}
                            className={`cursor-pointer rounded-lg border px-3.5 py-2 font-semibold transition ${
                              on
                                ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                                : "hairline-strong bg-white text-[#111418] hover:bg-[#ECEBE5]"
                            }`}
                          >
                            {chip}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-between pt-2 text-sm">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-5 font-semibold hover:bg-[#ECEBE5]"
              >
                ← 이전
              </button>
              <button
                type="button"
                onClick={goGenerateProposals}
                className="h-11 cursor-pointer rounded-lg bg-[#0F3D75] px-6 font-semibold text-white shadow-xs hover:bg-[#0A2E5C]"
              >
                3가지 시안 만들기 →
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: 3-PROPOSAL STORYBOARD SELECTION + PHOTO SWAP */}
        {step === 3 && activeProposal && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold tracking-tight">시안 선택</h2>
                <InfoTip text="3개 시안을 이미지로 먼저 확인($0.03)한 뒤 고른 1개만 최종 영상으로 생성합니다. 아래에서 장면별 대본 수정 및 학교 사진 교체도 가능합니다." />
              </div>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="cursor-pointer text-sm font-semibold text-[#525965] hover:text-[#111418] hover:underline"
              >
                ← 입력 수정
              </button>
            </div>

            {proposalsStale && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900">
                <span>1·2단계 입력 내용이 변경되었습니다. 새 입력으로 시안을 다시 생성할 수 있습니다.</span>
                <button
                  type="button"
                  onClick={goGenerateProposals}
                  className="h-9 cursor-pointer rounded-lg bg-[#0F3D75] px-4 text-xs font-semibold text-white"
                >
                  시안 새로 만들기
                </button>
              </div>
            )}

            {/* 3 Variant Cards */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              {proposals.map((pr, pIdx) => {
                const selected = pr.id === selectedPropId;
                return (
                  <div
                    key={pr.id}
                    onClick={() => setSelectedPropId(pr.id)}
                    className={`surface-panel cursor-pointer space-y-3.5 p-5 transition ${
                      selected
                        ? "border-[#0F3D75] ring-2 ring-[#0F3D75]/20"
                        : "hover:border-[#0F3D75]/40"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-[13px] font-bold text-[#0F3D75]">{pr.code}안</span>
                        <span className="ml-2 text-base font-bold text-[#111418]">{pr.name}</span>
                      </div>
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                          selected ? "border-[#0F3D75]" : "border-slate-300"
                        }`}
                      >
                        {selected && <span className="h-2.5 w-2.5 rounded-full bg-[#0F3D75]" />}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {pr.scenes.map((sc) => {
                        const mapped = photos.find((p) => p.id === sc.photoId);
                        return (
                          <div
                            key={sc.sceneNo}
                            className="relative aspect-video overflow-hidden rounded-md"
                          >
                            {mapped?.dataUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={mapped.dataUrl}
                                alt={mapped.name}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <VideoThumbnail
                                seed={pIdx * 3 + sc.sceneNo}
                                baseColor={mapped ? mapped.color : sc.bg}
                                durationSec={durationSec}
                                compact
                              />
                            )}
                            <span className="absolute bottom-1 left-1 z-10 max-w-[90%] truncate rounded bg-black/55 px-1.5 py-0.5 text-[11px] font-medium text-white">
                              {mapped ? mapped.name : `컷 ${sc.sceneNo}`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <p className="line-clamp-2 text-[13px] leading-relaxed text-[#525965]">
                      {pr.scenes[0].narrationKo}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Selected Variant Scene Customization */}
            <div className="surface-panel space-y-5 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-base font-bold text-[#111418]">
                  {activeProposal.code}안 장면 편집 · 사진 연결
                </span>
                <span className="tnum text-[13px] font-semibold text-[#525965]">
                  최종 영상 렌더링{" "}
                  <strong className="text-[#0F3D75]">{formatUsd(estVideoCost)}</strong> (
                  {formatKrwApprox(estVideoCost)})
                </span>
              </div>

              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                {activeProposal.scenes.map((sc, sIdx) => {
                  const mapped = photos.find((p) => p.id === sc.photoId);
                  return (
                    <div
                      key={sc.sceneNo}
                      className="space-y-3 rounded-xl border hairline bg-[#FAF9F7] p-4 text-sm"
                    >
                      <div className="relative aspect-video overflow-hidden rounded-lg">
                        {mapped?.dataUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={mapped.dataUrl}
                            alt={mapped.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <VideoThumbnail
                            seed={sc.sceneNo + 10}
                            baseColor={mapped ? mapped.color : sc.bg}
                            durationSec={Math.round(durationSec / 3)}
                            compact
                          />
                        )}
                        <span className="absolute top-2.5 left-2.5 z-10 rounded bg-black/50 px-2 py-0.5 text-xs font-semibold text-white">
                          장면 {sc.sceneNo}
                        </span>
                        <span className="absolute bottom-2.5 left-2.5 z-10 rounded bg-black/60 px-2 py-0.5 text-xs font-semibold text-white">
                          {mapped ? `사진: ${mapped.name}` : sc.label}
                        </span>
                      </div>

                      <div>
                        <label
                          htmlFor={`scene-narration-${sc.sceneNo}`}
                          className="mb-1 block text-xs font-semibold text-[#525965]"
                        >
                          장면 {sc.sceneNo} 대본
                        </label>
                        <textarea
                          id={`scene-narration-${sc.sceneNo}`}
                          rows={2}
                          value={sc.narrationKo}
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
                          }}
                          className="w-full resize-none rounded-lg border hairline bg-white p-2.5 text-[13px] leading-relaxed outline-none focus:border-[#0F3D75]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`scene-photo-${sc.sceneNo}`}
                          className="mb-1 block text-xs font-semibold text-[#525965]"
                        >
                          장면 {sc.sceneNo} 화면 소스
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
                          <option value="">AI 키프레임 사용</option>
                          {photos.map((ph) => (
                            <option key={ph.id} value={ph.id}>
                              학교 사진: {ph.name}
                            </option>
                          ))}
                        </Select>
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
                  className="h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-5 font-semibold hover:bg-[#ECEBE5]"
                >
                  ← 이전 (AI 질문)
                </button>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="tnum text-[13px] text-[#525965]">
                    {activeProposal.code}안 · 최종 {formatUsd(estVideoCost)} ({formatKrwApprox(estVideoCost)})
                  </span>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleFinalSubmit}
                    className="h-11 cursor-pointer rounded-lg bg-[#0F3D75] px-6 font-semibold text-white shadow-xs hover:bg-[#0A2E5C] disabled:opacity-50"
                  >
                    {submitting ? "요청 중…" : `영상 만들기 (${formatUsd(estVideoCost)})`}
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
            onClick={goGenerateProposals}
            className="h-11 w-full cursor-pointer rounded-lg bg-[#0F3D75] text-sm font-semibold text-white"
          >
            3가지 시안 만들기 →
          </button>
        )}
        {step === 2 && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="h-11 cursor-pointer rounded-lg border hairline-strong bg-white text-sm font-semibold"
            >
              ← 이전
            </button>
            <button
              type="button"
              onClick={goGenerateProposals}
              className="h-11 cursor-pointer rounded-lg bg-[#0F3D75] text-sm font-semibold text-white"
            >
              3가지 시안 만들기
            </button>
          </div>
        )}
        {step === 3 && (
          <button
            type="button"
            disabled={submitting}
            onClick={handleFinalSubmit}
            className="h-11 w-full cursor-pointer rounded-lg bg-[#0F3D75] text-sm font-semibold text-white disabled:opacity-50"
          >
            {submitting ? "요청 중…" : `영상 만들기 (${formatUsd(estVideoCost)})`}
          </button>
        )}
      </div>

      {/* Campus Public Photo Library Modal */}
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
                className="group overflow-hidden rounded-lg border hairline text-left transition hover:border-[#0F3D75] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <VideoThumbnail
                  seed={idx + 20}
                  baseColor={item.color}
                  durationSec={20}
                  compact
                />
                <div className="p-2.5">
                  <div className="truncate text-[13px] font-semibold text-[#111418]">
                    {item.name}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-xs text-[#525965]">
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
            {lightboxPhoto.dataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={lightboxPhoto.dataUrl}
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
          handleSaveDraft("/requests");
        }}
        onSecondary={() => {
          setLeaveConfirmOpen(false);
          setDirty(false);
          router.push("/requests");
        }}
      />

      {/* Preset Overwrite Confirm Dialog */}
      <ConfirmDialog
        open={pendingPresetIdx !== null}
        onClose={() => setPendingPresetIdx(null)}
        title="템플릿으로 덮어쓸까요?"
        message="현재 입력 중인 제목·내용·대본이 선택한 템플릿 내용으로 바뀝니다."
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
