"use client";

import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize2,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { StatusBadge } from "@/components/requests/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Select } from "@/components/ui/select";
import { canEditRequest, useAppStore } from "@/lib/mock-store";
import { playVoicePreview, stopVoicePreview } from "@/lib/utils/audio-preview";
import { formatUsd } from "@/lib/utils/date";
import { downloadVideoAsset } from "@/lib/utils/download";
import {
  REJECT_REASONS,
  TTS_VOICES,
  type ContentRequestItem,
  type RejectReasonCode,
  type SubtitleCue,
} from "@/types/domain";

export default function RequestReviewPage() {
  const params = useParams<{ id: string }>();
  const { requests } = useAppStore();
  const req = requests.find((r) => String(r.id) === params.id);

  if (!req) {
    return (
      <div className="surface-panel p-12 text-center text-base">
        <div className="font-bold">영상을 찾을 수 없어요.</div>
        <Link
          href="/requests"
          className="mt-3 inline-block text-sm font-semibold text-[#0F3D75] underline"
        >
          목록으로
        </Link>
      </div>
    );
  }

  return <ReviewWorkspace key={req.id} req={req} />;
}

function ReviewWorkspace({ req }: { req: ContentRequestItem }) {
  const router = useRouter();
  const {
    currentUser,
    requests,
    policy,
    updateSubtitlesLightweight,
    submitReview,
    requestPartialRegen,
    showToast,
  } = useAppStore();

  const latestVersionObj = req.versions[req.versions.length - 1];
  const [selectedVersion, setSelectedVersion] = useState<number>(
    latestVersionObj?.version ?? req.currentVersion,
  );
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<0.75 | 1 | 1.25 | 1.5>(1);
  const [currentSec, setCurrentSec] = useState(0);
  const [editedCues, setEditedCues] = useState<SubtitleCue[]>(
    latestVersionObj?.cues ?? [],
  );
  const [cuesDirty, setCuesDirty] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const [comment, setComment] = useState("");
  const [reasonCode, setReasonCode] = useState<RejectReasonCode | "">("");
  const [activePanel, setActivePanel] = useState<"none" | "reject" | "regen">("none");

  // Unsaved subtitle guard dialog
  const [pendingAction, setPendingAction] = useState<
    null | { type: "approve" } | { type: "navigate"; href: string }
  >(null);

  const playerContainerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const totalSec = req.durationSec;

  // 검수 대기열 (연속 처리를 위한 큐)
  const reviewQueue = useMemo(
    () => requests.filter((r) => r.status === "REVIEW_PENDING"),
    [requests],
  );
  const queueIdx = reviewQueue.findIndex((r) => r.id === req.id);
  const prevQueueItem = queueIdx > 0 ? reviewQueue[queueIdx - 1] : null;
  const nextQueueItem =
    queueIdx >= 0 && queueIdx < reviewQueue.length - 1 ? reviewQueue[queueIdx + 1] : null;
  const fallbackNextQueueItem = reviewQueue.find((r) => r.id !== req.id) ?? null;

  const activeVersionObj =
    req.versions.find((v) => v.version === selectedVersion) ?? latestVersionObj;
  const prevVersionObj = useMemo(() => {
    const idx = req.versions.findIndex((v) => v.version === selectedVersion);
    return idx > 0 ? req.versions[idx - 1] : null;
  }, [req.versions, selectedVersion]);

  const isLatestVersion = selectedVersion === latestVersionObj?.version;

  // 재생 타이머 (실제 <video> 없을 때 배속 반영 시뮬레이션 + 오디오 연동)
  useEffect(() => {
    if (!playing) return;
    if (videoRef.current && activeVersionObj?.videoUrl) {
      videoRef.current.playbackRate = playbackRate;
      videoRef.current.muted = muted;
      videoRef.current.play().catch(() => {});
      return;
    }
    const tickMs = 200;
    const t = window.setInterval(() => {
      setCurrentSec((sec) => {
        const next = +(sec + (tickMs / 1000) * playbackRate).toFixed(2);
        if (next >= totalSec) {
          setPlaying(false);
          stopVoicePreview();
          return 0;
        }
        return next;
      });
    }, tickMs);
    return () => window.clearInterval(t);
  }, [playing, playbackRate, muted, totalSec, activeVersionObj?.videoUrl]);

  useEffect(() => {
    return () => stopVoicePreview();
  }, []);

  // 키보드 단축키: Space (재생/정지), ←/→ (2초 이동)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setCurrentSec((sec) => Math.max(0, Math.min(totalSec, +(sec - 2).toFixed(1))));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setCurrentSec((sec) => Math.max(0, Math.min(totalSec, +(sec + 2).toFixed(1))));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [totalSec]);

  const canReview =
    (currentUser?.role === "REVIEWER" || currentUser?.role === "ADMIN") &&
    req.status === "REVIEW_PENDING";
  const canEditThis = canEditRequest(req, currentUser);
  const canDownloadMp4 =
    req.status === "REVIEW_PENDING" ||
    req.status === "PUBLISH_PENDING" ||
    req.status === "PUBLISH_SCHEDULED" ||
    req.status === "PUBLISHED";

  const activeCues = isLatestVersion ? editedCues : (activeVersionObj?.cues ?? []);
  const activeCueIdx = Math.max(
    0,
    activeCues.findIndex((c) => currentSec >= c.startSec && currentSec < c.endSec),
  );
  const activeCue = activeCues[activeCueIdx] ?? activeCues[0];
  const remainingBudget = Math.max(0, +(policy.costLimitUsd - req.totalCostUsd).toFixed(2));

  const togglePlay = () => {
    const next = !playing;
    setPlaying(next);
    if (!activeVersionObj?.videoUrl) {
      if (next && !muted) {
        const v = TTS_VOICES.find((x) => x.code === req.ttsVoice) ?? TTS_VOICES[0];
        playVoicePreview(v.code, v.name);
      } else {
        stopVoicePreview();
      }
    } else if (videoRef.current) {
      if (next) videoRef.current.play().catch(() => {});
      else videoRef.current.pause();
    }
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (nextMuted) stopVoicePreview();
    if (videoRef.current) videoRef.current.muted = nextMuted;
  };

  const handleFullscreen = () => {
    const el = playerContainerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  };

  const executeApprove = () => {
    submitReview(req.id, "APPROVED", undefined, comment);
    if (currentUser?.role === "ADMIN") {
      router.push("/publications");
    } else if (fallbackNextQueueItem) {
      router.push(`/requests/${fallbackNextQueueItem.id}/review`);
    } else {
      router.push("/requests?status=REVIEW_PENDING");
    }
  };

  const handleApproveClick = () => {
    if (cuesDirty) {
      setPendingAction({ type: "approve" });
      return;
    }
    executeApprove();
  };

  const safeNavigate = (href: string) => {
    if (cuesDirty) {
      setPendingAction({ type: "navigate", href });
      return;
    }
    router.push(href);
  };

  const handleReject = () => {
    if (!reasonCode) {
      showToast("반려 사유를 선택해 주세요.");
      return;
    }
    if (comment.trim().length < 4) {
      showToast("요청자가 수정할 내용을 알 수 있도록 검수 의견을 4자 이상 입력해 주세요.");
      return;
    }
    submitReview(req.id, "REJECTED", reasonCode, comment.trim());
    setActivePanel("none");
    if (currentUser?.role === "REVIEWER" && fallbackNextQueueItem) {
      router.push(`/requests/${fallbackNextQueueItem.id}/review`);
    } else {
      router.push("/requests");
    }
  };

  const handleRegen = (target: "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE") => {
    const res = requestPartialRegen(req.id, target, comment);
    if (!res.ok) return;
    setActivePanel("none");
    router.push(`/requests/${req.id}/progress`);
  };

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      const res = await downloadVideoAsset({
        title: req.title,
        dept: req.dept,
        durationSec: req.durationSec,
        version: selectedVersion,
        videoUrl: activeVersionObj?.videoUrl,
        thumbColor: req.thumbColor,
        cues: activeCues,
      });
      showToast(`‘${res.filename}’ (${res.format}) 다운로드를 시작했어요.`);
    } finally {
      setDownloading(false);
    }
  };

  const videoRegenCost = +(req.durationSec * 0.084).toFixed(2);
  const regenOptions = [
    { key: "SUBTITLE" as const, label: "자막만 다시 합성", cost: 0 },
    { key: "TTS" as const, label: "음성 · 자막 재생성", cost: 0.01 },
    { key: "CLIPS" as const, label: "영상 클립만 재생성", cost: videoRegenCost },
    {
      key: "SCRIPT" as const,
      label: "대본부터 전체 재생성",
      cost: +(videoRegenCost + 0.01).toFixed(2),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Review Queue Continuous Navigation Bar */}
      {(currentUser?.role === "REVIEWER" || currentUser?.role === "ADMIN") &&
        reviewQueue.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border hairline bg-white px-4 py-2.5 text-[13px] shadow-2xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-bold text-[#0F3D75]">
                검수 대기열{" "}
                <span className="tnum">
                  ({queueIdx >= 0 ? `${queueIdx + 1} / ${reviewQueue.length}` : `총 ${reviewQueue.length}건`})
                </span>
              </span>
              <Select
                aria-label="검수 대기 영상 선택"
                compact
                wrapperClassName="w-64 max-w-[65vw]"
                value={reviewQueue.some((r) => r.id === req.id) ? String(req.id) : ""}
                onChange={(e) => {
                  if (e.target.value) safeNavigate(`/requests/${e.target.value}/review`);
                }}
              >
                {!reviewQueue.some((r) => r.id === req.id) && (
                  <option value="">검수 대기 건 바로 이동…</option>
                )}
                {reviewQueue.map((item) => (
                  <option key={item.id} value={item.id}>
                    [{item.dept}] {item.title}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!prevQueueItem}
                onClick={() => prevQueueItem && safeNavigate(`/requests/${prevQueueItem.id}/review`)}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border hairline-strong bg-white px-2.5 font-semibold hover:bg-[#FAF9F7] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                이전 건
              </button>
              <button
                type="button"
                disabled={!nextQueueItem && !fallbackNextQueueItem}
                onClick={() => {
                  const target = nextQueueItem ?? fallbackNextQueueItem;
                  if (target) safeNavigate(`/requests/${target.id}/review`);
                }}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border hairline-strong bg-white px-2.5 font-semibold hover:bg-[#FAF9F7] disabled:cursor-not-allowed disabled:opacity-40"
              >
                다음 건
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-[#111418]">{req.title}</h1>
          <StatusBadge status={req.status} />
          {req.versions.length >= 2 && (
            <div className="inline-flex rounded-lg bg-[#ECEBE5] p-1 text-[13px]">
              {req.versions.map((v) => {
                const isLatest = v.version === latestVersionObj?.version;
                return (
                  <button
                    key={v.version}
                    type="button"
                    onClick={() => {
                      setSelectedVersion(v.version);
                      setCurrentSec(0);
                      setPlaying(false);
                    }}
                    className={`tnum cursor-pointer whitespace-nowrap rounded-md px-2.5 py-0.5 font-semibold ${
                      selectedVersion === v.version
                        ? "bg-white text-[#111418] shadow-xs"
                        : "text-[#525965]"
                    }`}
                  >
                    v{v.version}
                    {isLatest ? " (현재)" : ""}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-sm">
          <span className="tnum text-[#525965]">
            비용 <strong className="text-[#111418]">{formatUsd(req.totalCostUsd)}</strong> /{" "}
            {formatUsd(policy.costLimitUsd)}
          </span>
          {canDownloadMp4 && (
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownload}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3.5 text-[13px] font-semibold hover:bg-[#ECEBE5] disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {downloading ? "생성 중…" : "영상 저장"}
            </button>
          )}
          {canReview && (
            <button
              type="button"
              onClick={handleApproveClick}
              className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white shadow-xs hover:bg-[#0A2E5C]"
            >
              {currentUser?.role === "ADMIN" ? "승인하고 배포로 넘기기" : "검수 승인 완료"}
            </button>
          )}
          {req.status === "REJECTED" && canEditThis && (
            <Link
              href={`/requests/${req.id}/edit`}
              className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 font-semibold text-white"
            >
              수정 · 재제출
            </Link>
          )}
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Cinema Player + Request Summary */}
        <div className="space-y-4 lg:col-span-7">
          <div
            ref={playerContainerRef}
            className="relative overflow-hidden rounded-xl text-white shadow-md"
            style={{
              background: `linear-gradient(135deg, ${req.thumbColor} 0%, #0A0F18 75%)`,
            }}
          >
            {activeVersionObj?.videoUrl && (
              <video
                ref={videoRef}
                src={activeVersionObj.videoUrl}
                onTimeUpdate={(e) => setCurrentSec(e.currentTarget.currentTime)}
                onEnded={() => setPlaying(false)}
                className="absolute inset-0 h-full w-full object-cover"
              />
            )}

            <div className="relative z-10 flex aspect-video flex-col justify-between bg-black/35 p-4 sm:p-6">
              <div className="tnum flex items-center justify-between text-[13px] text-white/85">
                <span className="rounded bg-black/45 px-2.5 py-1 font-medium">
                  00:{String(Math.floor(currentSec)).padStart(2, "0")}.
                  {Math.floor((currentSec % 1) * 10)} / 00:{String(totalSec).padStart(2, "0")}.0
                </span>
                {req.showAiWatermark && (
                  <span className="rounded bg-white/15 px-2.5 py-1 text-xs font-medium backdrop-blur-xs">
                    AI 생성 영상
                  </span>
                )}
              </div>

              <div className="space-y-2.5 text-center">
                {!isLatestVersion && (
                  <div className="inline-block rounded bg-amber-500/25 px-3 py-1 text-xs font-semibold text-amber-200">
                    이전 버전 (v{selectedVersion})
                  </div>
                )}
                <div className="text-[13px] font-medium text-white/70">{activeCue?.sceneLabel}</div>
                <div>
                  <span className="inline-block max-w-[92%] rounded-md bg-black/75 px-4 py-2 text-sm font-bold shadow-sm sm:px-5 sm:text-base">
                    {activeCue?.text}
                  </span>
                </div>
              </div>

              {/* Continuous Seekbar + Dynamic Scene Segments + Media Controls */}
              <div className="space-y-2.5">
                {/* Dynamic Scene Segment Bar (supports 3/4/5 scenes) */}
                <div
                  className="grid gap-1.5"
                  style={{
                    gridTemplateColumns: `repeat(${Math.max(1, activeCues.length)}, minmax(0, 1fr))`,
                  }}
                >
                  {activeCues.map((c, idx) => (
                    <button
                      key={c.index}
                      type="button"
                      onClick={() => {
                        setCurrentSec(c.startSec);
                        if (videoRef.current) videoRef.current.currentTime = c.startSec;
                      }}
                      title={c.sceneLabel}
                      aria-label={`${c.sceneLabel} 구간으로 이동`}
                      className="h-2 cursor-pointer rounded-xs transition"
                      style={{
                        backgroundColor:
                          idx === activeCueIdx
                            ? "#38BDF8"
                            : idx < activeCueIdx
                              ? "rgba(255,255,255,0.6)"
                              : "rgba(255,255,255,0.22)",
                      }}
                    />
                  ))}
                </div>

                {/* Continuous Timeline Scrubber */}
                <input
                  type="range"
                  aria-label="영상 재생 위치 조절"
                  min={0}
                  max={totalSec}
                  step={0.1}
                  value={currentSec}
                  onChange={(e) => {
                    const sec = Number(e.target.value);
                    setCurrentSec(sec);
                    if (videoRef.current) videoRef.current.currentTime = sec;
                  }}
                  className="h-1.5 w-full cursor-pointer accent-sky-400"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={togglePlay}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-white/15 px-3 font-semibold hover:bg-white/25"
                    >
                      {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                      <span>{playing ? "일시정지" : "재생"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPlaying(false);
                        stopVoicePreview();
                        setCurrentSec(0);
                        if (videoRef.current) videoRef.current.currentTime = 0;
                      }}
                      aria-label="처음으로"
                      className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={toggleMute}
                      aria-label={muted ? "음소거 해제" : "음소거"}
                      className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
                    >
                      {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const order: (0.75 | 1 | 1.25 | 1.5)[] = [0.75, 1, 1.25, 1.5];
                        const next = order[(order.indexOf(playbackRate) + 1) % order.length];
                        setPlaybackRate(next);
                        if (videoRef.current) videoRef.current.playbackRate = next;
                      }}
                      aria-label="재생 속도 변경"
                      className="tnum h-9 cursor-pointer rounded-lg bg-white/10 px-2.5 text-xs font-semibold hover:bg-white/20"
                    >
                      {playbackRate}x
                    </button>
                    <button
                      type="button"
                      onClick={handleFullscreen}
                      aria-label="전체 화면"
                      className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
                    >
                      <Maximize2 className="h-4 w-4" />
                    </button>
                  </div>
                  <span className="hidden text-xs font-medium text-white/80 sm:inline">
                    Space 재생 · ←/→ 2초 이동
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Collapsible Original Request Info */}
          <div className="surface-panel overflow-hidden text-sm">
            <button
              type="button"
              aria-expanded={infoOpen}
              onClick={() => setInfoOpen((v) => !v)}
              className="flex w-full cursor-pointer items-center justify-between px-5 py-3.5 font-semibold hover:bg-[#FAF9F7]"
            >
              <span>
                요청 정보 · {req.dept} {req.requesterName} · {req.durationSec}초
              </span>
              {infoOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
            {infoOpen && (
              <div className="space-y-2 border-t hairline px-5 py-4 text-[13px] text-[#525965]">
                <div>
                  <strong className="text-[#111418]">목적:</strong> {req.purpose}
                </div>
                <div>
                  <strong className="text-[#111418]">희망 배포일:</strong> {req.desiredPublishDate}
                </div>
                <div>
                  <strong className="text-[#111418]">첨부:</strong> 문서 {req.documents.length}건 ·
                  사진 {req.photos.length}장
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Synced Subtitle Editor + Diff + Review Decision */}
        <div className="surface-panel flex flex-col justify-between space-y-6 p-6 lg:col-span-5">
          {/* Subtitles */}
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b hairline pb-2.5">
              <div className="flex items-center gap-2 text-base font-bold text-[#111418]">
                <span>자막</span>
                {canReview && isLatestVersion && (
                  <span className="text-xs font-medium text-[#525965]">· 클릭해 오타 수정</span>
                )}
                <InfoTip text="문장을 클릭하면 해당 시점으로 이동합니다. 오타를 고친 뒤 ‘자막만 다시 입히기’를 누르면 영상 재생성 없이 $0.00으로 교체됩니다." />
              </div>
              {cuesDirty && canReview && isLatestVersion && (
                <button
                  type="button"
                  onClick={() => {
                    updateSubtitlesLightweight(req.id, selectedVersion, editedCues);
                    setCuesDirty(false);
                  }}
                  className="cursor-pointer rounded-lg bg-[#157347] px-3 py-1.5 text-[13px] font-semibold text-white hover:opacity-90"
                >
                  자막만 다시 입히기 ($0.00)
                </button>
              )}
            </div>

            <div className="space-y-2">
              {activeCues.map((c, idx) => {
                const isActive = idx === activeCueIdx;
                const editable = canReview && isLatestVersion;
                const prevText = prevVersionObj?.cues[idx]?.text;
                const isChangedFromPrev = Boolean(prevText && prevText !== c.text);
                return (
                  <div
                    key={c.index}
                    onClick={() => {
                      setCurrentSec(c.startSec);
                      if (videoRef.current) videoRef.current.currentTime = c.startSec;
                    }}
                    className={`group cursor-pointer rounded-lg border p-3 transition ${
                      isActive
                        ? "border-[#0F3D75] bg-[#0F3D75]/[0.05]"
                        : "hairline bg-white hover:border-[#0F3D75]/40 hover:bg-[#FAF9F7]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="tnum text-xs text-[#525965]">
                        00:{String(c.startSec).padStart(2, "0")} ~ 00:
                        {String(c.endSec).padStart(2, "0")}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {isChangedFromPrev && (
                          <span className="rounded bg-[#157347]/12 px-1.5 py-0.5 text-[11px] font-semibold text-[#157347]">
                            v{prevVersionObj!.version} 대비 변경됨
                          </span>
                        )}
                        {editable && (
                          <Pencil className="h-3.5 w-3.5 text-[#525965] opacity-60 group-hover:text-[#0F3D75] group-hover:opacity-100" />
                        )}
                      </div>
                    </div>
                    <label htmlFor={`cue-input-${c.index}`} className="sr-only">
                      {c.sceneLabel} 자막 내용
                    </label>
                    <input
                      id={`cue-input-${c.index}`}
                      value={c.text}
                      readOnly={!editable}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditedCues((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, text: val } : item)),
                        );
                        setCuesDirty(true);
                      }}
                      className={`mt-1 w-full rounded px-1.5 py-0.5 text-sm font-semibold text-[#111418] outline-none ${
                        editable
                          ? "bg-transparent focus:bg-white focus:ring-1 focus:ring-[#0F3D75]"
                          : "bg-transparent"
                      }`}
                    />
                    {isChangedFromPrev && prevText && (
                      <div className="mt-1 px-1.5 text-xs text-[#525965] line-through">
                        이전: {prevText}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Review Controls (Mutually Exclusive Accordion + Cost Guardrail) */}
          {canReview ? (
            <div className="space-y-3.5 border-t hairline pt-5 text-sm">
              <div>
                <label
                  htmlFor="review-comment"
                  className="mb-1 block text-xs font-semibold text-[#525965]"
                >
                  검수 의견 {activePanel === "reject" ? "(반려 시 필수)" : "(선택)"}
                </label>
                <textarea
                  id="review-comment"
                  rows={2}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder={
                    activePanel === "reject"
                      ? "요청자가 어느 장면의 무엇을 고쳐야 하는지 구체적으로 적어주세요 (4자 이상)"
                      : "승인 또는 수정 관련 메모를 입력하세요"
                  }
                  className="w-full resize-none rounded-lg border hairline bg-[#FAF9F7] p-3 text-sm outline-none focus:border-[#0F3D75] focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 font-semibold">
                <button
                  type="button"
                  onClick={() => setActivePanel((p) => (p === "reject" ? "none" : "reject"))}
                  className={`h-10 cursor-pointer rounded-lg border transition ${
                    activePanel === "reject"
                      ? "border-[#C81E1E] bg-[#C81E1E] text-white"
                      : "border-[#C81E1E] text-[#C81E1E] hover:bg-red-50"
                  }`}
                >
                  수정 요청 (반려)
                </button>
                <button
                  type="button"
                  onClick={() => setActivePanel((p) => (p === "regen" ? "none" : "regen"))}
                  className={`h-10 cursor-pointer rounded-lg border transition ${
                    activePanel === "regen"
                      ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                      : "hairline-strong bg-[#FAF9F7] text-[#111418] hover:bg-[#ECEBE5]"
                  }`}
                >
                  부분 재생성 ▾
                </button>
              </div>

              {activePanel === "reject" && (
                <div className="space-y-2.5 rounded-lg border border-red-200 bg-red-50/70 p-3.5">
                  <label htmlFor="reject-reason" className="sr-only">
                    반려 사유 선택
                  </label>
                  <Select
                    id="reject-reason"
                    wrapperClassName="w-full"
                    value={reasonCode}
                    onChange={(e) => setReasonCode(e.target.value as RejectReasonCode)}
                    className="border-red-200"
                  >
                    <option value="">반려 사유 선택 (필수)</option>
                    {REJECT_REASONS.map((rr) => (
                      <option key={rr.code} value={rr.code}>
                        {rr.label}
                      </option>
                    ))}
                  </Select>
                  <button
                    type="button"
                    onClick={handleReject}
                    className="h-10 w-full cursor-pointer rounded-lg bg-[#C81E1E] font-semibold text-white hover:bg-[#A61717]"
                  >
                    수정 요청 확정
                  </button>
                </div>
              )}

              {activePanel === "regen" && (
                <div className="space-y-2 rounded-lg border hairline bg-[#FAF9F7] p-3.5 text-[13px]">
                  <div className="tnum flex justify-between font-bold">
                    <span>재생성 요소 선택</span>
                    <span className="text-[#525965]">잔여 예산 {formatUsd(remainingBudget)}</span>
                  </div>
                  {regenOptions.map((opt) => {
                    const overBudget = req.totalCostUsd + opt.cost > policy.costLimitUsd;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        disabled={overBudget}
                        onClick={() => handleRegen(opt.key)}
                        className="flex w-full cursor-pointer items-center justify-between rounded-lg bg-white px-3 py-2 font-medium hover:bg-[#0F3D75] hover:text-white disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-[#9CA3AF]"
                      >
                        <span>{opt.label}</span>
                        <span className="tnum font-semibold">
                          {overBudget ? "상한 초과" : opt.cost === 0 ? "$0.00" : `~${formatUsd(opt.cost)}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="border-t hairline pt-4 text-[13px] text-[#525965]">
              읽기 전용 모드입니다.
            </div>
          )}

          {/* Review History */}
          {req.reviews.length > 0 && (
            <div className="space-y-2 border-t hairline pt-4 text-[13px]">
              <div className="font-bold text-[#525965]">검수 이력</div>
              {req.reviews.map((rv) => (
                <div key={rv.id} className="rounded-lg bg-[#FAF9F7] px-3.5 py-2.5">
                  <div className="flex justify-between text-xs text-[#525965]">
                    <span>
                      v{rv.version} · {rv.reviewerName}
                    </span>
                    <span className="tnum">{rv.createdAt}</span>
                  </div>
                  <div className="mt-1 text-[#111418]">{rv.comment}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Unsaved Subtitle Changes Guard Dialog */}
      <ConfirmDialog
        open={Boolean(pendingAction)}
        onClose={() => setPendingAction(null)}
        title="수정 중인 자막이 아직 반영되지 않았습니다"
        message="자막 오타 수정 내용을 영상에 먼저 적용($0.00)한 뒤 계속 진행하시겠습니까?"
        confirmLabel="자막 적용 후 진행"
        secondaryLabel="수정 버리고 진행"
        onConfirm={() => {
          updateSubtitlesLightweight(req.id, selectedVersion, editedCues);
          setCuesDirty(false);
          const act = pendingAction;
          setPendingAction(null);
          if (act?.type === "approve") executeApprove();
          else if (act?.type === "navigate") router.push(act.href);
        }}
        onSecondary={() => {
          setCuesDirty(false);
          const act = pendingAction;
          setPendingAction(null);
          if (act?.type === "approve") executeApprove();
          else if (act?.type === "navigate") router.push(act.href);
        }}
      />
    </div>
  );
}
