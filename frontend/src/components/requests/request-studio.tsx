"use client";

import { ArrowLeft, ChevronLeft, ChevronRight, FileText, Image as ImageIcon, Play, Upload, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { InfoTip } from "@/components/ui/info-tip";
import { buildDefaultProposals, useAppStore } from "@/lib/mock-store";
import { playVoicePreview } from "@/lib/utils/audio-preview";
import {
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

export function RequestStudio({
  existing,
  initialStep = 1,
}: {
  existing?: ContentRequestItem;
  initialStep?: 1 | 2 | 3;
}) {
  const router = useRouter();
  const { createOrUpdateRequest, currentUser, policy, showToast } = useAppStore();

  const [step, setStep] = useState<1 | 2 | 3>(initialStep);
  const [dirty, setDirty] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Step 1 form state
  const [title, setTitle] = useState(existing?.title ?? "2027 수시 1차 전액장학금 안내");
  const [dept, setDept] = useState(existing?.dept ?? currentUser?.dept ?? "입학홍보처");
  const [purpose, setPurpose] = useState(
    existing?.purpose ?? "수시 1차 원서접수 일정과 전액장학금·기숙사 혜택 안내",
  );
  const [durationSec, setDurationSec] = useState<VideoDurationSec>(existing?.durationSec ?? 20);
  const [scriptMode, setScriptMode] = useState<ScriptMode>(existing?.scriptMode ?? "AI");
  const [scriptText, setScriptText] = useState(
    existing?.scriptText ??
      "전국 최초 전액장학금으로 꿈을 키우는 충남도립대학교! 2027 수시 1차 원서접수가 9월 8일부터 시작됩니다.",
  );
  const [ttsVoice, setTtsVoice] = useState(existing?.ttsVoice ?? "ko_female_bright");
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyleCode>(
    existing?.subtitleStyle ?? "clean_white",
  );
  const [showAiWatermark, setShowAiWatermark] = useState(
    existing?.showAiWatermark ?? policy.aiWatermarkEnabled,
  );
  const [desiredPublishDate, setDesiredPublishDate] = useState(
    existing?.desiredPublishDate ?? "2026-12-18",
  );

  const [documents, setDocuments] = useState<RequestDocument[]>(
    existing?.documents ?? [
      {
        id: "doc-init",
        name: "2027_수시모집요강.pdf",
        sizeLabel: "2.4MB",
        facts: ["수시 1차 9월 8일 시작", "전국 최초 전액장학금", "신축 기숙사 완비"],
      },
    ],
  );
  const [photos, setPhotos] = useState<RequestPhoto[]>(
    existing?.photos ?? [
      { id: "ph-1", name: "캠퍼스_가을.jpg", color: "#1B365D", role: "I2V_REF" },
      { id: "ph-2", name: "AI_실습실.jpg", color: "#1E4337", role: "I2V_REF" },
    ],
  );
  const [fileError, setFileError] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<RequestPhoto | null>(null);

  // Step 2 clarify state
  const [selectedFacts, setSelectedFacts] = useState<string[]>([
    "수시 1차 9월 8일 시작",
    "전국 최초 전액장학금",
  ]);
  const [qaSelected, setQaSelected] = useState<Record<string, string[]>>({
    q1: ["등록금 0원 (전액장학금)"],
    q2: ["신뢰감 있는 공식 안내"],
  });

  // Step 3 proposals state
  const [proposals, setProposals] = useState<ProposalVariant[]>(
    existing?.proposals?.length
      ? existing.proposals
      : buildDefaultProposals(title, purpose),
  );
  const [selectedPropId, setSelectedPropId] = useState<string>(
    existing?.selectedProposalId ?? "prop-a",
  );

  const docInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  // Unsaved changes browser leave guard
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirty || submitting) return;
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty, submitting]);

  const markDirty = () => {
    if (!dirty) setDirty(true);
  };

  const applyPreset = (idx: number) => {
    const p = CNSU_PRESETS[idx];
    setTitle(p.title);
    setDept(p.dept);
    setPurpose(p.purpose);
    setDurationSec(p.dur);
    setScriptText(p.script);
    markDirty();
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
      next.push({
        id: `doc-${Date.now()}-${Math.random()}`,
        name: f.name,
        sizeLabel: `${Math.max(0.1, f.size / (1024 * 1024)).toFixed(1)}MB`,
        facts: ["문서 일정·혜택 자동 추출 완료"],
      });
    }
    if (next.length) {
      setDocuments((prev) => [...prev, ...next]);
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

  const addSamplePhoto = () => {
    if (photos.length >= 6) return;
    const names = ["신축_기숙사.jpg", "도서관_전경.jpg", "학과_로고.png", "실습_장비.jpg"];
    const name = names[photos.length % names.length];
    setPhotos((prev) => [
      ...prev,
      {
        id: `ph-${Date.now()}`,
        name,
        color: PHOTO_COLORS[prev.length % PHOTO_COLORS.length],
        role: "I2V_REF",
      },
    ]);
    markDirty();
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

  const goGenerateProposals = () => {
    if (!title.trim()) {
      showToast("제목을 입력해 주세요.");
      return;
    }
    const generated = buildDefaultProposals(title.trim(), purpose.trim());
    setProposals(generated);
    setSelectedPropId(generated[0].id);
    setStep(3);
    showToast("3가지 시안을 만들었어요. (~$0.03)");
  };

  const handleSaveDraft = () => {
    if (!title.trim()) {
      showToast("임시저장하려면 제목을 입력해 주세요.");
      return;
    }
    createOrUpdateRequest({
      id: existing?.id,
      title: title.trim(),
      dept,
      purpose,
      durationSec,
      scriptMode,
      scriptText,
      ttsVoice,
      subtitleStyle,
      showAiWatermark,
      desiredPublishDate,
      documents,
      photos,
      proposals,
      selectedProposalId: step === 3 ? selectedPropId : null,
      status: step === 3 ? "PROPOSAL_READY" : "DRAFT",
    });
    setDirty(false);
    showToast(step === 3 ? "시안 상태로 저장했어요." : "임시저장했어요.");
    router.push("/requests");
  };

  const handleFinalSubmit = () => {
    if (submitting) return;
    if (!title.trim()) {
      showToast("제목을 입력해 주세요.");
      return;
    }
    const limits = SCRIPT_CHAR_LIMITS[durationSec];
    if (scriptMode === "MANUAL" && scriptText.trim().length > limits.hardMax) {
      showToast(`${durationSec}초 영상 최대 ${limits.hardMax}자를 초과했어요.`);
      setStep(1);
      return;
    }

    setSubmitting(true);
    setDirty(false);
    const created = createOrUpdateRequest({
      id: existing?.id,
      title: title.trim(),
      dept,
      purpose,
      durationSec,
      scriptMode,
      scriptText,
      ttsVoice,
      subtitleStyle,
      showAiWatermark,
      desiredPublishDate,
      documents,
      photos,
      proposals,
      selectedProposalId: selectedPropId,
      status: "GENERATING",
    });
    showToast("영상 제작을 시작했어요.");
    router.push(`/requests/${created.id}/progress`);
  };

  const limits = SCRIPT_CHAR_LIMITS[durationSec];
  const charLen = scriptText.trim().length;
  const estSec = +(charLen / 5.2).toFixed(1);
  const estVideoCost = +(durationSec * 0.084).toFixed(2);
  const activeProposal = proposals.find((p) => p.id === selectedPropId) ?? proposals[0];
  const allDocFacts = Array.from(new Set(documents.flatMap((d) => d.facts)));
  const lastRejection = existing?.reviews.find((r) => r.decision === "REJECTED");

  return (
    <div className="min-h-screen bg-[#F7F7F5]">
      {/* Focus Mode Header */}
      <header className="sticky top-0 z-30 border-b hairline bg-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-4">
            <Link
              href="/requests"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#525866] hover:text-[#111315]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>나가기</span>
            </Link>
            <span className="text-slate-300">|</span>
            <div className="flex items-center gap-1 text-xs">
              {(
                [
                  { n: 1, label: "1. 입력" },
                  { n: 2, label: "2. AI 질문" },
                  { n: 3, label: "3. 시안 선택" },
                ] as const
              ).map((item, i) => (
                <div key={item.n} className="flex items-center gap-1">
                  {i > 0 && <span className="text-slate-300">›</span>}
                  <button
                    type="button"
                    onClick={() => setStep(item.n)}
                    className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold transition ${
                      step === item.n
                        ? "bg-[#0F3D75] text-white"
                        : "text-[#525866] hover:bg-[#F0EFEA]"
                    }`}
                  >
                    {item.label}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={handleSaveDraft}
              className="cursor-pointer rounded-md border hairline-strong bg-white px-3 py-1.5 font-semibold hover:bg-[#F0EFEA]"
            >
              임시저장
            </button>
            {step === 3 && (
              <button
                type="button"
                disabled={submitting}
                onClick={handleFinalSubmit}
                className="cursor-pointer rounded-md bg-[#0F3D75] px-4 py-1.5 font-semibold text-white hover:bg-[#0A2E5C] disabled:opacity-50"
              >
                {submitting ? "요청 중…" : `영상 만들기 ($${estVideoCost.toFixed(2)})`}
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {/* Rejection Feedback Banner (only on REJECTED edit) */}
        {existing?.status === "REJECTED" && lastRejection && (
          <div className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-[#991B1B]">
            <span className="font-bold">수정 요청 사유:</span> {lastRejection.comment}
          </div>
        )}

        {/* STEP 1: ULTRA-CLEAN INPUT */}
        {step === 1 && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Main Document Canvas */}
            <div className="surface-panel space-y-6 p-6 lg:col-span-8">
              {/* Quick CNSU Department Presets */}
              <div className="flex flex-wrap items-center gap-1.5">
                {CNSU_PRESETS.map((p, i) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => applyPreset(i)}
                    className="cursor-pointer rounded-md border hairline-strong bg-[#F7F7F5] px-2.5 py-1 text-xs font-semibold text-[#111315] transition hover:border-[#0F3D75] hover:text-[#0F3D75]"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {/* Title + Dept + Purpose */}
              <div className="space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      markDirty();
                    }}
                    placeholder="영상 제목"
                    className="flex-1 border-b hairline-strong pb-1.5 text-xl font-bold tracking-tight text-[#111315] outline-none focus:border-[#0F3D75]"
                  />
                  <select
                    value={dept}
                    onChange={(e) => {
                      setDept(e.target.value);
                      markDirty();
                    }}
                    aria-label="학과·부서"
                    className="rounded-md border hairline-strong bg-[#F7F7F5] px-2.5 py-1.5 text-xs font-semibold outline-none"
                  >
                    {CNSU_DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <textarea
                  rows={2}
                  value={purpose}
                  onChange={(e) => {
                    setPurpose(e.target.value);
                    markDirty();
                  }}
                  placeholder="어떤 내용을 담고 싶은지 한두 줄로 적어주세요"
                  className="w-full resize-none rounded-lg border hairline bg-[#F7F7F5] p-3.5 text-sm outline-none focus:border-[#0F3D75] focus:bg-white"
                />
              </div>

              {/* Script Mode Toggle (Compact!) */}
              <div className="space-y-2.5 border-t hairline pt-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold">대본</span>
                    <div className="inline-flex rounded-md bg-[#F0EFEA] p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setScriptMode("AI")}
                        className={`cursor-pointer rounded px-2.5 py-0.5 font-semibold ${
                          scriptMode === "AI" ? "bg-white text-[#111315]" : "text-[#525866]"
                        }`}
                      >
                        AI 작성
                      </button>
                      <button
                        type="button"
                        onClick={() => setScriptMode("MANUAL")}
                        className={`cursor-pointer rounded px-2.5 py-0.5 font-semibold ${
                          scriptMode === "MANUAL" ? "bg-white text-[#111315]" : "text-[#525866]"
                        }`}
                      >
                        직접 입력
                      </button>
                    </div>
                  </div>
                  {scriptMode === "MANUAL" && (
                    <span
                      className={`tnum text-xs font-semibold ${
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
                  <div className="space-y-1.5">
                    <textarea
                      rows={3}
                      value={scriptText}
                      onChange={(e) => {
                        setScriptText(e.target.value);
                        markDirty();
                      }}
                      placeholder={`${durationSec}초 기준 권장 ${limits.recommendedMin}~${limits.recommendedMax}자`}
                      className="w-full resize-none rounded-lg border hairline bg-[#F7F7F5] p-3.5 text-sm outline-none focus:border-[#0F3D75] focus:bg-white"
                    />
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECEBE6]">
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

              {/* Decluttered Attachments: 참고 문서 (i) & 사진 (i) */}
              <div className="grid grid-cols-1 gap-6 border-t hairline pt-5 sm:grid-cols-2">
                {/* Reference Documents */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-[#525866]" />
                      <span className="text-sm font-bold">참고 문서</span>
                      <span className="tnum text-xs text-[#525866]">{documents.length}/3</span>
                      <InfoTip text="모집요강·학과 안내서를 올리면 날짜·장학금·전형비율을 자동 추출해 대본에 반영합니다. (PDF·DOCX·HWP·HWPX·TXT, 15MB 이하)" />
                    </div>
                    <button
                      type="button"
                      onClick={() => docInputRef.current?.click()}
                      className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#0F3D75] hover:underline"
                    >
                      <Upload className="h-3 w-3" />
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

                  <div className="space-y-1.5 text-xs">
                    {documents.map((d) => (
                      <div
                        key={d.id}
                        className="flex items-center justify-between gap-2 rounded-md border hairline bg-[#F7F7F5] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{d.name}</div>
                          <div className="text-[11px] text-[#157347]">
                            핵심 정보 {d.facts.length}건 추출
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setDocuments((prev) => prev.filter((item) => item.id !== d.id))
                          }
                          aria-label="문서 삭제"
                          className="cursor-pointer text-[#525866] hover:text-[#C81E1E]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                    {documents.length === 0 && (
                      <button
                        type="button"
                        onClick={() => docInputRef.current?.click()}
                        className="w-full cursor-pointer rounded-md border border-dashed hairline-strong py-4 text-xs text-[#525866] hover:bg-[#F7F7F5]"
                      >
                        + 문서 올리기
                      </button>
                    )}
                  </div>
                </div>

                {/* School Photos (up to 6 + reorder + lightbox) */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <ImageIcon className="h-3.5 w-3.5 text-[#525866]" />
                      <span className="text-sm font-bold">사진</span>
                      <span className="tnum text-xs text-[#525866]">{photos.length}/6</span>
                      <InfoTip text="실제 캠퍼스·실습실·로고 사진을 최대 6장 올릴 수 있어요. 3단계 시안 선택에서 원하는 장면에 직접 배치할 수 있습니다. (JPG·PNG·WebP, 10MB 이하)" />
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={addSamplePhoto}
                        className="cursor-pointer font-medium text-[#525866] hover:text-[#111315]"
                      >
                        샘플
                      </button>
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#0F3D75] hover:underline"
                      >
                        <Upload className="h-3 w-3" />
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

                  <div className="grid grid-cols-3 gap-2">
                    {photos.map((p, idx) => (
                      <div
                        key={p.id}
                        onClick={() => setLightboxPhoto(p)}
                        className="group relative aspect-video cursor-pointer overflow-hidden rounded-md border hairline"
                        style={{ backgroundColor: p.color }}
                      >
                        {p.dataUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={p.dataUrl}
                            alt={p.name}
                            className="h-full w-full object-cover"
                          />
                        )}
                        <div className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
                          {idx + 1}. {p.name}
                        </div>
                        <div
                          className="absolute top-1 right-1 flex gap-0.5 opacity-0 transition group-hover:opacity-100"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => movePhoto(idx, -1)}
                              aria-label="앞으로"
                              className="flex h-4 w-4 cursor-pointer items-center justify-center rounded bg-black/65 text-white"
                            >
                              <ChevronLeft className="h-3 w-3" />
                            </button>
                          )}
                          {idx < photos.length - 1 && (
                            <button
                              type="button"
                              onClick={() => movePhoto(idx, 1)}
                              aria-label="뒤로"
                              className="flex h-4 w-4 cursor-pointer items-center justify-center rounded bg-black/65 text-white"
                            >
                              <ChevronRight className="h-3 w-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setPhotos((prev) => prev.filter((item) => item.id !== p.id))
                            }
                            aria-label="삭제"
                            className="flex h-4 w-4 cursor-pointer items-center justify-center rounded bg-black/65 text-white"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                    {photos.length < 6 && (
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="flex aspect-video cursor-pointer items-center justify-center rounded-md border border-dashed hairline-strong text-xs text-[#525866] hover:bg-[#F7F7F5]"
                      >
                        +
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {fileError && (
                <div className="rounded-md bg-red-50 px-3 py-2 text-xs font-medium text-[#C81E1E]">
                  {fileError}
                </div>
              )}

              {/* Bottom Flow Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t hairline pt-4 text-xs">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="cursor-pointer rounded-md border hairline-strong px-4 py-2 font-semibold hover:bg-[#F0EFEA]"
                >
                  AI 질문으로 구체화 (선택)
                </button>
                <button
                  type="button"
                  onClick={goGenerateProposals}
                  className="cursor-pointer rounded-md bg-[#0F3D75] px-5 py-2.5 font-semibold text-white hover:bg-[#0A2E5C]"
                >
                  3가지 시안 만들기 →
                </button>
              </div>
            </div>

            {/* Right Slim Preview & Options */}
            <div className="space-y-4 lg:col-span-4">
              {/* Live 16:9 Frame Preview */}
              <div className="flex aspect-video flex-col justify-between rounded-lg bg-[#0D1117] p-3.5 text-white">
                <div className="tnum flex items-center justify-between text-[11px] text-white/75">
                  <span>{durationSec}초 · 16:9</span>
                  {showAiWatermark && (
                    <span className="rounded bg-white/15 px-1.5 py-0.5">AI 생성 영상</span>
                  )}
                </div>
                <div className="text-center text-xs text-white/40">{dept}</div>
                <div className="flex justify-center">
                  <span
                    className="max-w-[92%] truncate rounded px-2.5 py-1 text-xs font-bold"
                    style={{
                      backgroundColor:
                        subtitleStyle === "highlight_yellow"
                          ? "#FACC15"
                          : subtitleStyle === "navy_bar"
                            ? "#0F3D75"
                            : "rgba(0,0,0,0.6)",
                      color: subtitleStyle === "highlight_yellow" ? "#111315" : "#FFFFFF",
                    }}
                  >
                    {scriptText || title}
                  </span>
                </div>
              </div>

              {/* Ultra-Compact Properties */}
              <div className="surface-panel divide-y hairline p-4 text-xs">
                <div className="flex items-center justify-between pb-3">
                  <span className="font-semibold text-[#525866]">길이</span>
                  <div className="inline-flex gap-1">
                    {([15, 20, 30] as VideoDurationSec[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => {
                          setDurationSec(d);
                          markDirty();
                        }}
                        className={`tnum cursor-pointer rounded border px-2.5 py-1 font-semibold ${
                          durationSec === d
                            ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                            : "hairline-strong bg-white text-[#111315]"
                        }`}
                      >
                        {d}초
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between py-3">
                  <span className="font-semibold text-[#525866]">목소리</span>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={ttsVoice}
                      onChange={(e) => {
                        setTtsVoice(e.target.value);
                        markDirty();
                      }}
                      className="rounded border hairline-strong bg-white px-2 py-1 text-xs font-semibold outline-none"
                    >
                      {TTS_VOICES.map((v) => (
                        <option key={v.code} value={v.code}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      title="미리듣기"
                      onClick={() => {
                        const v = TTS_VOICES.find((x) => x.code === ttsVoice) ?? TTS_VOICES[0];
                        playVoicePreview(v.freq, v.name);
                      }}
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded border hairline-strong hover:bg-[#F0EFEA]"
                    >
                      <Play className="h-3 w-3 text-[#0F3D75]" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between py-3">
                  <span className="font-semibold text-[#525866]">자막</span>
                  <div className="inline-flex gap-1">
                    {SUBTITLE_STYLES.map((st) => (
                      <button
                        key={st.code}
                        type="button"
                        onClick={() => {
                          setSubtitleStyle(st.code);
                          markDirty();
                        }}
                        className={`cursor-pointer rounded border px-2 py-1 font-semibold ${
                          subtitleStyle === st.code
                            ? "border-[#111315] bg-[#111315] text-white"
                            : "hairline-strong bg-white text-[#111315]"
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between py-3">
                  <span className="font-semibold text-[#525866]">희망 배포일</span>
                  <input
                    type="date"
                    value={desiredPublishDate}
                    onChange={(e) => {
                      setDesiredPublishDate(e.target.value);
                      markDirty();
                    }}
                    className="tnum rounded border hairline-strong px-2 py-1 text-xs outline-none"
                  />
                </div>

                <div className="flex items-center justify-between py-3">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-[#525866]">AI 표기</span>
                    <InfoTip
                      align="right"
                      text="AI 기본법 제31조에 따라 영상 우측 상단에 AI 생성 안내 문구를 표시합니다."
                    />
                  </div>
                  <input
                    type="checkbox"
                    checked={showAiWatermark}
                    onChange={(e) => {
                      setShowAiWatermark(e.target.checked);
                      markDirty();
                    }}
                  />
                </div>

                <div className="flex items-center justify-between pt-3">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-[#525866]">예상 비용</span>
                    <InfoTip
                      align="right"
                      text="3가지 시안 비교는 키프레임 이미지(FLUX)로 약 $0.03만 들고, 최종 고른 1개만 Kling 3.0 영상으로 생성합니다."
                    />
                  </div>
                  <span className="tnum text-sm font-bold text-[#0F3D75]">
                    ${(estVideoCost + 0.03).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: OPTIONAL 3-CHIP AI CLARIFICATION */}
        {step === 2 && (
          <div className="mx-auto max-w-2xl space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">AI 보충 질문 (선택)</h2>
              <button
                type="button"
                onClick={goGenerateProposals}
                className="cursor-pointer text-xs font-semibold text-[#525866] hover:underline"
              >
                건너뛰기 →
              </button>
            </div>

            {allDocFacts.length > 0 && (
              <div className="surface-panel space-y-2.5 p-4 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-[#0F3D75]">
                  <span>문서 추출 정보</span>
                  <InfoTip text="첨부한 문서에서 찾은 핵심 정보입니다. 영상에 넣을 항목만 체크하세요." />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {allDocFacts.map((fact) => {
                    const checked = selectedFacts.includes(fact);
                    return (
                      <button
                        key={fact}
                        type="button"
                        onClick={() =>
                          setSelectedFacts((prev) =>
                            checked ? prev.filter((x) => x !== fact) : [...prev, fact],
                          )
                        }
                        className={`cursor-pointer rounded-md border px-2.5 py-1 font-medium ${
                          checked
                            ? "border-[#0F3D75] bg-[#0F3D75]/10 text-[#0F3D75]"
                            : "hairline-strong bg-[#F7F7F5] text-[#525866]"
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

            <div className="space-y-3">
              {CLARIFY_QUESTIONS.map((q) => {
                const picked = qaSelected[q.id] ?? [];
                return (
                  <div key={q.id} className="surface-panel space-y-2.5 p-4">
                    <div className="text-sm font-bold">{q.question}</div>
                    <div className="flex flex-wrap gap-1.5 text-xs">
                      {q.chips.map((chip) => {
                        const on = picked.includes(chip);
                        return (
                          <button
                            key={chip}
                            type="button"
                            onClick={() =>
                              setQaSelected((prev) => ({
                                ...prev,
                                [q.id]: on ? picked.filter((x) => x !== chip) : [...picked, chip],
                              }))
                            }
                            className={`cursor-pointer rounded-md border px-3 py-1.5 font-semibold transition ${
                              on
                                ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                                : "hairline-strong bg-white text-[#111315] hover:bg-[#F0EFEA]"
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

            <div className="flex justify-between pt-2 text-xs">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="cursor-pointer rounded-md border hairline-strong bg-white px-4 py-2 font-semibold"
              >
                ← 이전
              </button>
              <button
                type="button"
                onClick={goGenerateProposals}
                className="cursor-pointer rounded-md bg-[#0F3D75] px-5 py-2.5 font-semibold text-white hover:bg-[#0A2E5C]"
              >
                3가지 시안 만들기 →
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: 3-PROPOSAL STORYBOARD SELECTION + PHOTO SWAP */}
        {step === 3 && activeProposal && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <h2 className="text-lg font-bold">시안 선택</h2>
                <InfoTip text="3개 시안을 이미지로 먼저 확인($0.03)한 뒤 고른 1개만 Kling 3.0 영상으로 생성합니다. 아래에서 장면별 대본 수정 및 학교 사진 교체도 가능합니다." />
              </div>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="cursor-pointer text-xs font-semibold text-[#525866] hover:underline"
              >
                ← 입력 수정
              </button>
            </div>

            {/* 3 Variant Cards */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {proposals.map((pr) => {
                const selected = pr.id === selectedPropId;
                return (
                  <div
                    key={pr.id}
                    onClick={() => setSelectedPropId(pr.id)}
                    className={`surface-panel cursor-pointer space-y-3 p-4 transition ${
                      selected ? "border-[#0F3D75] ring-1 ring-[#0F3D75]" : "hover:border-[#0F3D75]/40"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-bold text-[#0F3D75]">{pr.code}안</span>
                        <span className="ml-1.5 text-sm font-bold">{pr.name}</span>
                      </div>
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded-full border-2 ${
                          selected ? "border-[#0F3D75]" : "border-slate-300"
                        }`}
                      >
                        {selected && <span className="h-2 w-2 rounded-full bg-[#0F3D75]" />}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {pr.scenes.map((sc) => {
                        const mapped = photos.find((p) => p.id === sc.photoId);
                        return (
                          <div
                            key={sc.sceneNo}
                            className="relative flex aspect-video items-end overflow-hidden rounded p-1.5 text-[10px] font-medium text-white"
                            style={{ backgroundColor: mapped ? mapped.color : sc.bg }}
                          >
                            {mapped?.dataUrl && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={mapped.dataUrl}
                                alt={mapped.name}
                                className="absolute inset-0 h-full w-full object-cover"
                              />
                            )}
                            <span className="relative z-10 truncate bg-black/45 px-1 rounded">
                              {mapped ? mapped.name : `컷 ${sc.sceneNo}`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <p className="line-clamp-2 text-xs text-[#525866]">{pr.scenes[0].narrationKo}</p>
                  </div>
                );
              })}
            </div>

            {/* Selected Variant Scene Customization */}
            <div className="surface-panel space-y-4 p-5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold">
                  {activeProposal.code}안 장면 편집 · 사진 연결
                </span>
                <span className="tnum text-xs text-[#525866]">
                  최종 렌더링 예상 ${estVideoCost.toFixed(2)}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {activeProposal.scenes.map((sc, sIdx) => {
                  const mapped = photos.find((p) => p.id === sc.photoId);
                  return (
                    <div
                      key={sc.sceneNo}
                      className="space-y-2.5 rounded-lg border hairline bg-[#F7F7F5] p-3 text-xs"
                    >
                      <div
                        className="relative flex aspect-video flex-col justify-between overflow-hidden rounded p-2.5 text-white"
                        style={{ backgroundColor: mapped ? mapped.color : sc.bg }}
                      >
                        {mapped?.dataUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={mapped.dataUrl}
                            alt={mapped.name}
                            className="absolute inset-0 h-full w-full object-cover"
                          />
                        )}
                        <span className="relative z-10 text-[11px] opacity-85">장면 {sc.sceneNo}</span>
                        <span className="relative z-10 w-fit rounded bg-black/50 px-1.5 py-0.5 text-[11px] font-semibold">
                          {mapped ? `사진: ${mapped.name}` : sc.label}
                        </span>
                      </div>

                      <textarea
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
                        }}
                        className="w-full resize-none rounded border hairline bg-white p-2 text-xs outline-none focus:border-[#0F3D75]"
                      />

                      <select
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
                        }}
                        className="w-full rounded border hairline-strong bg-white px-2 py-1.5 text-xs font-medium outline-none"
                      >
                        <option value="">AI 키프레임 사용</option>
                        {photos.map((ph) => (
                          <option key={ph.id} value={ph.id}>
                            학교 사진: {ph.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Photo Lightbox */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="surface-panel w-full max-w-md space-y-3 p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-xs font-bold">
              <span>{lightboxPhoto.name}</span>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="cursor-pointer rounded px-2 py-1 hover:bg-[#F0EFEA]"
              >
                닫기
              </button>
            </div>
            <div
              className="flex aspect-video items-center justify-center overflow-hidden rounded-md text-sm font-bold text-white"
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
                <span>{lightboxPhoto.name}</span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
