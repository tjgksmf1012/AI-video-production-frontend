"use client";

import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Maximize2,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from "lucide-react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { StatusBadge } from "@/components/requests/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Select } from "@/components/ui/select";
import { resolveMediaUrl } from "@/lib/config";
import { canEditRequest, canViewRequest, useAppStore } from "@/lib/mock-store";
import { playVoicePreview, stopVoicePreview } from "@/lib/utils/audio-preview";
import { copyToClipboard } from "@/lib/utils/clipboard";
import { BEFORE_NAVIGATE_EVENT } from "@/lib/utils/nav-guard";
import {
  formatDurationTimecode,
  formatKrwApprox,
  formatKrwWithUsd,
  formatUsd,
} from "@/lib/utils/date";
import { diffWords, shouldUseTwoLineDiff } from "@/lib/utils/diff";
import { downloadVideoAsset } from "@/lib/utils/download";
import {
  BGM_PRESETS,
  calcOmniClipsCostUsd,
  getCutCountForDuration,
  OMNI_CUT_SEC,
  REJECT_REASONS,
  TTS_VOICES,
  type ContentRequestItem,
  type RejectReasonCode,
  type SubtitleCue,
  type VideoResolution,
} from "@/types/domain";

export default function RequestReviewPage() {
  const params = useParams<{ id: string }>();
  const { currentUser, isMockMode, requests, refreshRequest } = useAppStore();
  const numericId = Number(params.id);
  const req = requests.find((r) => String(r.id) === params.id);
  const [fetching, setFetching] = useState(!isMockMode && !req && Number.isFinite(numericId));

  useEffect(() => {
    if (isMockMode || !Number.isFinite(numericId)) return;
    let active = true;
    (async () => {
      await refreshRequest(numericId);
      if (active) setFetching(false);
    })();
    return () => {
      active = false;
    };
  }, [isMockMode, numericId, refreshRequest]);

  if (fetching) {
    return (
      <div className="space-y-4">
        <div className="h-12 animate-pulse rounded-xl bg-white/80" />
        <div className="h-96 animate-pulse rounded-xl bg-white/80" />
      </div>
    );
  }

  if (!req) {
    return (
      <div className="surface-panel p-12 text-center text-base">
        <div className="font-bold text-[#111827]">영상을 찾을 수 없어요.</div>
        <Link
          href="/requests"
          className="mt-3 inline-block text-sm font-semibold text-[#0F3D75] underline"
        >
          목록으로
        </Link>
      </div>
    );
  }

  if (!canViewRequest(req, currentUser)) {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-4 p-12 text-center">
        <div className="text-lg font-bold text-[#111827]">열람 권한이 없습니다</div>
        <p className="text-sm text-[#4B5563]">
          요청자 계정은 본인이 등록한 영상만 검수실에서 확인할 수 있습니다.
        </p>
        <Link
          href="/requests"
          className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
        >
          내 요청 목록으로
        </Link>
      </div>
    );
  }

  return <ReviewWorkspace key={req.id} req={req} />;
}

function ReviewWorkspace({ req }: { req: ContentRequestItem }) {
  const router = useRouter();
  const pathname = usePathname();
  const {
    currentUser,
    isMockMode,
    requests,
    publications,
    policy,
    updateSubtitlesLightweight,
    submitReview,
    requestPartialRegen,
    duplicateRequest,
    resolveVideoDownloadUrl,
    showToast,
  } = useAppStore();

  const latestVersionObj = req.versions[req.versions.length - 1];
  const latestVersionNum = latestVersionObj?.version ?? req.currentVersion;
  const latestCues = useMemo(() => latestVersionObj?.cues ?? [], [latestVersionObj]);
  const [selectedVersion, setSelectedVersion] = useState<number>(latestVersionNum);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<0.75 | 1 | 1.25 | 1.5>(1);
  const [currentSec, setCurrentSec] = useState(0);
  const [editedCues, setEditedCues] = useState<SubtitleCue[]>(latestCues);
  const [infoOpen, setInfoOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // 원본 자막과 실제 텍스트 비교로 파생 (원래대로 되돌리면 자동으로 dirty 해제)
  const cuesDirty = useMemo(() => {
    if (editedCues.length !== latestCues.length) return true;
    return editedCues.some((c, i) => c.text.trim() !== (latestCues[i]?.text ?? "").trim());
  }, [editedCues, latestCues]);

  const [comment, setComment] = useState("");
  const [reasonCode, setReasonCode] = useState<RejectReasonCode | "">("");
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [activePanel, setActivePanel] = useState<"none" | "reject" | "regen">("none");
  const [selectedCutNos, setSelectedCutNos] = useState<number[]>([1]);

  // Unsaved subtitle guard dialog & paid regen confirm dialog
  const [pendingAction, setPendingAction] = useState<
    null | { type: "approve" } | { type: "navigate"; href: string }
  >(null);
  const [pendingRegen, setPendingRegen] = useState<null | {
    target: "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE";
    sceneNos?: number[];
    label: string;
    costUsd: number;
  }>(null);

  const CUE_MAX_CHARS = 60;
  const subtitleValidationError = useMemo(() => {
    for (let i = 0; i < editedCues.length; i++) {
      const len = editedCues[i].text.trim().length;
      if (len === 0) return `${i + 1}컷 자막 내용을 비워둘 수 없습니다.`;
      if (len > CUE_MAX_CHARS) {
        return `${i + 1}컷 자막은 최대 ${CUE_MAX_CHARS}자 이내로 입력해 주세요. (현재 ${len}자)`;
      }
    }
    return null;
  }, [editedCues]);

  const playerContainerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const commentTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [mediaDurationSec, setMediaDurationSec] = useState<number | null>(null);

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
  const resolvedVideoUrl = resolveMediaUrl(activeVersionObj?.videoUrl);
  const resolvedThumbUrl = resolveMediaUrl(req.thumbImageUrl);
  const totalSec =
    mediaDurationSec && Number.isFinite(mediaDurationSec) && mediaDurationSec > 0
      ? mediaDurationSec
      : req.durationSec;

  const prevVersionObj = useMemo(() => {
    const idx = req.versions.findIndex((v) => v.version === selectedVersion);
    return idx > 0 ? req.versions[idx - 1] : null;
  }, [req.versions, selectedVersion]);

  const isLatestVersion = selectedVersion === latestVersionObj?.version;

  const togglePlay = useCallback(() => {
    setPlaying((prev) => {
      const next = !prev;
      if (!resolvedVideoUrl) {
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
      return next;
    });
  }, [resolvedVideoUrl, muted, req.ttsVoice]);

  // 재생 타이머 (실제 <video> 없을 때 배속 반영 시뮬레이션 + 오디오 연동)
  useEffect(() => {
    if (!playing) return;
    if (videoRef.current && resolvedVideoUrl) {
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
  }, [playing, playbackRate, muted, totalSec, resolvedVideoUrl]);

  useEffect(() => {
    return () => stopVoicePreview();
  }, []);

  // 키보드 단축키: Space (togglePlay 오디오 동기화), ←/→ (2초 이동)
  // 버튼·링크·입력·콤보박스·열린 모달에 초점이 있을 때는 절대 가로채지 않음 (P0 #6)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.isContentEditable) return;
      const tag = target.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        tag === "BUTTON" ||
        tag === "A"
      ) {
        return;
      }
      if (target.closest('[role="combobox"], [role="listbox"], [role="menuitem"], [role="dialog"]')) {
        return;
      }
      if (document.querySelector('[role="dialog"]')) {
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setCurrentSec((sec) => {
          const next = Math.max(0, Math.min(totalSec, +(sec - 2).toFixed(1)));
          if (videoRef.current) videoRef.current.currentTime = next;
          return next;
        });
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setCurrentSec((sec) => {
          const next = Math.max(0, Math.min(totalSec, +(sec + 2).toFixed(1)));
          if (videoRef.current) videoRef.current.currentTime = next;
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [totalSec, togglePlay]);

  // 미저장 자막 보호: 브라우저 닫기/새로고침 + 전역 GNB 링크 클릭 + Ctrl+K/알림 프로그래밍 이동 가로채기
  useEffect(() => {
    if (!cuesDirty) return;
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
      setPendingAction({ type: "navigate", href: rawHref });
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
      setPendingAction({ type: "navigate", href: targetHref });
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onDocClick, true);
    window.addEventListener(BEFORE_NAVIGATE_EVENT, onBeforeNavigate);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onDocClick, true);
      window.removeEventListener(BEFORE_NAVIGATE_EVENT, onBeforeNavigate);
    };
  }, [cuesDirty, pathname]);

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
  const currentTimecode = formatDurationTimecode(currentSec);

  const handleVersionSwitch = (version: number) => {
    stopVoicePreview();
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
    }
    setSelectedVersion(version);
    setMediaDurationSec(null);
    setCurrentSec(0);
    setPlaying(false);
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

  const handleInsertTimestamp = () => {
    const tag = `[${currentTimecode}] `;
    setComment((prev) => {
      if (!prev.trim()) return tag;
      return prev.endsWith(" ") || prev.endsWith("\n") ? `${prev}${tag}` : `${prev}\n${tag}`;
    });
    window.requestAnimationFrame(() => {
      commentTextareaRef.current?.focus();
    });
  };

  const executeApprove = async () => {
    const ok = await submitReview(req.id, "APPROVED", undefined, comment);
    if (!ok) return;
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
    void executeApprove();
  };

  const safeNavigate = (href: string) => {
    if (cuesDirty) {
      setPendingAction({ type: "navigate", href });
      return;
    }
    router.push(href);
  };

  const handleReject = async () => {
    if (!reasonCode) {
      setRejectError("반려 사유를 선택해 주세요.");
      return;
    }
    if (comment.trim().length < 4) {
      setRejectError("요청자가 수정할 내용을 알 수 있도록 검수 의견을 4자 이상 입력해 주세요.");
      commentTextareaRef.current?.focus();
      return;
    }
    setRejectError(null);
    const ok = await submitReview(req.id, "REJECTED", reasonCode, comment.trim());
    if (!ok) return;
    setActivePanel("none");
    if (currentUser?.role === "REVIEWER" && fallbackNextQueueItem) {
      router.push(`/requests/${fallbackNextQueueItem.id}/review`);
    } else {
      router.push("/requests");
    }
  };

  const handleRegen = async (
    target: "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE",
    sceneNos?: number[],
  ) => {
    const res = await requestPartialRegen(req.id, target, comment, sceneNos);
    if (!res.ok) return;
    setActivePanel("none");
    router.push(`/requests/${req.id}/progress`);
  };

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      let resolvedUrl = resolveMediaUrl(activeVersionObj?.videoUrl);
      if (!isMockMode && !resolvedUrl) {
        const linkRes = await resolveVideoDownloadUrl(req.id, selectedVersion);
        if (!linkRes.ok) {
          showToast(linkRes.error, { type: "error" });
          return;
        }
        resolvedUrl = resolveMediaUrl(linkRes.downloadUrl);
      }
      const res = await downloadVideoAsset({
        title: req.title,
        dept: req.dept,
        durationSec: req.durationSec,
        version: selectedVersion,
        videoUrl: resolvedUrl,
        thumbColor: req.thumbColor,
        cues: activeCues,
        aspectRatio: aspectCode,
        allowClientFallback: isMockMode,
      });
      showToast(`‘${res.filename}’ (${res.format}) 다운로드를 시작했어요.`, { type: "success" });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "영상 다운로드에 실패했습니다.", {
        type: "error",
      });
    } finally {
      setDownloading(false);
    }
  };

  const resCode: VideoResolution = activeVersionObj?.resolution ?? req.resolution ?? "720p";
  const aspectCode = req.aspectRatio ?? "16:9";
  const bgmLabel =
    BGM_PRESETS.find((b) => b.code === (req.bgmPreset ?? "campus_bright"))?.label ??
    "밝은 캠퍼스 팝 (통 BGM)";
  const totalCutCount = activeCues.length || getCutCountForDuration(req.durationSec);
  const selectedCutsCost = calcOmniClipsCostUsd(selectedCutNos.length * OMNI_CUT_SEC, resCode);
  const selectedCutsOverBudget = req.totalCostUsd + selectedCutsCost > policy.costLimitUsd;
  const videoRegenCost = calcOmniClipsCostUsd(req.durationSec, resCode);
  const regenOptions = [
    { key: "SUBTITLE" as const, label: "자막만 다시 합성 (FFmpeg)", cost: 0 },
    { key: "TTS" as const, label: "한국어 음성 · 자막 재생성", cost: 0.01 },
    {
      key: "CLIPS" as const,
      label: `전체 ${totalCutCount}개 컷 모두 재생성 (${resCode})`,
      cost: videoRegenCost,
    },
    {
      key: "SCRIPT" as const,
      label: "대본·프롬프트부터 전체 재생성",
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
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border hairline-strong bg-white px-2.5 font-semibold hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-40"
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
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border hairline-strong bg-white px-2.5 font-semibold hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-40"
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
          <h1 className="text-2xl font-bold tracking-tight text-[#111827]">{req.title}</h1>
          <StatusBadge status={req.status} />
          {req.versions.length >= 2 && (
            <div className="inline-flex rounded-lg bg-[#EEF2F6] p-1 text-[13px]">
              {req.versions.map((v) => {
                const isLatest = v.version === latestVersionObj?.version;
                return (
                  <button
                    key={v.version}
                    type="button"
                    onClick={() => handleVersionSwitch(v.version)}
                    className={`tnum cursor-pointer whitespace-nowrap rounded-md px-2.5 py-0.5 font-semibold ${
                      selectedVersion === v.version
                        ? "bg-white text-[#111827] shadow-xs"
                        : "text-[#4B5563] hover:text-[#111827]"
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
          <span className="tnum text-[13px] text-[#4B5563]">
            비용{" "}
            <strong className="text-[#111827]">{formatKrwApprox(req.totalCostUsd)}</strong>{" "}
            <span className="text-xs text-[#6B7280]">
              ({formatUsd(req.totalCostUsd)} / {formatUsd(policy.costLimitUsd)})
            </span>
          </span>
          {canDownloadMp4 && (
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownload}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3.5 text-[13px] font-semibold hover:bg-[#EEF2F6] disabled:opacity-50"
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
        {/* Left: Sticky Dark Cinema Player (Separated Bottom Controls + 16:9 / 9:16 Support) */}
        <div className="space-y-4 lg:sticky lg:top-20 lg:col-span-7 lg:self-start">
          <div
            ref={playerContainerRef}
            className="overflow-hidden rounded-2xl border border-slate-900/15 bg-[#0B0F17] text-white shadow-lg"
          >
            {/* Video Stage Well (Unobstructed Frame — Controls sit outside below) */}
            <div className="relative flex w-full items-center justify-center bg-[#070A10]">
              <div
                className={`relative overflow-hidden ${
                  aspectCode === "9:16"
                    ? "mx-auto aspect-[9/16] h-[440px] max-h-[60vh] w-auto sm:h-[490px]"
                    : "aspect-video w-full"
                }`}
                style={{
                  background: `linear-gradient(135deg, ${req.thumbColor} 0%, #0A0F18 75%)`,
                }}
              >
                {resolvedVideoUrl ? (
                  <video
                    ref={videoRef}
                    src={resolvedVideoUrl}
                    playsInline
                    preload="metadata"
                    onLoadedMetadata={(e) => {
                      const dur = e.currentTarget.duration;
                      if (Number.isFinite(dur) && dur > 0) {
                        setMediaDurationSec(+dur.toFixed(1));
                      }
                    }}
                    onTimeUpdate={(e) => setCurrentSec(e.currentTarget.currentTime)}
                    onEnded={() => setPlaying(false)}
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                ) : (
                  resolvedThumbUrl && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={resolvedThumbUrl}
                      alt=""
                      aria-hidden="true"
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  )
                )}

                <div className="relative z-10 flex h-full w-full flex-col justify-between bg-gradient-to-t from-black/75 via-black/15 to-black/35 p-3 sm:p-5">
                  <div
                    className={`flex items-start gap-2 text-[11px] sm:text-xs ${
                      !isLatestVersion ? "justify-between" : "justify-end"
                    }`}
                  >
                    {!isLatestVersion && (
                      <span className="shrink-0 rounded-md bg-amber-500/90 px-2 py-0.5 font-semibold text-white">
                        이전 버전 (v{selectedVersion})
                      </span>
                    )}
                    {req.showAiWatermark && (
                      <span
                        className={
                          aspectCode === "9:16"
                            ? "max-w-[88%] break-keep rounded-md bg-black/70 px-2 py-0.5 text-right text-[10px] font-medium leading-tight text-white ring-1 ring-white/25 backdrop-blur-xs"
                            : "max-w-[85%] break-keep rounded-md bg-black/70 px-2 py-0.5 text-right text-[11px] font-medium leading-tight text-white ring-1 ring-white/25 backdrop-blur-xs sm:max-w-none sm:text-xs"
                        }
                      >
                        {policy.aiWatermarkText || "AI 생성 영상"}
                      </span>
                    )}
                  </div>

                  {/* Bottom Subtitle Overlay — Completely Clear of Controls */}
                  <div className="text-center">
                    <span
                      className={`inline-block max-w-[94%] rounded-md bg-black/82 px-3.5 py-1.5 font-semibold leading-snug text-white shadow-sm ${
                        aspectCode === "9:16" ? "text-xs sm:text-sm" : "text-sm sm:px-4 sm:py-2 sm:text-base"
                      }`}
                    >
                      {activeCue?.text}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* External Bottom Control Deck (Zero Mobile Subtitle Overlap) */}
            <div className="space-y-2.5 border-t border-white/10 bg-[#0B0F17] px-4 py-3.5 sm:px-5">
              {/* Dynamic 5s Cut Progress Segments */}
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
                            ? "rgba(255,255,255,0.62)"
                            : "rgba(255,255,255,0.22)",
                    }}
                  />
                ))}
              </div>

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
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-white/16 px-3 font-medium text-white hover:bg-white/26 sm:h-9"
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
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 sm:h-9 sm:w-9"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={muted ? "음소거 해제" : "음소거"}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 sm:h-9 sm:w-9"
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
                    className="tnum h-8 cursor-pointer rounded-lg bg-white/10 px-2.5 text-xs font-medium text-white hover:bg-white/20 sm:h-9"
                  >
                    {playbackRate}x
                  </button>
                  <button
                    type="button"
                    onClick={handleFullscreen}
                    aria-label="전체 화면"
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 sm:h-9 sm:w-9"
                  >
                    <Maximize2 className="h-4 w-4" />
                  </button>
                  <span className="tnum ml-1 text-xs font-medium text-white/85">
                    00:{String(Math.floor(currentSec)).padStart(2, "0")}.
                    {Math.floor((currentSec % 1) * 10)} / 00:{String(totalSec).padStart(2, "0")}.0
                  </span>
                </div>
                <span className="hidden text-xs text-white/65 sm:inline">
                  Space 재생 · ←/→ 2초 이동
                </span>
              </div>
            </div>
          </div>

          {/* Collapsible Original Request Info */}
          <div className="surface-panel overflow-hidden text-sm">
            <button
              type="button"
              aria-expanded={infoOpen}
              onClick={() => setInfoOpen((v) => !v)}
              className="flex w-full cursor-pointer items-center justify-between px-5 py-3.5 font-semibold hover:bg-[#F8FAFC]"
            >
              <span>
                요청 정보 · {req.dept} {req.requesterName} · {req.durationSec}초 (5초×
                {totalCutCount}컷 · {resCode} · {aspectCode})
              </span>
              {infoOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
            {infoOpen && (
              <div className="space-y-2 border-t hairline px-5 py-4 text-[13px] text-[#4B5563]">
                <div>
                  <strong className="text-[#111827]">목적:</strong> {req.purpose}
                </div>
                <div>
                  <strong className="text-[#111827]">사양 · 통 BGM:</strong> Kling {resCode} ·{" "}
                  {aspectCode} · {bgmLabel}
                </div>
                <div>
                  <strong className="text-[#111827]">희망 배포일:</strong> {req.desiredPublishDate}
                </div>
                <div>
                  <strong className="text-[#111827]">첨부:</strong> 문서 {req.documents.length}건 ·
                  사진 {req.photos.length}장
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Synced Subtitle Editor + Word Diff + Review Decision */}
        <div className="surface-panel flex flex-col justify-between space-y-6 p-6 lg:col-span-5">
          {/* Subtitles */}
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b hairline pb-2.5">
              <div className="flex items-center gap-2 text-base font-bold text-[#111827]">
                <span>자막</span>
                {canReview && isLatestVersion && (
                  <span className="text-xs font-medium text-[#4B5563]">· 클릭해 오타 수정</span>
                )}
                <InfoTip text="문장을 클릭하면 해당 시점으로 이동합니다. 오타를 고친 뒤 ‘자막만 다시 입히기’를 누르면 영상 재생성 없이 무료(0원)로 교체됩니다." />
              </div>
              {cuesDirty && canReview && isLatestVersion && (
                <button
                  type="button"
                  disabled={Boolean(subtitleValidationError)}
                  onClick={async () => {
                    if (subtitleValidationError) return;
                    const normalized = editedCues.map((c) => ({ ...c, text: c.text.trim() }));
                    const ok = await updateSubtitlesLightweight(req.id, latestVersionNum, normalized);
                    if (ok) {
                      setEditedCues(normalized);
                    }
                  }}
                  className="cursor-pointer rounded-lg bg-[#157347] px-3 py-1.5 text-[13px] font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  자막만 다시 입히기 (무료)
                </button>
              )}
            </div>

            {cuesDirty && canReview && !isLatestVersion && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-[#92400E]">
                <span>
                  최신 버전(v{latestVersionNum})에 저장되지 않은 자막 수정 내용이 보관 중입니다.
                </span>
                <button
                  type="button"
                  onClick={() => handleVersionSwitch(latestVersionNum)}
                  className="cursor-pointer font-semibold text-[#0F3D75] underline"
                >
                  v{latestVersionNum}로 돌아가기
                </button>
              </div>
            )}

            {cuesDirty && subtitleValidationError && canReview && isLatestVersion && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#C81E1E]"
              >
                {subtitleValidationError}
              </div>
            )}

            <div className="space-y-2">
              {activeCues.map((c, idx) => {
                const isActive = idx === activeCueIdx;
                const editable = canReview && isLatestVersion;
                const prevText = prevVersionObj?.cues[idx]?.text;
                const isChangedFromPrev = Boolean(prevText && prevText !== c.text);
                const diffSegments =
                  isChangedFromPrev && prevText ? diffWords(prevText, c.text) : null;
                const useTwoLine = diffSegments ? shouldUseTwoLineDiff(diffSegments) : false;
                const recommendedLineChars = aspectCode === "9:16" ? 28 : 34;
                const warnLimitChars = aspectCode === "9:16" ? 34 : 42;
                const cueLen = c.text.trim().length;
                const cueLenColor =
                  cueLen > warnLimitChars
                    ? "font-semibold text-[#C81E1E]"
                    : cueLen > recommendedLineChars
                      ? "font-semibold text-[#B45309]"
                      : "text-[#64748B]";

                return (
                  <div
                    key={c.index}
                    onClick={() => {
                      setCurrentSec(c.startSec);
                      if (videoRef.current) videoRef.current.currentTime = c.startSec;
                    }}
                    className={`group cursor-pointer rounded-xl border p-3 transition ${
                      isActive
                        ? "border-[#0F3D75] bg-[#0F3D75]/[0.04]"
                        : "hairline bg-white hover:border-[#0F3D75]/35 hover:bg-[#F8FAFC]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="tnum text-xs font-medium text-[#64748B]">
                        {idx + 1}컷 · 00:{String(c.startSec).padStart(2, "0")} ~ 00:
                        {String(c.endSec).padStart(2, "0")}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`tnum text-[11px] font-medium ${cueLenColor}`}
                          title={`권장 2줄 안전 길이 ${recommendedLineChars}자 (${aspectCode} 기준)`}
                        >
                          {cueLen}/{recommendedLineChars}자
                        </span>
                        {isChangedFromPrev && (
                          <span className="rounded bg-[#157347]/12 px-1.5 py-0.5 text-[11px] font-semibold text-[#157347]">
                            v{prevVersionObj!.version} 대비 변경됨
                          </span>
                        )}
                        {editable && (
                          <Pencil className="h-3.5 w-3.5 text-[#64748B] opacity-60 group-hover:text-[#0F3D75] group-hover:opacity-100" />
                        )}
                      </div>
                    </div>
                    <label htmlFor={`cue-input-${c.index}`} className="sr-only">
                      {c.sceneLabel} 자막 내용
                    </label>
                    <textarea
                      id={`cue-input-${c.index}`}
                      rows={2}
                      value={c.text}
                      readOnly={!editable}
                      aria-invalid={editable && (cueLen === 0 || cueLen > CUE_MAX_CHARS)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.preventDefault();
                      }}
                      onChange={(e) => {
                        const val = e.target.value.replace(/\r?\n/g, " ");
                        setEditedCues((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, text: val } : item)),
                        );
                      }}
                      className={`mt-1 w-full resize-none rounded px-1.5 py-1 text-sm leading-snug font-medium text-[#0F172A] outline-none ${
                        editable
                          ? cueLen === 0 || cueLen > CUE_MAX_CHARS
                            ? "bg-red-50/50 ring-1 ring-[#C81E1E] focus:bg-white focus:ring-[#C81E1E]"
                            : "bg-transparent focus:bg-white focus:ring-1 focus:ring-[#0F3D75]"
                          : "bg-transparent"
                      }`}
                    />
                    {editable && (cueLen === 0 || cueLen > CUE_MAX_CHARS) && (
                      <p role="alert" className="mt-1 text-[11px] font-medium text-[#C81E1E]">
                        {cueLen === 0
                          ? "자막 내용을 입력해 주세요."
                          : `5초 컷 자막은 최대 ${CUE_MAX_CHARS}자 이내로 줄여 주세요.`}
                      </p>
                    )}
                    {diffSegments && prevText && (
                      <div className="mt-2 overflow-hidden rounded-lg bg-[#F8FAFC] px-2.5 py-2 text-xs leading-relaxed">
                        {useTwoLine ? (
                          <div className="space-y-1">
                            <div className="flex min-w-0 items-baseline gap-2">
                              <span className="shrink-0 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#B91C1C]">
                                이전 v{prevVersionObj!.version}
                              </span>
                              <del className="min-w-0 flex-1 break-all text-[#991B1B] line-through">
                                {prevText}
                              </del>
                            </div>
                            <div className="flex min-w-0 items-baseline gap-2">
                              <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#157347]">
                                현재 v{selectedVersion}
                              </span>
                              <span className="min-w-0 flex-1 break-all font-medium text-[#0F172A]">
                                {c.text}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="break-all">
                            <span className="mr-1.5 font-medium text-[#64748B]">
                              v{prevVersionObj!.version} 비교:
                            </span>
                            {diffSegments.map((seg, sIdx) => {
                              if (seg.type === "removed") {
                                return (
                                  <del
                                    key={sIdx}
                                    className="mx-0.5 rounded bg-red-100/90 px-1 text-[#B91C1C] line-through"
                                  >
                                    {seg.text}
                                  </del>
                                );
                              }
                              if (seg.type === "added") {
                                return (
                                  <ins
                                    key={sIdx}
                                    className="mx-0.5 rounded bg-emerald-100/90 px-1 font-semibold text-[#157347] no-underline"
                                  >
                                    {seg.text}
                                  </ins>
                                );
                              }
                              return (
                                <span key={sIdx} className="text-[#475569]">
                                  {seg.text}
                                </span>
                              );
                            })}
                          </div>
                        )}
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
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="review-comment"
                    className="text-xs font-semibold text-[#4B5563]"
                  >
                    검수 의견 {activePanel === "reject" ? "(반려 시 필수)" : "(선택)"}
                  </label>
                  <button
                    type="button"
                    onClick={handleInsertTimestamp}
                    className="tnum inline-flex cursor-pointer items-center gap-1 rounded-md border hairline-strong bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-semibold text-[#0F3D75] transition hover:bg-[#EEF2F6]"
                  >
                    <Clock className="h-3 w-3" />
                    + [{currentTimecode}] 현재 시점 삽입
                  </button>
                </div>
                <textarea
                  ref={commentTextareaRef}
                  id="review-comment"
                  rows={2}
                  value={comment}
                  aria-invalid={Boolean(rejectError && comment.trim().length < 4)}
                  onChange={(e) => {
                    setComment(e.target.value);
                    if (rejectError) setRejectError(null);
                  }}
                  placeholder={
                    activePanel === "reject"
                      ? "요청자가 어느 장면의 무엇을 고쳐야 하는지 구체적으로 적어주세요 (4자 이상)"
                      : "승인 또는 수정 관련 메모를 입력하세요 (예: [00:08] 자막 숫자 확인)"
                  }
                  className={`w-full resize-none rounded-lg border p-3 text-sm outline-none focus:border-[#0F3D75] focus:bg-white ${
                    rejectError && comment.trim().length < 4
                      ? "border-[#C81E1E] bg-red-50/40"
                      : "hairline bg-[#F8FAFC]"
                  }`}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setRejectError(null);
                    setActivePanel((p) => (p === "reject" ? "none" : "reject"));
                  }}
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
                  onClick={() => {
                    setRejectError(null);
                    setActivePanel((p) => {
                      if (p === "regen") return "none";
                      setSelectedCutNos([activeCueIdx + 1]);
                      return "regen";
                    });
                  }}
                  className={`h-10 cursor-pointer rounded-lg border transition ${
                    activePanel === "regen"
                      ? "border-[#111827] bg-[#111827] text-white"
                      : "hairline-strong bg-[#F8FAFC] text-[#111827] hover:bg-[#EEF2F6]"
                  }`}
                >
                  부분 재생성 {activePanel === "regen" ? "▴" : "▾"}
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
                    aria-invalid={Boolean(rejectError && !reasonCode)}
                    onChange={(e) => {
                      setReasonCode(e.target.value as RejectReasonCode);
                      if (rejectError) setRejectError(null);
                    }}
                    className="border-red-200"
                  >
                    <option value="">반려 사유 선택 (필수)</option>
                    {REJECT_REASONS.map((rr) => (
                      <option key={rr.code} value={rr.code}>
                        {rr.label}
                      </option>
                    ))}
                  </Select>
                  {rejectError && (
                    <p
                      role="alert"
                      className="rounded-md bg-white/90 px-2.5 py-1.5 text-xs font-medium text-[#C81E1E] ring-1 ring-red-200"
                    >
                      {rejectError}
                    </p>
                  )}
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
                <div className="space-y-3 rounded-lg border hairline bg-[#F8FAFC] p-3.5 text-[13px]">
                  <div className="tnum flex flex-wrap items-center justify-between gap-1 font-bold">
                    <span>재생성 요소 선택</span>
                    <span className="text-xs text-[#4B5563]">
                      잔여 한도 {formatKrwWithUsd(remainingBudget)}
                    </span>
                  </div>

                  {/* Cut-level Selective Regeneration (Kling) */}
                  <div className="space-y-2.5 rounded-lg border border-[#0F3D75]/20 bg-white p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#0F3D75]">
                        특정 컷만 골라 재생성 (Kling {resCode})
                      </span>
                      <InfoTip
                        align="right"
                        text="어색한 5초 컷만 골라 다시 생성하고 나머지 정상 컷은 그대로 재조립하여 비용과 시간을 크게 아낍니다."
                      />
                    </div>
                    <div
                      role="group"
                      aria-label="재생성할 5초 컷 선택"
                      className={`grid gap-1.5 ${
                        activeCues.length === 4 ? "grid-cols-2" : "grid-cols-3"
                      }`}
                    >
                      {activeCues.map((c, idx) => {
                        const cutNo = idx + 1;
                        const selected = selectedCutNos.includes(cutNo);
                        return (
                          <button
                            key={c.index}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => {
                              setSelectedCutNos((prev) =>
                                prev.includes(cutNo)
                                  ? prev.filter((n) => n !== cutNo)
                                  : [...prev, cutNo].sort((a, b) => a - b),
                              );
                            }}
                            className={`tnum cursor-pointer rounded-md border px-2 py-1.5 text-xs font-semibold transition ${
                              selected
                                ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                                : "hairline-strong bg-[#F8FAFC] text-[#374151] hover:border-[#0F3D75]/50"
                            }`}
                          >
                            {cutNo}컷 ({c.startSec}~{c.endSec}s)
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      disabled={selectedCutNos.length === 0 || selectedCutsOverBudget}
                      onClick={() =>
                        setPendingRegen({
                          target: "CLIPS",
                          sceneNos: selectedCutNos,
                          label: `선택한 ${selectedCutNos.length}개 컷 (${selectedCutNos.map((n) => `${n}컷`).join("·")}) 재생성`,
                          costUsd: selectedCutsCost,
                        })
                      }
                      className="flex h-9 w-full cursor-pointer items-center justify-between rounded-lg bg-[#0F3D75] px-3 font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-[#6B7280]"
                    >
                      <span>
                        {selectedCutNos.length === 0
                          ? "재생성할 컷을 선택하세요"
                          : `선택한 ${selectedCutNos.length}개 컷만 재생성 (${selectedCutNos.map((n) => `${n}컷`).join("·")})`}
                      </span>
                      {selectedCutNos.length > 0 && (
                        <span className="tnum text-xs">
                          {selectedCutsOverBudget
                            ? "상한 초과"
                            : `~${formatKrwApprox(selectedCutsCost)} (${formatUsd(selectedCutsCost)})`}
                        </span>
                      )}
                    </button>
                  </div>

                  {/* Step-level Regeneration Options */}
                  <div className="space-y-1.5">
                    {regenOptions.map((opt) => {
                      const overBudget = req.totalCostUsd + opt.cost > policy.costLimitUsd;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          disabled={overBudget}
                          onClick={() => {
                            if (opt.cost === 0) {
                              handleRegen(opt.key);
                            } else {
                              setPendingRegen({
                                target: opt.key,
                                label: opt.label,
                                costUsd: opt.cost,
                              });
                            }
                          }}
                          className="flex w-full cursor-pointer items-center justify-between rounded-lg bg-white px-3 py-2 font-medium hover:bg-[#111827] hover:text-white disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-[#9CA3AF]"
                        >
                          <span>{opt.label}</span>
                          <span className="tnum font-semibold">
                            {overBudget
                              ? "상한 초과"
                              : opt.cost === 0
                                ? "무료"
                                : `~${formatKrwApprox(opt.cost)} (${formatUsd(opt.cost)})`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            (() => {
              const latestPub = publications.find(
                (p) => p.requestId === req.id && p.status !== "CANCELED",
              );
              const readonlyHeadline =
                req.status === "PUBLISHED"
                  ? "홈페이지 배포 완료 자산"
                  : req.status === "PUBLISH_PENDING"
                    ? "검수 승인 완료 · 배포 대기"
                    : req.status === "PUBLISH_SCHEDULED"
                      ? "배포 예약 완료"
                      : req.status === "REJECTED"
                        ? "반려됨 · 요청자 수정 대기"
                        : "읽기 전용 열람 모드";
              const readonlyDesc =
                req.status === "PUBLISHED"
                  ? "배포된 영상을 바로 재활용하거나 동일 설정으로 새 학과 영상을 복제할 수 있습니다."
                  : req.status === "PUBLISH_PENDING" || req.status === "PUBLISH_SCHEDULED"
                    ? "최종 검수가 끝난 영상입니다. 다운로드하거나 배포 관리에서 게시 상태를 확인할 수 있습니다."
                    : req.status === "REJECTED"
                      ? "반려 의견을 확인한 뒤 스튜디오에서 내용을 수정해 다시 생성해 주세요."
                      : "검수 승인·반려는 검수자 또는 관리자 계정에서 진행할 수 있습니다.";

              return (
                <div className="surface-inset space-y-3.5 border-t hairline p-4 text-[13px]">
                  <div className="space-y-1">
                    <div className="font-bold text-[#0F172A]">{readonlyHeadline}</div>
                    <p className="text-xs leading-relaxed text-[#475569]">{readonlyDesc}</p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {latestPub?.externalUrl && (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyToClipboard(latestPub.externalUrl!);
                          if (ok) {
                            showToast("홈페이지 배포 URL을 복사했어요.", { type: "success" });
                          } else {
                            showToast(
                              "자동 복사에 실패했습니다. 배포 관리 화면에서 URL을 직접 복사해 주세요.",
                              { type: "warning" },
                            );
                          }
                        }}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-3 text-xs font-semibold text-white hover:bg-[#0A2E5C]"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        홈페이지 URL 복사
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={downloading}
                      onClick={handleDownload}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#EEF2F6] disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {downloading ? "준비 중…" : "MP4 저장"}
                    </button>

                    {currentUser?.role !== "REVIEWER" && (
                      <button
                        type="button"
                        onClick={async () => {
                          const dup = await duplicateRequest(req.id);
                          if (dup) {
                            router.push(`/requests/${dup.id}/edit`);
                          }
                        }}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#EEF2F6]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        이 설정으로 새 영상 복제
                      </button>
                    )}

                    {(req.status === "PUBLISH_PENDING" || req.status === "PUBLISH_SCHEDULED") &&
                      currentUser?.role === "ADMIN" && (
                        <Link
                          href="/publications"
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0F3D75] px-3 text-xs font-semibold text-white hover:bg-[#0A2E5C]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          배포 관리로 이동
                        </Link>
                      )}
                  </div>
                </div>
              );
            })()
          )}

          {/* Review History (Clickable [MM:SS] Timecode Chips) */}
          {req.reviews.length > 0 && (
            <div className="space-y-2 border-t hairline pt-4 text-[13px]">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#475569]">검수 이력</span>
                <span className="text-[11px] text-[#64748B]">타임코드 클릭 시 즉시 이동</span>
              </div>
              {req.reviews.map((rv) => (
                <div key={rv.id} className="surface-inset px-3.5 py-2.5">
                  <div className="flex justify-between text-xs text-[#475569]">
                    <span>
                      v{rv.version} · {rv.reviewerName}
                    </span>
                    <span className="tnum">{rv.createdAt}</span>
                  </div>
                  <div className="mt-1 whitespace-pre-wrap leading-relaxed text-[#0F172A]">
                    {rv.comment.split(/(\[\d{2}:\d{2}\])/g).map((part, pIdx) => {
                      const match = /^\[(\d{2}):(\d{2})\]$/.exec(part);
                      if (!match) return <span key={pIdx}>{part}</span>;
                      const targetSec = Math.min(
                        totalSec,
                        Math.max(0, Number(match[1]) * 60 + Number(match[2])),
                      );
                      return (
                        <button
                          key={pIdx}
                          type="button"
                          onClick={() => {
                            setCurrentSec(targetSec);
                            if (videoRef.current) videoRef.current.currentTime = targetSec;
                          }}
                          title={`${part} 시점으로 플레이어 이동`}
                          className="tnum mx-0.5 inline-flex cursor-pointer items-center gap-0.5 rounded bg-[#0F3D75]/10 px-1.5 py-0.5 text-xs font-semibold text-[#0F3D75] transition hover:bg-[#0F3D75] hover:text-white"
                        >
                          <Clock className="h-3 w-3" />
                          {part}
                        </button>
                      );
                    })}
                  </div>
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
        message="자막 오타 수정 내용을 영상에 무료(0원)로 먼저 반영한 뒤 계속 진행하시겠습니까?"
        confirmLabel={
          pendingAction?.type === "approve"
            ? "수정 자막 반영 후 바로 승인"
            : "수정 자막 반영 후 이동"
        }
        secondaryLabel={pendingAction?.type === "approve" ? "수정 버리고 승인" : "수정 버리고 이동"}
        onConfirm={async () => {
          if (subtitleValidationError) {
            showToast(subtitleValidationError, { type: "warning" });
            setPendingAction(null);
            return;
          }
          const normalized = editedCues.map((c) => ({ ...c, text: c.text.trim() }));
          // 항상 최신 버전(latestVersionNum)에만 저장해 과거 버전(v1) 덮어쓰기 원천 차단
          const ok = await updateSubtitlesLightweight(req.id, latestVersionNum, normalized);
          if (!ok) return;
          setEditedCues(normalized);
          const act = pendingAction;
          setPendingAction(null);
          if (act?.type === "approve") await executeApprove();
          else if (act?.type === "navigate") router.push(act.href);
        }}
        onSecondary={async () => {
          setEditedCues(latestCues);
          const act = pendingAction;
          setPendingAction(null);
          if (act?.type === "approve") await executeApprove();
          else if (act?.type === "navigate") router.push(act.href);
        }}
      />

      {/* Paid Regeneration Confirm Dialog (예상 추가 비용 및 버전 상승 고지) */}
      <ConfirmDialog
        open={Boolean(pendingRegen)}
        onClose={() => setPendingRegen(null)}
        title="유료 재생성을 실행할까요?"
        message={
          pendingRegen
            ? `‘${pendingRegen.label}’ 실행 시 ${formatKrwApprox(pendingRegen.costUsd)} (${formatUsd(pendingRegen.costUsd)})의 예상 비용이 추가되며, 새 버전(v${req.currentVersion} → v${req.currentVersion + 1})이 생성됩니다.`
            : ""
        }
        confirmLabel="재생성 시작"
        onConfirm={async () => {
          if (!pendingRegen) return;
          const { target, sceneNos } = pendingRegen;
          setPendingRegen(null);
          await handleRegen(target, sceneNos);
        }}
      />
    </div>
  );
}
