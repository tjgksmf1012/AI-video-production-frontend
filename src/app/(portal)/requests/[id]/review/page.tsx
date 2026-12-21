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
  Sparkles,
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
import { resolveMediaUrl, PORTAL_META } from "@/lib/config";
import { ApiError } from "@/lib/api/client";
import { canEditRequest, canViewRequest, useAppStore } from "@/lib/mock-store";
import { playVoicePreview, stopVoicePreview } from "@/lib/utils/audio-preview";
import { copyToClipboard } from "@/lib/utils/clipboard";
import {
  formatDurationTimecode,
  formatKrwApprox,
  formatPreciseTimecode,
  formatUsd,
} from "@/lib/utils/date";
import { diffWords, shouldUseTwoLineDiff } from "@/lib/utils/diff";
import { downloadVideoAsset } from "@/lib/utils/download";
import { BEFORE_NAVIGATE_EVENT } from "@/lib/utils/nav-guard";
import { hasRolePermission } from "@/lib/utils/permissions";
import {
  BGM_PRESETS,
  calcVideoClipsCostUsd,
  getCutCountForDuration,
  REJECT_REASONS,
  SUBTITLE_STYLES,
  TTS_VOICES,
  VIDEO_CUT_SEC,
  type ContentRequestItem,
  type RejectReasonCode,
  type SubtitleCue,
  type SubtitleStyleCode,
  type VideoResolution,
} from "@/types/domain";

const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
type PlaybackRate = (typeof PLAYBACK_RATES)[number];

function formatVttTimestamp(sec: number): string {
  const totalMs = Math.max(0, Math.round((Number.isFinite(sec) ? sec : 0) * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const wholeSec = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(wholeSec).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

const DISALLOWED_SUBTITLE_CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const DISALLOWED_SUBTITLE_CTRL_GLOBAL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function buildWebVttText(cues: SubtitleCue[]): string {
  const lines = ["WEBVTT", ""];
  cues.forEach((c, idx) => {
    lines.push(String(idx + 1));
    lines.push(`${formatVttTimestamp(c.startSec)} --> ${formatVttTimestamp(c.endSec)}`);
    lines.push(
      c.text
        .replace(DISALLOWED_SUBTITLE_CTRL_GLOBAL_RE, "")
        .replace(/-->/g, "→")
        .replace(/\r?\n/g, " ")
        .trim(),
    );
    lines.push("");
  });
  return lines.join("\n");
}

export default function RequestReviewPage() {
  const params = useParams<{ id: string }>();
  const { currentUser, isMockMode, requests, policy, refreshRequest, sessionExpired } = useAppStore();
  const rawId = (params.id ?? "").trim();
  const numericId = /^[1-9]\d*$/.test(rawId) ? Number(rawId) : Number.NaN;
  const isValidId = Number.isSafeInteger(numericId) && numericId > 0;
  const req = isValidId ? requests.find((r) => r.id === numericId) : undefined;
  const currentUserId = currentUser?.id ?? null;
  const [reloadSeq, setReloadSeq] = useState(0);
  const [prevId, setPrevId] = useState(numericId);
  const [prevUserId, setPrevUserId] = useState(currentUserId);
  const [prevSessionExpired, setPrevSessionExpired] = useState(sessionExpired);
  const [fetchState, setFetchState] = useState<{
    id: number | null;
    seq: number;
    status: "idle" | "ok" | "forbidden" | "not_found" | "network";
    message?: string;
  }>({ id: null, seq: 0, status: "idle" });
  const isCurrentFetch = fetchState.id === numericId && fetchState.seq === reloadSeq;
  const fetching = !isMockMode && !req && isValidId && !isCurrentFetch;
  const isForbidden = isCurrentFetch && fetchState.status === "forbidden";
  const isNotFound = isCurrentFetch && fetchState.status === "not_found";
  const isNetworkError = isCurrentFetch && fetchState.status === "network";

  if (!Object.is(prevId, numericId)) {
    setPrevId(numericId);
    setReloadSeq((prev) => prev + 1);
  }
  if (prevUserId !== currentUserId) {
    setPrevUserId(currentUserId);
    if (currentUserId !== null) {
      setReloadSeq((prev) => prev + 1);
    }
  }
  if (prevSessionExpired !== sessionExpired) {
    setPrevSessionExpired(sessionExpired);
    if (prevSessionExpired && !sessionExpired && isNetworkError) {
      setReloadSeq((prev) => prev + 1);
    }
  }

  useEffect(() => {
    if (isMockMode || !isValidId) return;
    const controller = new AbortController();
    let active = true;
    (async () => {
      try {
        const loaded = await refreshRequest(numericId, controller.signal, { throwOnError: true });
        if (active && loaded) {
          setFetchState({ id: numericId, seq: reloadSeq, status: "ok" });
        }
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 403) {
          setFetchState({ id: numericId, seq: reloadSeq, status: "forbidden" });
        } else if (err instanceof ApiError && err.status === 404) {
          setFetchState({ id: numericId, seq: reloadSeq, status: "not_found" });
        } else {
          setFetchState({
            id: numericId,
            seq: reloadSeq,
            status: "network",
            message:
              err instanceof Error && err.message
                ? err.message
                : "일시적인 연결 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
          });
        }
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [isMockMode, isValidId, numericId, reloadSeq, refreshRequest]);

  useEffect(() => {
    const suffix = "충남도립대학교 입시 홍보영상 포털";
    if (isForbidden) {
      document.title = `열람 권한 없음 | ${suffix}`;
    } else if (isNetworkError && !req) {
      document.title = `연결 오류 | ${suffix}`;
    } else if (isNotFound || (!fetching && !req)) {
      document.title = `영상을 찾을 수 없습니다 | ${suffix}`;
    } else if (req) {
      const roleTitle = currentUser?.role === "REQUESTER" ? "영상 확인" : "검수실";
      document.title = `${req.title} · ${roleTitle} | ${suffix}`;
    }
  }, [isForbidden, isNotFound, isNetworkError, fetching, req, currentUser?.role]);

  if (fetching) {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label="검수 영상을 불러오는 중"
        className="space-y-4"
      >
        <div className="h-12 animate-pulse rounded-xl bg-white/80" />
        <div className="h-96 animate-pulse rounded-xl bg-white/80" />
      </div>
    );
  }

  if (isForbidden) {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-4 p-10 text-center">
        <h1 className="text-lg font-bold text-[#0F172A]">열람 권한이 없는 영상입니다</h1>
        <p className="text-sm leading-relaxed text-[#475569]">
          본인 또는 소속 학과에서 요청한 영상만 확인할 수 있습니다.
          <br />
          권한이 필요한 경우 입학홍보처({PORTAL_META.phone})에 문의해 주세요.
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

  if (isNetworkError && !req) {
    return (
      <div role="alert" className="surface-panel mx-auto max-w-md space-y-4 p-10 text-center">
        <h1 className="text-lg font-bold text-[#0F172A]">영상 정보를 불러오지 못했습니다</h1>
        <p className="text-sm leading-relaxed text-[#475569]">
          {fetchState.message ?? "일시적인 연결 오류가 발생했습니다. 잠시 후 다시 시도해 주세요."}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setReloadSeq((prev) => prev + 1)}
            className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
          >
            다시 시도
          </button>
          <Link
            href="/requests"
            className="inline-flex h-10 items-center rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#334155] hover:bg-[#F8FAFC]"
          >
            목록으로 이동
          </Link>
        </div>
      </div>
    );
  }

  if (isNotFound || !req) {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-4 p-10 text-center text-base">
        <h1 className="text-lg font-bold text-[#0F172A]">영상을 찾을 수 없습니다</h1>
        <p className="text-sm text-[#475569]">
          삭제되었거나 주소가 잘못된 영상입니다. 목록에서 다시 선택해 주세요.
        </p>
        <Link
          href="/requests"
          className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
        >
          목록으로 이동
        </Link>
      </div>
    );
  }

  if (!canViewRequest(req, currentUser, policy)) {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-4 p-10 text-center">
        <h1 className="text-lg font-bold text-[#0F172A]">열람 권한이 없는 영상입니다</h1>
        <p className="text-sm text-[#475569]">
          현재 권한으로는 본인이 등록한 영상만 확인할 수 있습니다.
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

  const isPreProductionNoVideo =
    req.versions.length === 0 &&
    (req.status === "DRAFT" ||
      req.status === "PROPOSAL_READY" ||
      req.status === "QUEUED" ||
      req.status === "GENERATING" ||
      req.status === "FAILED" ||
      req.status === "CANCELED");

  if (isPreProductionNoVideo) {
    const canEditThisReq = canEditRequest(req, currentUser, policy);
    const editHref =
      req.status === "PROPOSAL_READY" ? `/requests/${req.id}/edit?step=3` : `/requests/${req.id}/edit`;
    return (
      <div className="surface-panel mx-auto max-w-lg space-y-4 p-10 text-center">
        <div className="flex justify-center">
          <StatusBadge status={req.status} />
        </div>
        <h1 className="text-lg font-bold text-[#0F172A]">아직 완성된 영상이 없습니다</h1>
        <p className="text-sm leading-relaxed text-[#475569]">
          {req.status === "DRAFT" || req.status === "PROPOSAL_READY"
            ? "이 요청은 현재 작성 또는 대본 시안 선택 단계입니다. 영상 제작이 완료되면 검수실에서 확인할 수 있습니다."
            : req.status === "QUEUED" || req.status === "GENERATING"
              ? "현재 AI 홍보영상을 생성하고 있습니다. 진행 현황 화면에서 단계별 상태를 확인해 주세요."
              : req.status === "FAILED"
                ? "영상 생성 도중 오류가 발생했습니다. 진행 현황 화면에서 실패 원인을 확인하고 재시도할 수 있습니다."
                : "취소된 요청으로 생성된 영상이 없습니다."}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {(req.status === "DRAFT" || req.status === "PROPOSAL_READY") && canEditThisReq ? (
            <Link
              href={editHref}
              className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
            >
              {req.status === "PROPOSAL_READY" ? "시안 선택하러 가기 →" : "스튜디오에서 이어서 작성 →"}
            </Link>
          ) : (
            <Link
              href={`/requests/${req.id}/progress`}
              className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
            >
              진행 현황 보기 →
            </Link>
          )}
          <Link
            href="/requests"
            className="inline-flex h-10 items-center rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#334155] hover:bg-[#F8FAFC]"
          >
            제작 현황으로 돌아가기
          </Link>
        </div>
      </div>
    );
  }

  return (
    <ReviewWorkspace
      key={`${req.id}-v${req.currentVersion}-${req.versions.length}`}
      req={req}
    />
  );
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
    refreshRequest,
    updateSubtitlesLightweight,
    submitReview,
    requestPartialRegen,
    resolveVideoDownloadUrl,
    showToast,
  } = useAppStore();

  const latestVersionObj = req.versions[req.versions.length - 1];
  const latestVersionNum = latestVersionObj?.version ?? req.currentVersion;
  const latestCues = useMemo(() => latestVersionObj?.cues ?? [], [latestVersionObj]);
  const [trackedLatestVer, setTrackedLatestVer] = useState<number>(latestVersionNum);
  const [selectedVersion, setSelectedVersion] = useState<number>(latestVersionNum);
  const [videoLoadErrorUrl, setVideoLoadErrorUrl] = useState<string | null>(null);
  const [thumbLoadErrorUrl, setThumbLoadErrorUrl] = useState<string | null>(null);
  const [reloadingMedia, setReloadingMedia] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<PlaybackRate>(1);
  const [currentSec, setCurrentSec] = useState(0);
  const [draftCues, setDraftCues] = useState<SubtitleCue[] | null>(null);
  const [cueTimeDrafts, setCueTimeDrafts] = useState<Record<string, string>>({});

  if (trackedLatestVer !== latestVersionNum) {
    setTrackedLatestVer(latestVersionNum);
    setSelectedVersion(latestVersionNum);
    setDraftCues(null);
    setCueTimeDrafts({});
  }
  const [infoOpen, setInfoOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [savingSubtitles, setSavingSubtitles] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [submittingRegen, setSubmittingRegen] = useState(false);

  const editedCues = draftCues ?? latestCues;

  const [draftSubtitleStyle, setDraftSubtitleStyle] = useState<SubtitleStyleCode | null>(null);
  const [draftEndingCard, setDraftEndingCard] = useState<boolean | null>(null);
  const effectiveSubtitleStyle: SubtitleStyleCode =
    draftSubtitleStyle ?? req.subtitleStyle ?? "clean_white";
  const effectiveEndingCard: boolean =
    draftEndingCard !== null ? draftEndingCard : Boolean(req.includeEndingCard);

  // 원본 자막과 실제 텍스트·타임코드·스타일·엔딩카드 비교로 파생 (원래대로 되돌리면 자동으로 dirty 해제)
  const cuesDirty = useMemo(() => {
    if (draftSubtitleStyle && draftSubtitleStyle !== (req.subtitleStyle ?? "clean_white")) {
      return true;
    }
    if (draftEndingCard !== null && draftEndingCard !== Boolean(req.includeEndingCard)) {
      return true;
    }
    if (Object.keys(cueTimeDrafts).length > 0) {
      for (const [k, raw] of Object.entries(cueTimeDrafts)) {
        const [idxStr, field] = k.split("-");
        const orig = latestCues[Number(idxStr)];
        const origVal = field === "start" ? orig?.startSec : orig?.endSec;
        if (raw.trim() === "" || !Number.isFinite(Number(raw)) || origVal === undefined) {
          return true;
        }
        if (Math.abs(+Number(raw).toFixed(1) - origVal) > 0.01) {
          return true;
        }
      }
    }
    if (!draftCues) return false;
    if (draftCues.length !== latestCues.length) return true;
    return draftCues.some(
      (c, i) =>
        c.text.trim() !== (latestCues[i]?.text ?? "").trim() ||
        (c.speaker ?? "").trim() !== (latestCues[i]?.speaker ?? "").trim() ||
        Math.abs(c.startSec - (latestCues[i]?.startSec ?? 0)) > 0.01 ||
        Math.abs(c.endSec - (latestCues[i]?.endSec ?? 0)) > 0.01,
    );
  }, [
    draftCues,
    cueTimeDrafts,
    latestCues,
    draftSubtitleStyle,
    req.subtitleStyle,
    draftEndingCard,
    req.includeEndingCard,
  ]);

  const [comment, setComment] = useState("");
  const [reasonCode, setReasonCode] = useState<RejectReasonCode | "">("");
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [activePanel, setActivePanel] = useState<"none" | "reject" | "regen">("none");
  const [rightTab, setRightTab] = useState<"subtitles" | "regen">("subtitles");
  const [regenPlan, setRegenPlan] = useState<"planA" | "planB">("planA");
  const [showAdvancedRegen, setShowAdvancedRegen] = useState(false);
  const [showVersionDiffs, setShowVersionDiffs] = useState(true);
  const [approveConfirmOpen, setApproveConfirmOpen] = useState(false);
  const [selectedCutNos, setSelectedCutNos] = useState<number[]>([]);
  const [cutPrompts, setCutPrompts] = useState<Record<number, string>>({});
  const [revisionPrompt, setRevisionPrompt] = useState("");
  const [keepProtagonist, setKeepProtagonist] = useState(true);

  // Unsaved subtitle guard dialog & paid regen confirm dialog
  const [pendingAction, setPendingAction] = useState<
    | null
    | { type: "approve" }
    | { type: "reject" }
    | {
        type: "regen";
        target: "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE";
        sceneNos?: number[];
        cutPrompts?: Record<number, string>;
        revisionOptions?: { revisionPrompt?: string; keepProtagonist?: boolean };
      }
    | { type: "navigate"; href: string }
    | { type: "version"; version: number }
    | { type: "back" }
  >(null);
  const [pendingRegen, setPendingRegen] = useState<null | {
    target: "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE";
    sceneNos?: number[];
    cutPrompts?: Record<number, string>;
    revisionOptions?: { revisionPrompt?: string; keepProtagonist?: boolean };
    label: string;
    costUsd: number;
  }>(null);

  const CUE_MAX_CHARS = 60;
  const subtitleValidationError = useMemo(() => {
    if (editedCues.length < 1 || editedCues.length > 30) {
      return "자막은 1~30개 장면 범위여야 합니다.";
    }
    let prevEnd = 0;
    for (let i = 0; i < editedCues.length; i++) {
      const c = editedCues[i];
      const startRaw = cueTimeDrafts[`${i}-start`];
      const endRaw = cueTimeDrafts[`${i}-end`];
      if (startRaw !== undefined && (startRaw.trim() === "" || !Number.isFinite(Number(startRaw)))) {
        return `${i + 1}장면 시작 시점을 올바른 숫자로 입력해 주세요.`;
      }
      if (endRaw !== undefined && (endRaw.trim() === "" || !Number.isFinite(Number(endRaw)))) {
        return `${i + 1}장면 종료 시점을 올바른 숫자로 입력해 주세요.`;
      }
      const startVal =
        startRaw !== undefined ? +Number(startRaw).toFixed(1) : +c.startSec.toFixed(1);
      const endVal = endRaw !== undefined ? +Number(endRaw).toFixed(1) : +c.endSec.toFixed(1);
      if (
        DISALLOWED_SUBTITLE_CTRL_RE.test(c.text) ||
        DISALLOWED_SUBTITLE_CTRL_RE.test(c.sceneLabel ?? "") ||
        DISALLOWED_SUBTITLE_CTRL_RE.test(c.speaker ?? "")
      ) {
        return `${i + 1}장면 자막에 허용되지 않는 제어 문자가 포함되어 있습니다.`;
      }
      if ((c.speaker ?? "").trim().length > 30) {
        return `${i + 1}장면 화자 이름은 30자 이내로 입력해 주세요.`;
      }
      const trimmed = c.text.trim();
      const len = trimmed.length;
      const visibleText = trimmed.replace(/\{[^}]*\}|<[^>]*>/g, "").replace(/\\/g, "").trim();
      if (len === 0 || visibleText.length === 0) {
        return `${i + 1}장면 자막은 서식 태그 제외 1자 이상 입력해 주세요.`;
      }
      if (len > CUE_MAX_CHARS) {
        return `${i + 1}장면 자막은 최대 ${CUE_MAX_CHARS}자 이내로 입력해 주세요. (현재 ${len}자)`;
      }
      if (!Number.isFinite(startVal) || startVal < 0) {
        return `${i + 1}장면 시작 시점은 0초 이상이어야 합니다.`;
      }
      if (!Number.isFinite(endVal) || endVal < 0.1 || endVal <= startVal) {
        return `${i + 1}장면 종료 시점은 시작 시점보다 크고 0.1초 이상이어야 합니다.`;
      }
      if (startVal + 0.001 < prevEnd) {
        return `${i + 1}장면 시작 시점(${startVal}초)이 이전 장면 종료 시점(${prevEnd}초)과 겹칩니다.`;
      }
      if (endVal > req.durationSec + 0.6) {
        return `${i + 1}장면 종료 시점(${endVal}초)이 영상 길이(${req.durationSec}초)를 초과합니다.`;
      }
      prevEnd = endVal;
    }
    return null;
  }, [editedCues, cueTimeDrafts, req.durationSec]);

  const playerContainerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<HTMLTrackElement>(null);
  const commentTextareaRef = useRef<HTMLTextAreaElement>(null);
  const subtitlesTabRef = useRef<HTMLButtonElement>(null);
  const regenTabRef = useRef<HTMLButtonElement>(null);
  const planARadioRef = useRef<HTMLButtonElement>(null);
  const planBRadioRef = useRef<HTMLButtonElement>(null);
  const currentSecRef = useRef(0);
  const downloadingRef = useRef(false);
  const savingSubtitlesRef = useRef(false);
  const submittingReviewRef = useRef(false);
  const submittingRegenRef = useRef(false);
  const bypassPopstateRef = useRef(false);
  const guardPushedRef = useRef(false);
  const leavingPageRef = useRef(false);
  const [mediaDuration, setMediaDuration] = useState<{ url: string; sec: number } | null>(null);

  // 검수 대기열 (연속 처리를 위한 큐 — 열람 가능한 요청만 포함)
  const reviewQueue = useMemo(
    () =>
      requests.filter(
        (r) => r.status === "REVIEW_PENDING" && canViewRequest(r, currentUser, policy),
      ),
    [requests, currentUser, policy],
  );
  const queueIdx = reviewQueue.findIndex((r) => r.id === req.id);
  const prevQueueItem = queueIdx > 0 ? reviewQueue[queueIdx - 1] : null;
  const nextQueueItem =
    queueIdx >= 0 && queueIdx < reviewQueue.length - 1 ? reviewQueue[queueIdx + 1] : null;
  const fallbackNextQueueItem = reviewQueue.find((r) => r.id !== req.id) ?? null;

  const activeVersionObj =
    req.versions.find((v) => v.version === selectedVersion) ?? latestVersionObj;
  const resolvedVideoUrl = resolveMediaUrl(activeVersionObj?.videoUrl);
  const videoLoadFailed = Boolean(resolvedVideoUrl && videoLoadErrorUrl === resolvedVideoUrl);
  const useNativeVideo = Boolean(resolvedVideoUrl && !videoLoadFailed);
  const resolvedThumbUrl = resolveMediaUrl(activeVersionObj?.thumbnailUrl || req.thumbImageUrl);
  const hasRealVideoLoaded = Boolean(
    useNativeVideo &&
      resolvedVideoUrl &&
      mediaDuration?.url === resolvedVideoUrl &&
      Number.isFinite(mediaDuration.sec) &&
      mediaDuration.sec > 0,
  );
  const totalSec = hasRealVideoLoaded
    ? (mediaDuration as { url: string; sec: number }).sec
    : req.durationSec;

  const prevVersionObj = useMemo(() => {
    const idx = req.versions.findIndex((v) => v.version === selectedVersion);
    return idx > 0 ? req.versions[idx - 1] : null;
  }, [req.versions, selectedVersion]);

  const isLatestVersion = Boolean(latestVersionObj) && selectedVersion === latestVersionObj?.version;

  const seekTo = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(totalSec, +sec.toFixed(2)));
      currentSecRef.current = clamped;
      setCurrentSec(clamped);
      if (useNativeVideo && videoRef.current && videoRef.current.readyState > 0) {
        try {
          videoRef.current.currentTime = clamped;
        } catch {
          // ignore WebKit InvalidStateError before metadata loaded
        }
      }
    },
    [totalSec, useNativeVideo],
  );

  // Pure state update (React 19 StrictMode safe — no side effects inside state updater)
  const togglePlay = useCallback(() => {
    const next = !playing;
    setPlaying(next);
    if (!useNativeVideo) {
      if (next && !muted) {
        const v = TTS_VOICES.find((x) => x.code === req.ttsVoice) ?? TTS_VOICES[0];
        playVoicePreview(v.code, v.name);
      } else {
        stopVoicePreview();
      }
    } else if (videoRef.current) {
      if (next) {
        videoRef.current.muted = muted;
        videoRef.current.playbackRate = playbackRate;
        videoRef.current.play().catch((err: unknown) => {
          const errName = err instanceof Error ? err.name : "";
          if ((videoRef.current?.error || errName === "NotSupportedError") && resolvedVideoUrl) {
            setVideoLoadErrorUrl(resolvedVideoUrl);
            setPlaying(false);
          } else if (errName !== "AbortError") {
            setPlaying(false);
          }
        });
      } else {
        videoRef.current.pause();
      }
    }
  }, [playing, useNativeVideo, resolvedVideoUrl, muted, playbackRate, req.ttsVoice]);

  const [trackedVideoUrl, setTrackedVideoUrl] = useState<string | null>(resolvedVideoUrl);
  if (trackedVideoUrl !== resolvedVideoUrl) {
    setTrackedVideoUrl(resolvedVideoUrl);
    setCurrentSec(0);
    setPlaying(false);
  }

  // 영상 소스 변경(버전 전환·자막 재합성·새로고침) 시 외부 미디어 재생 상태·위치 초기화
  useEffect(() => {
    currentSecRef.current = 0;
    stopVoicePreview();
    if (videoRef.current) {
      videoRef.current.pause();
      try {
        videoRef.current.currentTime = 0;
      } catch {
        // ignore before metadata loaded
      }
    }
  }, [resolvedVideoUrl]);

  // 재생 타이머 (실제 <video> 미지원/Stub 디코드 실패 시 배속 반영 시뮬레이션 + 오디오 연동)
  useEffect(() => {
    if (!playing) {
      if (videoRef.current && useNativeVideo && !videoRef.current.paused) {
        videoRef.current.pause();
      }
      return;
    }
    if (videoRef.current && useNativeVideo) {
      videoRef.current.playbackRate = playbackRate;
      videoRef.current.muted = muted;
      return;
    }
    const tickMs = 200;
    const t = window.setInterval(() => {
      const next = +(currentSecRef.current + (tickMs / 1000) * playbackRate).toFixed(2);
      if (next >= totalSec) {
        currentSecRef.current = 0;
        setCurrentSec(0);
        setPlaying(false);
        stopVoicePreview();
        return;
      }
      currentSecRef.current = next;
      setCurrentSec(next);
    }, tickMs);
    return () => window.clearInterval(t);
  }, [playing, playbackRate, muted, totalSec, useNativeVideo, resolvedVideoUrl]);

  useEffect(() => {
    return () => stopVoicePreview();
  }, []);

  // 키보드 단축키: Space (togglePlay), ←/→ (2초 이동 — 브라우저 조합키 Alt/Ctrl/Meta 및 입력 요소는 항상 통과)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.isContentEditable) return;
      const tag = target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        return;
      }
      if (
        target.closest(
          '[role="combobox"], [role="listbox"], [role="menuitem"], [role="dialog"], [role="alertdialog"]',
        )
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
        return;
      }

      const inPlayerControls = Boolean(playerContainerRef.current?.contains(target));

      if (e.code === "Space") {
        if (
          tag === "BUTTON" ||
          tag === "A" ||
          tag === "SUMMARY" ||
          Boolean(
            target.closest(
              'button, a, summary, [role="button"], [role="link"], [role="tab"], [role="radio"], [role="switch"]',
            ),
          )
        ) {
          return;
        }
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft") {
        if ((tag === "BUTTON" || tag === "A") && !inPlayerControls) return;
        e.preventDefault();
        seekTo(currentSecRef.current - 2);
      } else if (e.key === "ArrowRight") {
        if ((tag === "BUTTON" || tag === "A") && !inPlayerControls) return;
        e.preventDefault();
        seekTo(currentSecRef.current + 2);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [seekTo, togglePlay]);

  const navigateAwayCleanly = useCallback(
    (href: string) => {
      leavingPageRef.current = true;
      const hasSentinel =
        guardPushedRef.current || Boolean(window.history.state?.cnsuReviewGuard);
      guardPushedRef.current = false;
      bypassPopstateRef.current = true;
      // 가드 센티넬 엔트리가 쌓여 있으면 replace로 덮어써 뒤로가기 중복 항목을 남기지 않음
      if (hasSentinel) {
        router.replace(href);
      } else {
        router.push(href);
      }
    },
    [router],
  );

  // 미저장 자막 보호: beforeunload + 전역 링크 클릭 + 프로그래밍 이동 + 브라우저 뒤로가기(popstate)
  useEffect(() => {
    if (!cuesDirty) {
      // 동일 화면에서 자막을 반영·되돌려 clean 상태로 복귀한 경우 히스토리 센티넬을 즉시 정리해 뒤로가기 1회 이탈 보장
      if (!leavingPageRef.current && guardPushedRef.current) {
        guardPushedRef.current = false;
        if (window.history.state?.cnsuReviewGuard) {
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
    // popstate 가드용 센티넬 엔트리 1회 등록 (Next.js App Router history.state 보존 — v2.25)
    if (!guardPushedRef.current && !window.history.state?.cnsuReviewGuard) {
      window.history.pushState(
        { ...(window.history.state ?? {}), cnsuReviewGuard: true },
        "",
        window.location.href,
      );
    }
    guardPushedRef.current = true;
    const onPopState = () => {
      if (bypassPopstateRef.current) return;
      window.history.pushState(
        { ...(window.history.state ?? {}), cnsuReviewGuard: true },
        "",
        window.location.href,
      );
      guardPushedRef.current = true;
      setPendingAction({ type: "back" });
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
  }, [cuesDirty, pathname]);

  const canReview =
    hasRolePermission(currentUser?.role, "reviewVideo", policy) &&
    req.status === "REVIEW_PENDING";
  const canPerformReviewActions = canReview && isLatestVersion;
  const isSelfOwnRequest = Boolean(
    currentUser && currentUser.role !== "ADMIN" && currentUser.id === req.requesterId,
  );
  const canEditThis = canEditRequest(req, currentUser, policy);
  const canCreateRequest = hasRolePermission(currentUser?.role, "createRequest", policy);
  const hasMp4DownloadPermission = hasRolePermission(currentUser?.role, "downloadMp4", policy);
  const isDownloadableStatus =
    req.status === "REVIEW_PENDING" ||
    req.status === "PUBLISH_PENDING" ||
    req.status === "PUBLISH_SCHEDULED" ||
    req.status === "PUBLISHED";
  const canDownloadMp4 = isDownloadableStatus && hasMp4DownloadPermission;

  const activeCues = useMemo(
    () => (isLatestVersion ? editedCues : (activeVersionObj?.cues ?? [])),
    [isLatestVersion, editedCues, activeVersionObj],
  );

  // 자막 사이 무음 구간에서도 1장면으로 역행하지 않고 직전 시작 장면을 유지 (v2.25)
  const activeCueIdx = useMemo(() => {
    if (activeCues.length === 0) return 0;
    for (let i = activeCues.length - 1; i >= 0; i--) {
      if (currentSec >= activeCues[i].startSec) return i;
    }
    return 0;
  }, [activeCues, currentSec]);

  const activeCue = activeCues[activeCueIdx] ?? activeCues[0];
  const remainingBudget = Math.max(0, +(policy.costLimitUsd - req.totalCostUsd).toFixed(2));
  const currentTimecode = formatDurationTimecode(currentSec);

  // CSP media-src 호환 WebVTT Blob URL 연결 (data: URI 차단, 이중 자막 방지를 위해 기본 트랙은 hidden 유지)
  useEffect(() => {
    const trackEl = trackRef.current;
    if (!trackEl || !useNativeVideo) return;
    const blob = new Blob([buildWebVttText(activeCues)], { type: "text/vtt;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    trackEl.src = url;
    if (trackEl.track) {
      trackEl.track.mode = "hidden";
    }
    return () => {
      trackEl.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [activeCues, useNativeVideo]);

  // 단어 Diff 결과 메모이제이션 (재생 틱마다 재계산 방지)
  const cueDiffs = useMemo(
    () =>
      activeCues.map((c, idx) => {
        const prevText = prevVersionObj?.cues[idx]?.text;
        if (!prevText || prevText === c.text) return null;
        const segments = diffWords(prevText, c.text);
        return {
          prevText,
          segments,
          useTwoLine: shouldUseTwoLineDiff(segments),
        };
      }),
    [activeCues, prevVersionObj],
  );

  const applyVersionSwitch = (version: number) => {
    if (version === selectedVersion) return;
    stopVoicePreview();
    if (videoRef.current) {
      videoRef.current.pause();
      if (videoRef.current.readyState > 0) {
        try {
          videoRef.current.currentTime = 0;
        } catch {
          // ignore before metadata loaded
        }
      }
    }
    currentSecRef.current = 0;
    setSelectedVersion(version);
    setCurrentSec(0);
    setPlaying(false);
    setCueTimeDrafts({});
    if (version !== latestVersionNum) {
      setActivePanel("none");
    }
  };

  const handleVersionSwitch = (version: number) => {
    if (savingSubtitlesRef.current || submittingReviewRef.current || submittingRegenRef.current) {
      return;
    }
    if (version === selectedVersion) return;
    if (cuesDirty) {
      setPendingAction({ type: "version", version });
      return;
    }
    applyVersionSwitch(version);
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (nextMuted) {
      stopVoicePreview();
    } else if (playing && !useNativeVideo) {
      const v = TTS_VOICES.find((x) => x.code === req.ttsVoice) ?? TTS_VOICES[0];
      playVoicePreview(v.code, v.name);
    }
    if (useNativeVideo && videoRef.current) videoRef.current.muted = nextMuted;
  };

  const handleFullscreen = () => {
    const el = playerContainerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (typeof el.requestFullscreen === "function") {
      el.requestFullscreen().catch(() => {
        const iosVideo = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
        if (typeof iosVideo?.webkitEnterFullscreen === "function") {
          try {
            iosVideo.webkitEnterFullscreen();
          } catch {
            // ignore
          }
        }
      });
    } else {
      const iosVideo = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
      if (typeof iosVideo?.webkitEnterFullscreen === "function") {
        try {
          iosVideo.webkitEnterFullscreen();
        } catch {
          // ignore
        }
      }
    }
  };

  const handleReloadVideo = async () => {
    if (reloadingMedia) return;
    setReloadingMedia(true);
    try {
      await refreshRequest(req.id, undefined, { throwOnError: true });
      setVideoLoadErrorUrl(null);
      setThumbLoadErrorUrl(null);
      setMediaDuration(null);
    } catch {
      showToast("영상 주소를 다시 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.", {
        type: "error",
      });
    } finally {
      setReloadingMedia(false);
    }
  };

  const handleInsertTimestamp = () => {
    const tag = `[${currentTimecode}] `;
    setComment((prev) => {
      const next = !prev.trim()
        ? tag
        : prev.endsWith(" ") || prev.endsWith("\n")
          ? `${prev}${tag}`
          : `${prev}\n${tag}`;
      return next.slice(0, 2000);
    });
    window.requestAnimationFrame(() => {
      commentTextareaRef.current?.focus();
    });
  };

  const resetLeavingGuard = useCallback((popSentinelIfPresent = false) => {
    leavingPageRef.current = false;
    if (
      popSentinelIfPresent &&
      guardPushedRef.current &&
      typeof window !== "undefined" &&
      window.history.state?.cnsuReviewGuard
    ) {
      guardPushedRef.current = false;
      bypassPopstateRef.current = true;
      window.history.back();
      window.setTimeout(() => {
        bypassPopstateRef.current = false;
      }, 100);
      return;
    }
    bypassPopstateRef.current = false;
  }, []);

  const executeApprove = async () => {
    if (
      submittingReviewRef.current ||
      savingSubtitlesRef.current ||
      submittingRegenRef.current ||
      !canPerformReviewActions ||
      isSelfOwnRequest
    ) {
      resetLeavingGuard(true);
      return;
    }
    submittingReviewRef.current = true;
    setSubmittingReview(true);
    try {
      const ok = await submitReview(req.id, "APPROVED", undefined, comment.trim().slice(0, 2000));
      if (!ok) {
        resetLeavingGuard(true);
        return;
      }
      if (currentUser?.role === "ADMIN") {
        navigateAwayCleanly("/publications");
      } else if (fallbackNextQueueItem) {
        navigateAwayCleanly(`/requests/${fallbackNextQueueItem.id}/review`);
      } else {
        navigateAwayCleanly("/requests?status=REVIEW_PENDING");
      }
    } finally {
      submittingReviewRef.current = false;
      setSubmittingReview(false);
    }
  };

  const handleApproveClick = () => {
    if (savingSubtitlesRef.current || submittingReviewRef.current || submittingRegenRef.current) {
      return;
    }
    if (isSelfOwnRequest) {
      showToast("본인이 작성한 영상은 직접 승인할 수 없습니다.", { type: "warning" });
      return;
    }
    if (!canPerformReviewActions) {
      showToast(`최신 버전(v${latestVersionNum})에서만 승인할 수 있습니다.`, { type: "warning" });
      return;
    }
    if (cuesDirty) {
      setPendingAction({ type: "approve" });
      return;
    }
    setApproveConfirmOpen(true);
  };

  const safeNavigate = (href: string) => {
    if (cuesDirty) {
      setPendingAction({ type: "navigate", href });
      return;
    }
    router.push(href);
  };

  const executeReject = async () => {
    if (
      submittingReviewRef.current ||
      savingSubtitlesRef.current ||
      submittingRegenRef.current ||
      !canPerformReviewActions
    ) {
      resetLeavingGuard(true);
      return;
    }
    if (!reasonCode) {
      setRejectError("반려 사유를 선택해 주세요.");
      resetLeavingGuard(true);
      return;
    }
    if (comment.trim().length < 4) {
      setRejectError("요청자가 수정할 내용을 알 수 있도록 검수 의견을 4자 이상 입력해 주세요.");
      commentTextareaRef.current?.focus();
      resetLeavingGuard(true);
      return;
    }
    setRejectError(null);
    submittingReviewRef.current = true;
    setSubmittingReview(true);
    try {
      const ok = await submitReview(req.id, "REJECTED", reasonCode, comment.trim().slice(0, 2000));
      if (!ok) {
        resetLeavingGuard(true);
        return;
      }
      setActivePanel("none");
      if (
        hasRolePermission(currentUser?.role, "reviewVideo", policy) &&
        currentUser?.role !== "ADMIN" &&
        fallbackNextQueueItem
      ) {
        navigateAwayCleanly(`/requests/${fallbackNextQueueItem.id}/review`);
      } else {
        navigateAwayCleanly("/requests");
      }
    } finally {
      submittingReviewRef.current = false;
      setSubmittingReview(false);
    }
  };

  const handleRejectClick = () => {
    if (savingSubtitlesRef.current || submittingReviewRef.current || submittingRegenRef.current) {
      return;
    }
    if (!canPerformReviewActions) return;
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
    if (cuesDirty) {
      setPendingAction({ type: "reject" });
      return;
    }
    void executeReject();
  };

  const executeRegen = async (
    target: "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE",
    sceneNos?: number[],
    cutPromptsArg?: Record<number, string>,
    revisionOptions?: { revisionPrompt?: string; keepProtagonist?: boolean },
  ) => {
    if (
      submittingRegenRef.current ||
      savingSubtitlesRef.current ||
      submittingReviewRef.current ||
      !canPerformReviewActions
    ) {
      resetLeavingGuard(true);
      return;
    }
    submittingRegenRef.current = true;
    setSubmittingRegen(true);
    try {
      const res = await requestPartialRegen(
        req.id,
        target,
        comment,
        sceneNos,
        cutPromptsArg,
        revisionOptions,
      );
      if (!res.ok) {
        resetLeavingGuard(true);
        return;
      }
      setActivePanel("none");
      navigateAwayCleanly(`/requests/${req.id}/progress`);
    } finally {
      submittingRegenRef.current = false;
      setSubmittingRegen(false);
    }
  };

  const requestRegenWithGuard = async (
    target: "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE",
    sceneNos?: number[],
    cutPromptsArg?: Record<number, string>,
    revisionOptions?: { revisionPrompt?: string; keepProtagonist?: boolean },
  ) => {
    if (savingSubtitlesRef.current || submittingReviewRef.current || submittingRegenRef.current) {
      return;
    }
    if (cuesDirty) {
      setPendingAction({
        type: "regen",
        target,
        sceneNos,
        cutPrompts: cutPromptsArg,
        revisionOptions,
      });
      return;
    }
    await executeRegen(target, sceneNos, cutPromptsArg, revisionOptions);
  };

  const selectedProposalObj = useMemo(
    () =>
      req.proposals.find((p) => p.id === req.selectedProposalId) ?? req.proposals[0] ?? null,
    [req.proposals, req.selectedProposalId],
  );

  const handleOpenCurrentCutRevision = () => {
    if (!canPerformReviewActions) return;
    const cutNo = activeCueIdx + 1;
    setRejectError(null);
    setActivePanel("regen");
    setRightTab("regen");
    setRegenPlan("planA");
    setSelectedCutNos((prev) =>
      prev.includes(cutNo) ? prev : [...prev, cutNo].sort((a, b) => a - b),
    );
    window.requestAnimationFrame(() => {
      document.getElementById(`cut-prompt-input-${cutNo}`)?.focus();
    });
  };

  const handleSaveSubtitles = async (autoAlignTiming = false) => {
    if (
      savingSubtitlesRef.current ||
      submittingReviewRef.current ||
      submittingRegenRef.current ||
      subtitleValidationError
    ) {
      return;
    }
    savingSubtitlesRef.current = true;
    setSavingSubtitles(true);
    try {
      const normalized = editedCues.map((c) => {
        const sp = (c.speaker ?? "").trim();
        return {
          ...c,
          text: c.text.trim(),
          speaker: sp ? sp : null,
        };
      });
      const ok = await updateSubtitlesLightweight(req.id, latestVersionNum, normalized, {
        subtitleStyle: effectiveSubtitleStyle,
        autoAlignTiming,
        includeEndingCard: effectiveEndingCard,
      });
      if (ok) {
        setDraftCues(null);
        setCueTimeDrafts({});
        setDraftSubtitleStyle(null);
        setDraftEndingCard(null);
      }
    } finally {
      savingSubtitlesRef.current = false;
      setSavingSubtitles(false);
    }
  };

  const handleDownload = async () => {
    if (downloadingRef.current) return;
    downloadingRef.current = true;
    setDownloading(true);
    try {
      let resolvedUrl = resolveMediaUrl(activeVersionObj?.videoUrl);
      if (!isMockMode) {
        const linkRes = await resolveVideoDownloadUrl(req.id, selectedVersion);
        if (!linkRes.ok) {
          showToast(linkRes.error, { type: "error" });
          return;
        }
        resolvedUrl = resolveMediaUrl(linkRes.downloadUrl) ?? resolvedUrl;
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
      showToast(`‘${res.filename}’ (${res.format}) 다운로드를 시작했습니다.`, { type: "success" });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "영상 다운로드에 실패했습니다.", {
        type: "error",
      });
    } finally {
      downloadingRef.current = false;
      setDownloading(false);
    }
  };

  const resCode: VideoResolution = activeVersionObj?.resolution ?? req.resolution ?? "720p";
  const aspectCode = req.aspectRatio ?? "16:9";
  const bgmLabel =
    BGM_PRESETS.find((b) => b.code === (req.bgmPreset ?? "campus_bright"))?.label ??
    "밝은 캠퍼스 팝";
  const anyReviewActionBusy = savingSubtitles || submittingReview || submittingRegen;
  const exceedsCostLimit = (addUsd: number) =>
    addUsd > 0 &&
    Math.round(req.totalCostUsd * 100) + Math.round(addUsd * 100) >
      Math.round(policy.costLimitUsd * 100);
  const totalCutCount = activeCues.length || getCutCountForDuration(req.durationSec);
  const selectedCutsCost = calcVideoClipsCostUsd(selectedCutNos.length * VIDEO_CUT_SEC, resCode);
  const selectedCutsOverBudget = exceedsCostLimit(selectedCutsCost);
  const videoRegenCost = calcVideoClipsCostUsd(req.durationSec, resCode);
  const videoRegenOverBudget = exceedsCostLimit(videoRegenCost);
  const regenOptions = [
    { key: "SUBTITLE" as const, label: "수정된 자막만 다시 입히기 (추가 비용 없음)", cost: 0 },
    { key: "TTS" as const, label: "한국어 음성 · 자막 다시 만들기 (추가 비용 없음)", cost: 0 },
    {
      key: "CLIPS" as const,
      label: `전체 ${totalCutCount}개 장면 모두 다시 만들기 (${resCode})`,
      cost: videoRegenCost,
    },
    {
      key: "SCRIPT" as const,
      label: "대본부터 처음부터 다시 만들기",
      cost: +(videoRegenCost + 0.01).toFixed(2),
    },
  ];
  const showWatermarkOverlay = policy.enforceAiWatermark || req.showAiWatermark;
  const latestRevisionNote = prevVersionObj
    ? req.reviews.find((rv) => rv.version === prevVersionObj.version)
    : undefined;
  const changedCueCount = cueDiffs.filter(Boolean).length;
  const revisionCutMatch = latestRevisionNote?.comment?.match(/(\d+)\s*(?:장면|컷|번)/);
  const highlightedCutNo = revisionCutMatch ? Number(revisionCutMatch[1]) : null;
  const highlightedCue =
    highlightedCutNo && activeCues[highlightedCutNo - 1]
      ? activeCues[highlightedCutNo - 1]
      : null;
  const publishedRecord = publications.find(
    (p) => p.requestId === req.id && p.status === "PUBLISHED",
  );

  return (
    <div className="space-y-5">
      {/* Review Queue Continuous Navigation Bar */}
      {hasRolePermission(currentUser?.role, "reviewVideo", policy) &&
        reviewQueue.length > 0 && (
          <div className="flex flex-col gap-2.5 rounded-xl border hairline bg-white px-4 py-2.5 text-[13px] shadow-2xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-2.5">
              <span className="shrink-0 font-bold text-[#0F3D75]">
                검수 대기열{" "}
                <span className="tnum">
                  ({queueIdx >= 0 ? `${queueIdx + 1} / ${reviewQueue.length}` : `총 ${reviewQueue.length}건`})
                </span>
              </span>
              <Select
                aria-label="검수 대기 영상 선택"
                compact
                wrapperClassName="w-full min-w-0 sm:w-80 lg:w-[420px]"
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

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={!prevQueueItem}
                onClick={() => prevQueueItem && safeNavigate(`/requests/${prevQueueItem.id}/review`)}
                className="inline-flex min-h-11 sm:h-8 sm:min-h-0 cursor-pointer items-center gap-1 rounded-lg border hairline-strong bg-white px-2.5 font-semibold hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                이전 건
              </button>
              <button
                type="button"
                disabled={!nextQueueItem && !fallbackNextQueueItem}
                onClick={() => {
                  const target = nextQueueItem ?? fallbackNextQueueItem;
                  if (target) safeNavigate(`/requests/${target.id}/review`);
                }}
                className="inline-flex min-h-11 sm:h-8 sm:min-h-0 cursor-pointer items-center gap-1 rounded-lg border hairline-strong bg-white px-2.5 font-semibold hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-40"
              >
                다음 건
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

      {/* Compact Header — 1 Primary CTA 원칙(상단 중복 승인 버튼 제거, 메타·비용 통합) */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <div className="flex items-center gap-2 text-[0.8125rem] text-[#475569]">
            <Link href="/requests" className="hover:text-[#0F172A] hover:underline">
              ← 제작 현황
            </Link>
            <span aria-hidden="true">/</span>
            <span className="tnum">#{req.id}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-[#0F172A] sm:text-2xl">
              {req.title}
            </h1>
            <StatusBadge status={req.status} />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569]">
            <span className="tnum rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-[#334155]">
              {resCode} · {req.durationSec}초 · {aspectCode === "9:16" ? "세로형" : "가로형"}
            </span>
            {showWatermarkOverlay && (
              <span className="rounded-md bg-sky-50 px-2 py-0.5 font-semibold text-[#0F3D75]">
                AI 고지 포함
              </span>
            )}
            <span
              className={`rounded-md px-2 py-0.5 font-semibold ${
                effectiveEndingCard
                  ? "bg-emerald-50 text-[#157347]"
                  : "bg-slate-100 text-[#475569]"
              }`}
            >
              {effectiveEndingCard ? "공식 엔딩카드 포함" : "엔딩카드 미포함"}
            </span>
            <span className="tnum">
              제작 비용 <strong className="text-[#0F172A]">{formatKrwApprox(req.totalCostUsd)}</strong>{" "}
              <span className="text-[#64748B]">
                (1건 한도 {formatKrwApprox(policy.costLimitUsd)} 중 사용)
              </span>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          {req.versions.length >= 2 && (
            <div
              role="group"
              aria-label="영상 버전 선택"
              className="inline-flex flex-wrap gap-1 rounded-lg bg-[#EEF2F6] p-1 text-xs"
            >
              {req.versions.map((v) => {
                const isLatest = v.version === latestVersionObj?.version;
                const active = selectedVersion === v.version;
                return (
                  <button
                    key={v.version}
                    type="button"
                    disabled={anyReviewActionBusy}
                    aria-pressed={active}
                    onClick={() => handleVersionSwitch(v.version)}
                    className={`tnum inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center whitespace-nowrap rounded-md px-2.5 py-2 sm:py-1 font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                      active
                        ? "bg-white text-[#0F172A] shadow-xs"
                        : "text-[#475569] hover:text-[#0F172A]"
                    }`}
                  >
                    {v.version}차본 (v{v.version})
                    {isLatest ? " · 현재" : ""}
                  </button>
                );
              })}
            </div>
          )}
          {canDownloadMp4 && (
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownload}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3.5 text-xs font-semibold text-[#0F172A] hover:bg-[#EEF2F6] disabled:opacity-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {downloading ? "준비 중…" : "영상 저장"}
            </button>
          )}
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Sticky Dark Cinema Player */}
        <div className="space-y-4 lg:sticky lg:top-20 lg:col-span-7 lg:self-start">
          <div
            ref={playerContainerRef}
            data-surface="dark"
            role="region"
            aria-label="영상 미리보기 플레이어"
            className="group/player overflow-hidden rounded-2xl border border-slate-900/15 bg-[#0B0F17] text-white shadow-lg [&:fullscreen]:flex [&:fullscreen]:h-full [&:fullscreen]:w-full [&:fullscreen]:flex-col [&:fullscreen]:justify-between [&:fullscreen]:rounded-none [&:fullscreen]:border-0"
          >
            {/* Video Stage Well */}
            <div className="relative flex w-full items-center justify-center bg-[#070A10] group-[:fullscreen]/player:min-h-0 group-[:fullscreen]/player:flex-1">
              <div
                className={`relative overflow-hidden ${
                  aspectCode === "9:16"
                    ? "mx-auto aspect-[9/16] h-[440px] max-h-[60vh] w-auto sm:h-[490px] group-[:fullscreen]/player:h-full group-[:fullscreen]/player:max-h-full"
                    : "aspect-video w-full group-[:fullscreen]/player:h-full group-[:fullscreen]/player:w-full"
                }`}
                style={{
                  background: `linear-gradient(135deg, ${req.thumbColor} 0%, #0A0F18 75%)`,
                }}
              >
                {useNativeVideo && resolvedVideoUrl ? (
                  <video
                    ref={videoRef}
                    src={resolvedVideoUrl}
                    poster={
                      resolvedThumbUrl && thumbLoadErrorUrl !== resolvedThumbUrl
                        ? resolvedThumbUrl
                        : undefined
                    }
                    muted={muted}
                    aria-label={`${req.title} 검수 영상`}
                    playsInline
                    preload="metadata"
                    onLoadedMetadata={(e) => {
                      e.currentTarget.muted = muted;
                      e.currentTarget.playbackRate = playbackRate;
                      const dur = e.currentTarget.duration;
                      if (Number.isFinite(dur) && dur > 0) {
                        setMediaDuration({ url: resolvedVideoUrl, sec: +dur.toFixed(1) });
                      }
                    }}
                    onPlay={() => setPlaying(true)}
                    onPause={() => setPlaying(false)}
                    onTimeUpdate={(e) => {
                      currentSecRef.current = e.currentTarget.currentTime;
                      setCurrentSec(e.currentTarget.currentTime);
                    }}
                    onError={() => {
                      setPlaying(false);
                      setMediaDuration(null);
                      setVideoLoadErrorUrl(resolvedVideoUrl);
                    }}
                    onEnded={() => setPlaying(false)}
                    className="absolute inset-0 h-full w-full object-cover group-[:fullscreen]/player:object-contain"
                  >
                    <track
                      ref={trackRef}
                      kind="captions"
                      srcLang="ko"
                      label="한국어 자막"
                    />
                  </video>
                ) : (
                  resolvedThumbUrl &&
                  thumbLoadErrorUrl !== resolvedThumbUrl && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={resolvedThumbUrl}
                      alt=""
                      aria-hidden="true"
                      onError={() => setThumbLoadErrorUrl(resolvedThumbUrl)}
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  )
                )}

                <div
                  className={`pointer-events-none relative z-10 flex h-full w-full flex-col justify-between p-3 sm:p-5 ${
                    hasRealVideoLoaded
                      ? ""
                      : "bg-gradient-to-t from-black/75 via-black/15 to-black/35"
                  }`}
                >
                  <div
                    className={
                      aspectCode === "9:16"
                        ? "flex flex-col items-stretch gap-1.5 text-xs"
                        : `flex flex-wrap items-start gap-2 text-xs ${
                            !isLatestVersion || videoLoadFailed ? "justify-between" : "justify-end"
                          }`
                    }
                  >
                    {(!isLatestVersion || videoLoadFailed) && (
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        {!isLatestVersion && (
                          <span className="shrink-0 rounded-md bg-[#B45309] px-2 py-0.5 font-semibold text-white">
                            이전 버전 ({selectedVersion}차본 · v{selectedVersion})
                          </span>
                        )}
                        {videoLoadFailed && (
                          <span className="shrink-0 rounded-md bg-black/70 px-2 py-0.5 font-medium text-white/90 ring-1 ring-white/20">
                            미리보기 재생 모드
                          </span>
                        )}
                      </div>
                    )}
                    {/* 실합성 MP4는 FFmpeg가 AI 기본법 워터마크를 이미 소각하므로 스텁/폴백 모드에서만 HTML 오버레이 표시 */}
                    {showWatermarkOverlay && !useNativeVideo && (
                      <span
                        className={
                          aspectCode === "9:16"
                            ? "self-end max-w-full break-keep rounded-md bg-black/70 px-2 py-0.5 text-right text-xs font-medium leading-tight text-white ring-1 ring-white/25 backdrop-blur-xs"
                            : "min-w-0 max-w-[85%] break-keep rounded-md bg-black/70 px-2 py-0.5 text-right text-xs font-medium leading-tight text-white ring-1 ring-white/25 backdrop-blur-xs sm:max-w-none"
                        }
                      >
                        {policy.aiWatermarkText || "AI 생성 영상"}
                      </span>
                    )}
                  </div>

                  {/* 폴백 모드(실합성 MP4 미로드)일 때만 영상 내부에 실제 스타일 색상 반영 자막 표시 (이중 겹침 원천 차단) */}
                  {!hasRealVideoLoaded && effectiveSubtitleStyle !== "none" && activeCue?.text && (
                    <div className="text-center">
                      <span
                        className={`inline-block max-w-[94%] rounded-md px-3.5 py-1.5 font-semibold leading-snug shadow-sm ${
                          effectiveSubtitleStyle === "highlight_yellow"
                            ? "bg-[#FACC15] font-bold text-[#111827]"
                            : effectiveSubtitleStyle === "navy_bar"
                              ? "bg-[#0F3D75]/92 text-white ring-1 ring-white/25"
                              : "bg-black/82 text-white"
                        } ${aspectCode === "9:16" ? "text-xs sm:text-sm" : "text-sm sm:px-4 sm:py-2 sm:text-base"}`}
                      >
                        {activeCue.text}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {videoLoadFailed && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-amber-950/70 px-4 py-2 text-xs text-amber-100">
                <span>영상 스트림을 불러오지 못해 미리보기 모드로 표시 중입니다.</span>
                <button
                  type="button"
                  disabled={reloadingMedia}
                  onClick={() => void handleReloadVideo()}
                  className="inline-flex min-h-11 sm:h-8 sm:min-h-0 cursor-pointer items-center gap-1 rounded-md bg-white/15 px-2.5 font-semibold text-white hover:bg-white/25 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  {reloadingMedia ? "불러오는 중…" : "영상 다시 불러오기"}
                </button>
              </div>
            )}

            {/* 실영상 자막·스타일 변경 시 이중 자막 겹침 대신 프레임 하단 전용 미리보기 배너로 명확히 안내 */}
            {hasRealVideoLoaded && isLatestVersion && cuesDirty && (
              <div className="border-t border-white/10 bg-[#111827] px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <span className="mr-2 inline-block rounded bg-amber-400/20 px-1.5 py-0.5 font-semibold text-amber-200">
                      변경 미리보기
                    </span>
                    {effectiveSubtitleStyle === "none" ? (
                      <span className="font-semibold text-white">
                        자막 제거 예정 ([변경사항 무료 적용] 버튼을 누르면 자막 없는 새 영상으로 교체됩니다)
                      </span>
                    ) : (
                      <span
                        className={`font-semibold ${
                          effectiveSubtitleStyle === "highlight_yellow"
                            ? "rounded bg-[#FACC15] px-2 py-0.5 font-bold text-[#111827]"
                            : effectiveSubtitleStyle === "navy_bar"
                              ? "rounded bg-[#0F3D75] px-2 py-0.5 text-white"
                              : "text-white"
                        }`}
                      >
                        {activeCue?.text ?? ""}
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 text-slate-300">
                    무료 적용 시 기존 자막 교체
                  </span>
                </div>
              </div>
            )}

            {/* External Bottom Control Deck */}
            <div className="space-y-2 border-t border-white/10 bg-[#0B0F17] px-4 py-3 sm:px-5">
              {/* Dynamic 5s Cut Progress Segments (24px+ touch target) */}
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
                    onClick={() => seekTo(c.startSec)}
                    title={c.sceneLabel}
                    aria-label={`${idx + 1}장면 ${formatDurationTimecode(c.startSec)}~${formatDurationTimecode(c.endSec)} 구간으로 이동`}
                    className="group flex min-h-11 sm:min-h-0 cursor-pointer items-center py-4 sm:py-2"
                  >
                    <span
                      className="block h-2 w-full rounded-xs transition group-hover:opacity-90"
                      style={{
                        backgroundColor:
                          idx === activeCueIdx
                            ? "#38BDF8"
                            : idx < activeCueIdx
                              ? "rgba(255,255,255,0.72)"
                              : "rgba(255,255,255,0.45)",
                      }}
                    />
                  </button>
                ))}
              </div>

              <input
                type="range"
                aria-label="영상 재생 위치 조절"
                min={0}
                max={totalSec}
                step={0.1}
                value={currentSec}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="h-2 w-full cursor-pointer accent-sky-400 sm:h-1.5"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[13px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-white/16 px-3.5 font-medium text-white hover:bg-white/26 sm:h-9 sm:px-3"
                  >
                    {playing ? (
                      <Pause className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Play className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{playing ? "일시정지" : "재생"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (videoRef.current) videoRef.current.pause();
                      setPlaying(false);
                      stopVoicePreview();
                      seekTo(0);
                    }}
                    aria-label="처음으로"
                    className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 sm:h-9 sm:w-9"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={muted ? "음소거 해제" : "음소거"}
                    className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 sm:h-9 sm:w-9"
                  >
                    {muted ? (
                      <VolumeX className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Volume2 className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next =
                        PLAYBACK_RATES[
                          (PLAYBACK_RATES.indexOf(playbackRate) + 1) % PLAYBACK_RATES.length
                        ];
                      setPlaybackRate(next);
                      if (videoRef.current) videoRef.current.playbackRate = next;
                    }}
                    aria-label={`재생 속도 변경 (현재 ${playbackRate}배속)`}
                    className="tnum h-11 cursor-pointer rounded-lg bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20 sm:h-9 sm:px-2.5"
                  >
                    {playbackRate}배속
                  </button>
                  <button
                    type="button"
                    onClick={handleFullscreen}
                    aria-label="전체 화면"
                    className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 sm:h-9 sm:w-9"
                  >
                    <Maximize2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span className="tnum ml-1 text-xs font-medium text-white/85">
                    {formatPreciseTimecode(currentSec)} / {formatPreciseTimecode(totalSec)}
                  </span>
                </div>
                <span className="hidden text-xs text-white/75 sm:inline">
                  스페이스바 재생 · 방향키 2초 이동
                </span>
              </div>
            </div>
          </div>

          {/* v2.20 버전 변경 요약 카드 (v1 → v2 전환 시 무엇이 바뀌었는지 1초 파악) */}
          {req.versions.length >= 2 && prevVersionObj && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-[#065F46]">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="font-bold">
                  {prevVersionObj.version}차본(v{prevVersionObj.version}) → {selectedVersion}차본(v
                  {selectedVersion}) 변경 요약
                  {changedCueCount > 0 ? ` · 자막 ${changedCueCount}개 장면 변경` : " · 영상 장면 수정 반영"}
                </div>
                {latestRevisionNote?.comment && (
                  <p className="whitespace-pre-line break-words text-[#065F46]/90">
                    {latestRevisionNote.comment}
                  </p>
                )}
              </div>
              {highlightedCue && (
                <button
                  type="button"
                  onClick={() => seekTo(highlightedCue.startSec)}
                  className="shrink-0 cursor-pointer rounded-lg bg-white px-3 py-1.5 font-semibold text-[#065F46] ring-1 ring-emerald-300 hover:bg-emerald-100/70"
                >
                  {highlightedCutNo}장면 바로 보기 ▶
                </button>
              )}
            </div>
          )}

          {/* v2.31 V8 버전별 시나리오 스냅샷 (v1 ↔ v2 생성 당시 6컷 구성 확인·비교) */}
          {activeVersionObj?.planSnapshot && (() => {
            const snap = activeVersionObj.planSnapshot;
            const prevSnap = prevVersionObj?.planSnapshot ?? null;
            const snapScenes = snap.scenes ?? [];
            const prevScenesByNo = new Map(
              (prevSnap?.scenes ?? []).map((sc) => [sc.sceneNo, sc]),
            );
            const changedSceneCount = prevSnap
              ? snapScenes.filter((sc) => {
                  const prevSc = prevScenesByNo.get(sc.sceneNo);
                  return (
                    !prevSc ||
                    (prevSc.narrationKo ?? "").trim() !== (sc.narrationKo ?? "").trim() ||
                    (prevSc.visualPromptEn ?? "").trim() !== (sc.visualPromptEn ?? "").trim()
                  );
                }).length
              : 0;
            return (
              <details className="surface-panel group overflow-hidden text-xs">
                <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 font-semibold text-[#0F172A] hover:bg-[#F8FAFC] sm:min-h-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-[#E8EFF8] px-2 py-0.5 text-[11px] font-bold text-[#0F3D75]">
                      v{selectedVersion} 시나리오 스냅샷
                    </span>
                    <span className="text-[#334155]">
                      {snap.proposalName
                        ? `${snap.proposalCode ? `${snap.proposalCode}안 · ` : ""}${snap.proposalName}`
                        : `${snapScenes.length}개 장면 구성`}
                    </span>
                    {changedSceneCount > 0 && prevVersionObj && (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#157347]">
                        v{prevVersionObj.version} 대비 {changedSceneCount}장면 변경
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-medium text-[#64748B] group-open:hidden">
                    펼쳐서 보기 ▾
                  </span>
                  <span className="hidden text-[11px] font-medium text-[#64748B] group-open:inline">
                    접기 ▴
                  </span>
                </summary>
                <div className="space-y-3 border-t hairline bg-[#F8FAFC]/60 px-4 py-3.5">
                  <div className="space-y-1">
                    {snap.title && (
                      <div className="text-sm font-bold text-[#0F172A]">{snap.title}</div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#475569]">
                      {snap.dept && <span>{snap.dept}</span>}
                      {snap.durationSec && <span>· {snap.durationSec}초</span>}
                      {snap.tone && <span>· 톤: {snap.tone}</span>}
                    </div>
                    {snap.purpose && (
                      <p className="whitespace-pre-line leading-relaxed text-[#334155]">
                        {snap.purpose}
                      </p>
                    )}
                  </div>
                  {snapScenes.length > 0 && (
                    <div className="space-y-2">
                      {snapScenes.map((sc) => {
                        const prevSc = prevScenesByNo.get(sc.sceneNo);
                        const sceneChanged = Boolean(
                          prevSnap &&
                            (!prevSc ||
                              (prevSc.narrationKo ?? "").trim() !== (sc.narrationKo ?? "").trim() ||
                              (prevSc.visualPromptEn ?? "").trim() !==
                                (sc.visualPromptEn ?? "").trim()),
                        );
                        return (
                          <div
                            key={sc.sceneNo}
                            className={`rounded-lg border p-2.5 ${
                              sceneChanged
                                ? "border-emerald-300 bg-emerald-50/60"
                                : "hairline bg-white"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#0F172A]">
                                <span className="tnum rounded bg-[#0F3D75]/10 px-1.5 py-0.5 text-[11px] text-[#0F3D75]">
                                  {sc.sceneNo}컷
                                </span>
                                {sc.timeRangeLabel && (
                                  <span className="tnum text-[11px] text-[#64748B]">
                                    {sc.timeRangeLabel}
                                  </span>
                                )}
                                {sc.label && <span>{sc.label}</span>}
                              </div>
                              {sceneChanged && prevVersionObj && (
                                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-[#065F46]">
                                  v{prevVersionObj.version} 대비 변경
                                </span>
                              )}
                            </div>
                            {sc.narrationKo && (
                              <p className="mt-1 text-xs leading-relaxed text-[#1E293B]">
                                {sc.narrationKo}
                              </p>
                            )}
                            {sc.visualPromptEn && (
                              <details className="mt-1">
                                <summary className="cursor-pointer text-[11px] text-[#64748B] hover:text-[#0F3D75]">
                                  영상 연출 상세 보기
                                </summary>
                                <p className="mt-1 rounded bg-[#F8FAFC] p-2 font-mono text-[11px] leading-relaxed text-[#475569]">
                                  {sc.visualPromptEn}
                                </p>
                              </details>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </details>
            );
          })()}

          {/* v2.14 Player-Synced Cut Revision Bar (영상 재생 중 타임라인 보며 바로 5초 컷 수정 요청) */}
          {canPerformReviewActions && activeCue && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#0F3D75]/20 bg-[#F4F7FB] px-4 py-2.5 text-xs">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md bg-[#0F3D75] px-2 py-0.5 font-bold text-white">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  현재 {activeCueIdx + 1}장면
                </span>
                <span className="tnum font-semibold text-[#0F172A]">
                  {formatDurationTimecode(activeCue.startSec)} ~{" "}
                  {formatDurationTimecode(Math.min(activeCue.endSec, totalSec))}
                </span>
                <span className="tnum text-[#475569]">
                  (재생 위치 {formatPreciseTimecode(currentSec)})
                </span>
              </div>
              <button
                type="button"
                onClick={handleOpenCurrentCutRevision}
                className="inline-flex min-h-11 sm:h-8 sm:min-h-0 cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3 font-semibold text-[#0F3D75] shadow-2xs ring-1 ring-[#0F3D75]/25 transition hover:bg-[#0F3D75] hover:text-white"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                이 장면({activeCueIdx + 1}장면) 수정 요청하기
              </button>
            </div>
          )}

          {/* Collapsible Original Request Info */}
          <div className="surface-panel overflow-hidden text-sm">
            <button
              type="button"
              aria-expanded={infoOpen}
              onClick={() => setInfoOpen((v) => !v)}
              className="flex w-full cursor-pointer items-center justify-between gap-2 px-5 py-3.5 text-left font-semibold hover:bg-[#F8FAFC]"
            >
              <span>
                요청 정보 · {req.dept} {req.requesterName} · {req.durationSec}초 (5초×
                {totalCutCount}컷 · {resCode} · {aspectCode})
              </span>
              {infoOpen ? (
                <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
            </button>
            {infoOpen && (
              <div className="space-y-2 border-t hairline px-5 py-4 text-[13px] text-[#4B5563]">
                <div>
                  <strong className="text-[#111827]">목적:</strong> {req.purpose}
                </div>
                <div>
                  <strong className="text-[#111827]">사양 · 배경음악:</strong> {resCode} ·{" "}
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

        {/* Right: Flattened 2-Tab Workspace ([자막 교정] | [영상 재생성 · 수정]) + Review Decision */}
        <div className="surface-panel flex flex-col justify-between space-y-5 p-5 sm:p-6 lg:col-span-5">
          {/* 2-Tab Segment Header (Eliminates 4-level Nested Boxes & Scroll Overload) */}
          {canPerformReviewActions && (
            <div
              role="tablist"
              aria-label="검수 도구 전환"
              className="grid grid-cols-2 gap-1 rounded-xl bg-[#EEF2F6] p-1 text-xs font-semibold"
            >
              <button
                ref={subtitlesTabRef}
                id="review-tab-subtitles"
                type="button"
                role="tab"
                aria-selected={rightTab === "subtitles"}
                aria-controls="review-panel-subtitles"
                tabIndex={rightTab === "subtitles" ? 0 : -1}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "End") {
                    e.preventDefault();
                    setRejectError(null);
                    setRightTab("regen");
                    setActivePanel("regen");
                    regenTabRef.current?.focus();
                  }
                }}
                onClick={() => {
                  setRightTab("subtitles");
                  if (activePanel === "regen") setActivePanel("none");
                }}
                className={`min-h-11 sm:min-h-0 cursor-pointer rounded-lg px-3 py-2 text-center transition ${
                  rightTab === "subtitles"
                    ? "bg-white text-[#0F3D75] shadow-xs"
                    : "text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                자막 · 엔딩카드 (무료)
              </button>
              <button
                ref={regenTabRef}
                id="review-tab-regen"
                type="button"
                role="tab"
                aria-selected={rightTab === "regen"}
                aria-controls="review-panel-regen"
                tabIndex={rightTab === "regen" ? 0 : -1}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home") {
                    e.preventDefault();
                    setRightTab("subtitles");
                    if (activePanel === "regen") setActivePanel("none");
                    subtitlesTabRef.current?.focus();
                  }
                }}
                onClick={() => {
                  setRejectError(null);
                  setRightTab("regen");
                  setActivePanel("regen");
                }}
                className={`min-h-11 sm:min-h-0 cursor-pointer rounded-lg px-3 py-2 text-center transition ${
                  rightTab === "regen"
                    ? "bg-[#0F3D75] text-white shadow-xs"
                    : "text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                영상 재생성 · 수정
              </button>
            </div>
          )}

          {/* Tab 1: Subtitles & Free Re-encode */}
          {(!canPerformReviewActions || rightTab === "subtitles") && (
            <div
              id="review-panel-subtitles"
              role={canPerformReviewActions ? "tabpanel" : undefined}
              aria-labelledby={canPerformReviewActions ? "review-tab-subtitles" : undefined}
              className="space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b hairline pb-2.5">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-base font-bold text-[#0F172A]">자막</h2>
                  {canPerformReviewActions && (
                    <span className="text-xs font-medium text-[#475569]">· 오타 즉시 수정</span>
                  )}
                  <InfoTip
                    label="자막 안내"
                    text={
                      canPerformReviewActions
                        ? "장면 번호를 누르면 해당 시점으로 이동합니다. 자막 오타·스타일·엔딩카드를 바꾼 뒤 [변경사항 무료 적용]을 누르면 추가 비용 없이 새 영상으로 교체됩니다."
                        : "장면 번호를 누르면 해당 시점으로 이동해 자막을 확인할 수 있습니다. (현재 상태에서는 자막을 수정할 수 없습니다)"
                    }
                  />
                </div>
                {canPerformReviewActions && (
                  <button
                    type="button"
                    disabled={!cuesDirty || Boolean(subtitleValidationError) || anyReviewActionBusy}
                    title={
                      !cuesDirty
                        ? "자막·스타일·엔딩카드를 변경하면 활성화됩니다."
                        : undefined
                    }
                    onClick={() => void handleSaveSubtitles(false)}
                    className={`inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center whitespace-nowrap rounded-lg px-3 py-2 sm:py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed ${
                      cuesDirty
                        ? "bg-[#157347] text-white hover:opacity-90 disabled:opacity-45"
                        : "border hairline bg-slate-50 text-[#64748B]"
                    }`}
                  >
                    {savingSubtitles
                      ? "반영 중…"
                      : effectiveSubtitleStyle === "none" && cuesDirty
                        ? "자막 없는 영상으로 적용 (무료)"
                        : "변경사항 무료 적용 (0원)"}
                  </button>
                )}
              </div>

              {/* v2.20 자막 스타일 전환(자막 없음 포함) · 공식 엔딩카드 · 무료 음성 싱크 자동 정렬 */}
              {canPerformReviewActions && (
                <div className="space-y-2.5 rounded-xl border hairline bg-[#F8FAFC] p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      role="group"
                      aria-label="자막 스타일 선택"
                      className="flex flex-wrap items-center gap-1"
                    >
                      <span className="mr-1 font-semibold text-[#475569]">스타일</span>
                      {SUBTITLE_STYLES.map((st) => {
                        const active = effectiveSubtitleStyle === st.code;
                        return (
                          <button
                            key={st.code}
                            type="button"
                            disabled={anyReviewActionBusy}
                            aria-pressed={active}
                            onClick={() => setDraftSubtitleStyle(st.code)}
                            className={`inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center whitespace-nowrap rounded-md px-2.5 py-2 sm:py-1 font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                              active
                                ? "bg-[#0F3D75] text-white"
                                : "border hairline bg-white text-[#475569] hover:border-[#0F3D75]/50"
                            }`}
                          >
                            {st.label}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(subtitleValidationError) || anyReviewActionBusy}
                      onClick={() => void handleSaveSubtitles(true)}
                      className="inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-[#0F3D75]/30 bg-white px-2.5 py-2 sm:py-1 font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/5 disabled:cursor-not-allowed disabled:opacity-45"
                      title="실제 영상의 한국어 음성 발화를 자동 분석해 자막 시작·종료 시점을 무료(0원)로 맞춥니다."
                    >
                      <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {savingSubtitles ? "싱크 분석 · 반영 중…" : "음성 싱크 자동 맞춤 (무료)"}
                      </span>
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t hairline pt-2">
                    <label className="inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center gap-2 font-medium text-[#334155]">
                      <input
                        type="checkbox"
                        disabled={anyReviewActionBusy}
                        checked={effectiveEndingCard}
                        onChange={(e) => setDraftEndingCard(e.target.checked)}
                        className="h-4 w-4 shrink-0 accent-[#0F3D75] disabled:cursor-not-allowed disabled:opacity-50"
                      />
                      <span>끝부분 공식 충남도립대 엔딩카드(2.5초) 합성</span>
                    </label>
                    <span className="shrink-0 whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-[#157347]">
                      무료 (0원)
                    </span>
                  </div>
                </div>
              )}

              {canReview && !isLatestVersion && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-[#92400E]">
                  <span>
                    최신 버전({latestVersionNum}차본 · v{latestVersionNum})에서만 자막 수정·승인·반려·재생성을 진행할 수 있습니다.
                  </span>
                  <button
                    type="button"
                    onClick={() => handleVersionSwitch(latestVersionNum)}
                    className="cursor-pointer font-semibold text-[#0F3D75] underline"
                  >
                    최신 버전으로 이동
                  </button>
                </div>
              )}

              {subtitleValidationError && canPerformReviewActions && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#C81E1E]"
                >
                  {subtitleValidationError}
                </div>
              )}

              {cueDiffs.some(Boolean) && prevVersionObj && (
                <div className="flex items-center justify-between rounded-lg bg-emerald-50/70 px-3 py-1.5 text-xs text-[#065F46]">
                  <span className="font-medium">
                    {prevVersionObj.version}차본 대비 자막 변경 {cueDiffs.filter(Boolean).length}곳
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold">
                    <input
                      type="checkbox"
                      checked={showVersionDiffs}
                      onChange={(e) => setShowVersionDiffs(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#157347]"
                    />
                    <span>비교 펼치기</span>
                  </label>
                </div>
              )}

              <div className="space-y-2">
                {activeCues.map((c, idx) => {
                  const isActive = idx === activeCueIdx;
                  const editable = canPerformReviewActions;
                  const diffInfo = cueDiffs[idx];
                  const recommendedLineChars = aspectCode === "9:16" ? 28 : 34;
                  const warnLimitChars = aspectCode === "9:16" ? 34 : 42;
                  const cueLen = c.text.trim().length;
                  const cueInvalid = editable && (cueLen === 0 || cueLen > CUE_MAX_CHARS);
                  const cueLenColor =
                    cueLen > warnLimitChars
                      ? "font-semibold text-[#C81E1E]"
                      : cueLen > recommendedLineChars
                        ? "font-semibold text-[#B45309]"
                        : "text-[#475569]";

                  const displayEndSec = hasRealVideoLoaded
                    ? Math.min(c.endSec, totalSec)
                    : c.endSec;
                  const startTc = formatDurationTimecode(c.startSec);
                  const endTc = formatDurationTimecode(displayEndSec);

                  return (
                    <div
                      key={c.index}
                      className={`group scroll-mt-24 rounded-xl border p-3 transition ${
                        isActive
                          ? "border-[#0F3D75] bg-[#0F3D75]/[0.04]"
                          : "hairline bg-white hover:border-[#0F3D75]/35 hover:bg-[#F8FAFC]"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => seekTo(c.startSec)}
                            aria-label={`${idx + 1}장면 ${startTc}~${endTc} 시점으로 이동`}
                            className="tnum inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center gap-1 rounded px-2 py-2 sm:px-1.5 sm:py-0.5 text-xs font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/10"
                          >
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            <span>
                              {editable
                                ? `${idx + 1}장면`
                                : `${idx + 1}장면 · ${c.startSec.toFixed(1)}~${displayEndSec.toFixed(1)}초`}
                            </span>
                          </button>
                          {editable && (
                            <div className="tnum inline-flex items-center gap-1 text-xs text-[#475569]">
                              <input
                                type="number"
                                step="0.1"
                                min={0}
                                max={req.durationSec}
                                disabled={anyReviewActionBusy}
                                aria-label={`${idx + 1}장면 시작 초`}
                                value={cueTimeDrafts[`${idx}-start`] ?? String(c.startSec)}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  const key = `${idx}-start`;
                                  setCueTimeDrafts((prev) => ({ ...prev, [key]: raw }));
                                  if (raw.trim() === "") return;
                                  const val = Number(raw);
                                  if (!Number.isFinite(val)) return;
                                  setDraftCues((prev) =>
                                    (prev ?? latestCues).map((item, i) =>
                                      i === idx ? { ...item, startSec: +val.toFixed(1) } : item,
                                    ),
                                  );
                                }}
                                onBlur={() => {
                                  const key = `${idx}-start`;
                                  const raw = cueTimeDrafts[key];
                                  if (raw !== undefined && raw.trim() !== "" && Number.isFinite(Number(raw))) {
                                    setCueTimeDrafts((prev) => {
                                      const next = { ...prev };
                                      delete next[key];
                                      return next;
                                    });
                                  }
                                }}
                                className="w-16 rounded border hairline bg-[#F8FAFC] px-1.5 py-0.5 text-center text-xs [appearance:textfield] focus:border-[#0F3D75] focus:bg-white disabled:cursor-not-allowed disabled:opacity-50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                              />
                              <span>~</span>
                              <input
                                type="number"
                                step="0.1"
                                min={0.1}
                                max={req.durationSec + 0.5}
                                disabled={anyReviewActionBusy}
                                aria-label={`${idx + 1}장면 종료 초`}
                                value={cueTimeDrafts[`${idx}-end`] ?? String(c.endSec)}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  const key = `${idx}-end`;
                                  setCueTimeDrafts((prev) => ({ ...prev, [key]: raw }));
                                  if (raw.trim() === "") return;
                                  const val = Number(raw);
                                  if (!Number.isFinite(val)) return;
                                  setDraftCues((prev) =>
                                    (prev ?? latestCues).map((item, i) =>
                                      i === idx ? { ...item, endSec: +val.toFixed(1) } : item,
                                    ),
                                  );
                                }}
                                onBlur={() => {
                                  const key = `${idx}-end`;
                                  const raw = cueTimeDrafts[key];
                                  if (raw !== undefined && raw.trim() !== "" && Number.isFinite(Number(raw))) {
                                    setCueTimeDrafts((prev) => {
                                      const next = { ...prev };
                                      delete next[key];
                                      return next;
                                    });
                                  }
                                }}
                                className="w-16 rounded border hairline bg-[#F8FAFC] px-1.5 py-0.5 text-center text-xs [appearance:textfield] focus:border-[#0F3D75] focus:bg-white disabled:cursor-not-allowed disabled:opacity-50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                              />
                              <span>초</span>
                            </div>
                          )}
                          {editable ? (
                            <input
                              type="text"
                              maxLength={30}
                              disabled={anyReviewActionBusy}
                              aria-label={`${idx + 1}장면 화자 이름`}
                              value={c.speaker ?? ""}
                              onChange={(e) => {
                                if (anyReviewActionBusy) return;
                                const val = e.target.value;
                                setDraftCues((prev) =>
                                  (prev ?? latestCues).map((item, i) =>
                                    i === idx ? { ...item, speaker: val } : item,
                                  ),
                                );
                              }}
                              placeholder="화자 (선택)"
                              className="w-24 rounded-full border hairline bg-[#F8FAFC] px-2.5 py-0.5 text-xs font-medium text-[#0F3D75] placeholder:text-[#94A3B8] focus:border-[#0F3D75] focus:bg-white disabled:cursor-not-allowed disabled:opacity-50"
                            />
                          ) : c.speaker ? (
                            <span className="rounded-full bg-[#E8EFF8] px-2 py-0.5 text-xs font-semibold text-[#0F3D75]">
                              {c.speaker}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`tnum text-xs font-medium ${cueLenColor}`}
                            title={`권장 2줄 안전 길이 ${recommendedLineChars}자`}
                          >
                            {cueLen}/{recommendedLineChars}자
                          </span>
                          {diffInfo && (
                            <span className="whitespace-nowrap rounded bg-[#157347]/12 px-1.5 py-0.5 text-xs font-semibold text-[#157347]">
                              {prevVersionObj!.version}차본에서 수정됨
                            </span>
                          )}
                          {editable && (
                            <Pencil
                              aria-hidden="true"
                              className="h-3.5 w-3.5 text-[#475569] opacity-60 group-hover:text-[#0F3D75] group-hover:opacity-100"
                            />
                          )}
                        </div>
                      </div>
                      <textarea
                        id={`cue-input-${c.index}`}
                        aria-label={`${idx + 1}장면 자막 내용`}
                        aria-invalid={cueInvalid}
                        aria-describedby={cueInvalid ? `cue-err-${c.index}` : undefined}
                        rows={2}
                        value={c.text}
                        readOnly={!editable || anyReviewActionBusy}
                        disabled={editable && anyReviewActionBusy}
                        onFocus={() => seekTo(c.startSec)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.preventDefault();
                        }}
                        onChange={(e) => {
                          if (anyReviewActionBusy) return;
                          const val = e.target.value.replace(/\r?\n/g, " ");
                          setDraftCues((prev) =>
                            (prev ?? latestCues).map((item, i) =>
                              i === idx ? { ...item, text: val } : item,
                            ),
                          );
                        }}
                        className={`mt-1 w-full resize-none rounded px-1.5 py-1 text-sm leading-snug font-medium text-[#0F172A] disabled:cursor-not-allowed disabled:opacity-60 ${
                          editable
                            ? cueInvalid
                              ? "bg-red-50/50 ring-1 ring-[#C81E1E] focus:bg-white focus:ring-[#C81E1E]"
                              : "bg-transparent focus:bg-white focus:ring-1 focus:ring-[#0F3D75]"
                            : "bg-transparent"
                        }`}
                      />
                      {cueInvalid && (
                        <p
                          id={`cue-err-${c.index}`}
                          role="alert"
                          className="mt-1 text-xs font-medium text-[#C81E1E]"
                        >
                          {cueLen === 0
                            ? "자막 내용을 입력해 주세요."
                            : `5초 장면 자막은 최대 ${CUE_MAX_CHARS}자 이내로 줄여 주세요.`}
                        </p>
                      )}
                      {diffInfo && showVersionDiffs && (
                        <div className="mt-2 overflow-hidden rounded-lg bg-[#F8FAFC] px-2.5 py-2 text-xs leading-relaxed">
                          {diffInfo.useTwoLine ? (
                            <div className="space-y-1.5">
                              <div className="flex min-w-0 items-baseline gap-2">
                                <span className="shrink-0 rounded bg-red-100 px-1.5 py-0.5 text-xs font-semibold text-[#991B1B]">
                                  이전 {prevVersionObj!.version}차
                                </span>
                                <span className="min-w-0 flex-1 break-keep wrap-break-word text-[#7F1D1D]">
                                  <span className="sr-only">이전 자막: </span>
                                  {diffInfo.prevText}
                                </span>
                              </div>
                              <div className="flex min-w-0 items-baseline gap-2">
                                <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold text-[#157347]">
                                  현재 {selectedVersion}차
                                </span>
                                <span className="min-w-0 flex-1 break-keep wrap-break-word font-semibold text-[#0F172A]">
                                  <span className="sr-only">현재 자막: </span>
                                  {c.text}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div className="break-keep wrap-break-word">
                              <span className="mr-1.5 font-medium text-[#475569]">
                                {prevVersionObj!.version}차본 비교:
                              </span>
                              {diffInfo.segments.map((seg, sIdx) => {
                                if (!seg.text.trim()) {
                                  return <span key={sIdx}>{seg.text}</span>;
                                }
                                if (seg.type === "removed") {
                                  return (
                                    <del
                                      key={sIdx}
                                      className="mx-0.5 rounded bg-red-100/90 px-1 text-[#991B1B] line-through"
                                    >
                                      <span className="sr-only">삭제: </span>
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
                                      <span className="sr-only">추가: </span>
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
          )}

          {/* Tab 2: Flattened Regeneration Studio (Radio Plan A vs Plan B + Collapsible Advanced) */}
          {canPerformReviewActions && rightTab === "regen" && (
            <div
              id="review-panel-regen"
              role="tabpanel"
              aria-labelledby="review-tab-regen"
              className="space-y-4 text-xs"
            >
              <div className="tnum flex flex-wrap items-center justify-between gap-2 border-b hairline pb-2.5">
                <h2 className="text-base font-bold text-[#0F172A]">영상 재생성 · 수정</h2>
                <span className="font-medium text-[#475569]">
                  남은 한도 <strong className="text-[#0F172A]">{formatKrwApprox(remainingBudget)}</strong>
                </span>
              </div>

              {/* 2-Way Radio Plan Selector */}
              <div
                role="radiogroup"
                aria-label="재생성 방식 선택"
                className="grid grid-cols-1 gap-2 sm:grid-cols-2"
              >
                <button
                  ref={planARadioRef}
                  type="button"
                  role="radio"
                  aria-checked={regenPlan === "planA"}
                  tabIndex={regenPlan === "planA" ? 0 : -1}
                  onKeyDown={(e) => {
                    if (
                      e.key === "ArrowRight" ||
                      e.key === "ArrowDown" ||
                      e.key === "ArrowLeft" ||
                      e.key === "ArrowUp"
                    ) {
                      e.preventDefault();
                      setRegenPlan("planB");
                      planBRadioRef.current?.focus();
                    }
                  }}
                  onClick={() => setRegenPlan("planA")}
                  className={`cursor-pointer rounded-xl border p-3 text-left transition ${
                    regenPlan === "planA"
                      ? "border-[#0F3D75] bg-[#0F3D75]/[0.06] ring-1 ring-[#0F3D75]/20"
                      : "hairline bg-white hover:border-[#0F3D75]/40"
                  }`}
                >
                  <div className="font-bold text-[#0F3D75]">방안 A · 5초 장면 교체</div>
                  <p className="mt-0.5 text-xs text-[#475569]">
                    어색한 1~2장면만 최소 비용으로 빠르게 교체
                  </p>
                </button>
                <button
                  ref={planBRadioRef}
                  type="button"
                  role="radio"
                  aria-checked={regenPlan === "planB"}
                  tabIndex={regenPlan === "planB" ? 0 : -1}
                  onKeyDown={(e) => {
                    if (
                      e.key === "ArrowLeft" ||
                      e.key === "ArrowUp" ||
                      e.key === "ArrowRight" ||
                      e.key === "ArrowDown"
                    ) {
                      e.preventDefault();
                      setRegenPlan("planA");
                      planARadioRef.current?.focus();
                    }
                  }}
                  onClick={() => setRegenPlan("planB")}
                  className={`cursor-pointer rounded-xl border p-3 text-left transition ${
                    regenPlan === "planB"
                      ? "border-[#157347] bg-emerald-50/70 ring-1 ring-[#157347]/20"
                      : "hairline bg-white hover:border-[#157347]/40"
                  }`}
                >
                  <div className="font-bold text-[#157347]">방안 B · 전체 2차 개편</div>
                  <p className="mt-0.5 text-xs text-[#475569]">
                    주인공 얼굴 유지 + 전체 복장·분위기 일괄 수정
                  </p>
                </button>
              </div>

              {/* Plan A Form */}
              {regenPlan === "planA" && (
                <div className="space-y-3 rounded-xl border hairline bg-[#F8FAFC] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="font-bold text-[#0F172A]">
                        교체할 5초 장면 선택 ({resCode})
                      </span>
                      <span className="whitespace-nowrap rounded bg-[#0F3D75]/10 px-2 py-0.5 text-xs font-semibold text-[#0F3D75]">
                        주인공 외형 자동 유지
                      </span>
                    </div>
                    <InfoTip
                      align="right"
                      label="부분 장면 교체 안내"
                      text="어색한 5초 장면만 골라 다시 만들고, 1차 영상의 주인공 얼굴·복장을 자동으로 이어받아 이질감과 비용을 줄입니다."
                    />
                  </div>

                  <div
                    role="group"
                    aria-label="다시 만들 5초 장면 선택"
                    className="grid grid-cols-2 gap-2 sm:grid-cols-3"
                  >
                    {activeCues.map((c, idx) => {
                      const cutNo = idx + 1;
                      const selected = selectedCutNos.includes(cutNo);
                      const endDisplay = hasRealVideoLoaded
                        ? Math.min(c.endSec, totalSec)
                        : c.endSec;
                      return (
                        <button
                          key={c.index}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            seekTo(c.startSec);
                            setSelectedCutNos((prev) =>
                              prev.includes(cutNo)
                                ? prev.filter((n) => n !== cutNo)
                                : [...prev, cutNo].sort((a, b) => a - b),
                            );
                          }}
                          className={`tnum flex min-h-11 cursor-pointer flex-col items-center justify-center rounded-lg border px-2 py-1.5 text-center transition-colors ${
                            selected
                              ? "border-[#0F3D75] bg-[#0F3D75] font-bold text-white shadow-xs"
                              : "hairline-strong bg-white font-semibold text-[#0F172A] hover:border-[#0F3D75]/60 hover:bg-[#EEF2F6]"
                          }`}
                        >
                          <span className="text-xs leading-tight">{cutNo}장면</span>
                          <span
                            className={`mt-0.5 whitespace-nowrap text-xs leading-tight transition-colors ${
                              selected ? "text-white" : "text-[#475569]"
                            }`}
                          >
                            {c.startSec.toFixed(1)}–{endDisplay.toFixed(1)}초
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {selectedCutNos.length > 0 && (
                    <div className="space-y-2.5 border-t hairline pt-3">
                      <div className="font-semibold text-[#0F172A]">
                        선택 장면 수정 지시 (영상을 보며 수정할 내용 입력)
                      </div>
                      {selectedCutNos.map((cutNo) => {
                        const cue = activeCues[cutNo - 1];
                        const sceneMeta = selectedProposalObj?.scenes.find(
                          (s) => s.sceneNo === cutNo,
                        );
                        const val = cutPrompts[cutNo] ?? "";
                        return (
                          <div
                            key={cutNo}
                            className="space-y-1.5 rounded-lg border hairline bg-white p-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <label
                                htmlFor={`cut-prompt-input-${cutNo}`}
                                className="tnum text-xs font-bold text-[#0F3D75]"
                              >
                                {cutNo}장면 ({cue ? `${cue.startSec}~${cue.endSec}초` : "5초"}) 수정 지시
                              </label>
                              {cue && (
                                <button
                                  type="button"
                                  onClick={() => seekTo(cue.startSec)}
                                  className="cursor-pointer text-xs font-semibold text-[#475569] hover:text-[#0F3D75] hover:underline"
                                >
                                  이 시점으로 이동
                                </button>
                              )}
                            </div>
                            <textarea
                              id={`cut-prompt-input-${cutNo}`}
                              rows={2}
                              maxLength={1000}
                              value={val}
                              onChange={(e) =>
                                setCutPrompts((prev) => ({ ...prev, [cutNo]: e.target.value }))
                              }
                              placeholder={`예: ${cutNo}장면을 밝은 낮 캠퍼스 전경으로 바꾸고 학생 표정을 밝게`}
                              className="w-full resize-none rounded-md border hairline-strong bg-[#F8FAFC] px-2.5 py-1.5 text-xs text-[#0F172A] focus:border-[#0F3D75] focus:bg-white"
                            />
                            <div className="flex flex-wrap gap-1">
                              {[
                                "더 밝은 낮 자연광으로",
                                "역동적인 카메라 줌·트래킹",
                                "대학생 표정·제스처 자연스럽게",
                                "캠퍼스 건물·실습실 배경 강조",
                              ].map((chip) => (
                                <button
                                  key={chip}
                                  type="button"
                                  onClick={() =>
                                    setCutPrompts((prev) => {
                                      const cur = (prev[cutNo] ?? "").trim();
                                      const next = cur ? `${cur}, ${chip}` : chip;
                                      return {
                                        ...prev,
                                        [cutNo]: next.slice(0, 1000),
                                      };
                                    })
                                  }
                                  className="cursor-pointer rounded-full border hairline bg-white px-2.5 py-0.5 text-xs font-medium text-[#475569] hover:border-[#0F3D75] hover:text-[#0F3D75]"
                                >
                                  + {chip}
                                </button>
                              ))}
                            </div>
                            {sceneMeta?.visualPromptEn && (
                              <details className="pt-1 text-xs text-[#475569]">
                                <summary className="cursor-pointer font-medium hover:text-[#0F3D75]">
                                  AI 상세 지시서 보기 (전문가용 · 영문)
                                </summary>
                                <p className="mt-1 rounded bg-slate-50 p-2 font-mono text-xs text-[#475569]">
                                  {sceneMeta.visualPromptEn}
                                </p>
                              </details>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={
                      selectedCutNos.length === 0 || selectedCutsOverBudget || anyReviewActionBusy
                    }
                    onClick={() => {
                      const filteredPrompts: Record<number, string> = {};
                      for (const n of selectedCutNos) {
                        const v = (cutPrompts[n] ?? "").trim().slice(0, 1000);
                        if (v) filteredPrompts[n] = v;
                      }
                      setPendingRegen({
                        target: "CLIPS",
                        sceneNos: selectedCutNos,
                        cutPrompts:
                          Object.keys(filteredPrompts).length > 0 ? filteredPrompts : undefined,
                        label: `선택한 ${selectedCutNos.length}개 장면 (${selectedCutNos.map((n) => `${n}장면`).join("·")}) 다시 만들기`,
                        costUsd: selectedCutsCost,
                      });
                    }}
                    className="flex min-h-11 sm:min-h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-lg bg-[#0F3D75] px-3.5 py-2 text-left text-xs font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-[#475569]"
                  >
                    <span>
                      {submittingRegen
                        ? "재생성 요청 중…"
                        : selectedCutNos.length === 0
                          ? "교체할 장면을 위에서 선택해 주세요"
                          : `선택한 ${selectedCutNos.length}개 장면만 다시 만들기`}
                    </span>
                    {selectedCutNos.length > 0 && (
                      <span className="tnum shrink-0">
                        {selectedCutsOverBudget
                          ? "한도 초과"
                          : `예상 ${formatKrwApprox(selectedCutsCost)}`}
                      </span>
                    )}
                  </button>
                </div>
              )}

              {/* Plan B Form */}
              {regenPlan === "planB" && (
                <div className="space-y-3 rounded-xl border border-emerald-700/25 bg-emerald-50/35 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#065F46]">
                      전체 톤 · 복장 · 대본 2차 연속 수정 ({req.durationSec}초)
                    </span>
                    <InfoTip
                      align="right"
                      label="전체 2차 연속 수정 안내"
                      text="수정 요청을 AI가 전체 장면에 반영하고, 1차 영상의 주인공 얼굴·복장을 이어받아 자연스럽게 이어지는 2차 버전을 만듭니다."
                    />
                  </div>
                  <textarea
                    id="iterative-v2-revision-prompt"
                    rows={3}
                    maxLength={2000}
                    value={revisionPrompt}
                    onChange={(e) => setRevisionPrompt(e.target.value)}
                    placeholder="예: 두 학생 모두 충남도립대 남색 과잠으로 통일하고, 3~4장면 실습실은 카메라가 가까이 다가가며 역동적으로 연출해 주세요."
                    className="w-full resize-none rounded-lg border hairline-strong bg-white px-3 py-2 text-xs text-[#0F172A] focus:border-[#157347]"
                  />
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#0F172A]">
                    <input
                      type="checkbox"
                      checked={keepProtagonist}
                      onChange={(e) => setKeepProtagonist(e.target.checked)}
                      className="h-4 w-4 accent-[#157347]"
                    />
                    <span>기존 영상의 주인공 얼굴·복장 자동 유지</span>
                  </label>
                  <button
                    type="button"
                    disabled={
                      !revisionPrompt.trim() || anyReviewActionBusy || videoRegenOverBudget
                    }
                    onClick={() => {
                      setPendingRegen({
                        target: "CLIPS",
                        revisionOptions: {
                          revisionPrompt: revisionPrompt.trim(),
                          keepProtagonist,
                        },
                        label: `전체 2차 연속 수정 (${keepProtagonist ? "주인공 유지" : "새 인물"})`,
                        costUsd: videoRegenCost,
                      });
                    }}
                    className="flex min-h-11 sm:min-h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-lg bg-[#157347] px-3.5 py-2 text-left text-xs font-semibold text-white hover:opacity-95 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-[#475569]"
                  >
                    <span>
                      {submittingRegen ? "2차 버전 요청 중…" : "지시 내용으로 2차 연속 버전 만들기"}
                    </span>
                    <span className="tnum shrink-0">
                      {videoRegenOverBudget
                        ? "한도 초과"
                        : `예상 ${formatKrwApprox(videoRegenCost)}`}
                    </span>
                  </button>
                </div>
              )}

              {/* Collapsed Advanced Full-Regen Options */}
              <div className="border-t hairline pt-2">
                <button
                  type="button"
                  aria-expanded={showAdvancedRegen}
                  onClick={() => setShowAdvancedRegen((v) => !v)}
                  className="flex min-h-11 sm:min-h-0 w-full cursor-pointer items-center justify-between py-2 sm:py-1.5 text-xs font-semibold text-[#475569] hover:text-[#0F172A]"
                >
                  <span>고급 옵션 (음성 재합성 · 처음부터 다시 만들기)</span>
                  {showAdvancedRegen ? (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                {showAdvancedRegen && (
                  <div className="mt-2 space-y-1.5">
                    {regenOptions
                      .filter((opt) => opt.key !== "SUBTITLE")
                      .map((opt) => {
                        const overBudget = exceedsCostLimit(opt.cost);
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            disabled={overBudget || anyReviewActionBusy}
                            onClick={() => {
                              if (opt.cost === 0) {
                                requestRegenWithGuard(opt.key);
                              } else {
                                setPendingRegen({
                                  target: opt.key,
                                  label: opt.label,
                                  costUsd: opt.cost,
                                });
                              }
                            }}
                            className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border hairline bg-white px-3 py-2 text-left text-xs font-medium text-[#0F172A] hover:border-[#0F3D75]/50 hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-[#64748B]"
                          >
                            <span>{opt.label}</span>
                            <span className="tnum shrink-0 font-semibold text-[#0F3D75]">
                              {overBudget
                                ? "한도 초과"
                                : opt.cost === 0
                                  ? "무료"
                                  : `예상 ${formatKrwApprox(opt.cost)}`}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Review Controls */}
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
                    disabled={!isLatestVersion}
                    onClick={handleInsertTimestamp}
                    className="tnum inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center gap-1 rounded-md border hairline-strong bg-[#F8FAFC] px-2.5 py-2 sm:px-2 sm:py-0.5 text-[11px] font-semibold text-[#0F3D75] transition hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Clock className="h-3 w-3" aria-hidden="true" />+ [{currentTimecode}] 현재 시점
                    삽입
                  </button>
                </div>
                <textarea
                  ref={commentTextareaRef}
                  id="review-comment"
                  rows={2}
                  maxLength={2000}
                  disabled={!isLatestVersion}
                  value={comment}
                  aria-invalid={Boolean(rejectError && comment.trim().length < 4)}
                  aria-describedby={rejectError ? "review-reject-error" : undefined}
                  onChange={(e) => {
                    setComment(e.target.value);
                    if (rejectError) setRejectError(null);
                  }}
                  placeholder={
                    activePanel === "reject"
                      ? "요청자가 어느 장면의 무엇을 고쳐야 하는지 구체적으로 적어주세요 (4자 이상)"
                      : "승인 또는 수정 관련 메모를 입력하세요 (예: [00:08] 자막 숫자 확인)"
                  }
                  className={`w-full resize-none rounded-lg border p-3 text-sm focus:border-[#0F3D75] focus:bg-white disabled:cursor-not-allowed disabled:opacity-50 ${
                    rejectError && comment.trim().length < 4
                      ? "border-[#C81E1E] bg-red-50/40"
                      : "hairline bg-[#F8FAFC]"
                  }`}
                />
              </div>

              {/* Primary Bottom Approve CTA (Eliminates Scroll-back) */}
              <button
                type="button"
                disabled={!isLatestVersion || anyReviewActionBusy || isSelfOwnRequest}
                title={
                  isSelfOwnRequest
                    ? "본인이 작성한 영상은 직접 승인할 수 없습니다."
                    : undefined
                }
                onClick={handleApproveClick}
                className="min-h-11 w-full cursor-pointer rounded-lg bg-[#0F3D75] px-3 py-2 font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {submittingReview
                  ? "승인 처리 중…"
                  : isSelfOwnRequest
                    ? "본인 요청은 직접 승인 불가 (타 검수자 승인 필요)"
                    : currentUser?.role === "ADMIN"
                      ? "승인하고 배포로 넘기기"
                      : "검수 승인 완료"}
              </button>

              <button
                type="button"
                disabled={!isLatestVersion || anyReviewActionBusy}
                aria-expanded={activePanel === "reject"}
                onClick={() => {
                  setRejectError(null);
                  const nextOpen = activePanel !== "reject";
                  if (nextOpen && rightTab === "regen") {
                    setRightTab("subtitles");
                  }
                  setActivePanel(nextOpen ? "reject" : "none");
                }}
                className={`min-h-11 w-full cursor-pointer rounded-lg border px-3 py-2 font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-10 ${
                  activePanel === "reject"
                    ? "border-[#C81E1E] bg-red-50 text-[#C81E1E]"
                    : "hairline-strong bg-white text-[#0F172A] hover:border-[#C81E1E]/50 hover:text-[#C81E1E]"
                }`}
              >
                수정 요청 (반려)
              </button>

              {activePanel === "reject" && isLatestVersion && (
                <div className="space-y-2.5 rounded-lg border border-red-200 bg-red-50/70 p-3.5">
                  <label htmlFor="reject-reason" className="sr-only">
                    반려 사유 선택
                  </label>
                  <Select
                    id="reject-reason"
                    wrapperClassName="w-full"
                    value={reasonCode}
                    aria-invalid={Boolean(rejectError && !reasonCode)}
                    aria-describedby={rejectError ? "review-reject-error" : undefined}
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
                  <p className="text-xs leading-relaxed text-[#7F1D1D]">
                    반려 자체는 추가 비용이 발생하지 않으며(무료), 홈페이지 게시가 보류되고 요청자에게 수정 알림이 전송됩니다.
                  </p>
                  {rejectError && (
                    <p
                      id="review-reject-error"
                      role="alert"
                      className="rounded-md bg-white/90 px-2.5 py-1.5 text-xs font-medium text-[#C81E1E] ring-1 ring-red-200"
                    >
                      {rejectError}
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={anyReviewActionBusy}
                      onClick={() => {
                        setRejectError(null);
                        setActivePanel("none");
                      }}
                      className="h-10 cursor-pointer rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#334155] hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      취소
                    </button>
                    <button
                      type="button"
                      disabled={anyReviewActionBusy}
                      onClick={handleRejectClick}
                      className="h-10 flex-1 cursor-pointer rounded-lg bg-[#C81E1E] font-semibold text-white hover:bg-[#A61717] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {submittingReview ? "반려 처리 중…" : "수정 요청 확정"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            (() => {
              const latestPub = publications.find(
                (p) => p.requestId === req.id && p.status !== "CANCELED",
              );
              const isAdmin = currentUser?.role === "ADMIN";
              const canViewPublications =
                isAdmin ||
                (currentUser?.role === "REVIEWER" &&
                  hasRolePermission("REVIEWER", "reviewVideo", policy));
              const publicViewerPath = `/shorts/${req.id}`;
              const copyTargetUrl =
                latestPub?.externalUrl ??
                (typeof window !== "undefined"
                  ? `${window.location.origin}${publicViewerPath}`
                  : null);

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
                  ? canViewPublications
                    ? "대학 홈페이지 공개가 완료된 영상입니다. 아래 버튼으로 공개 페이지를 확인하거나 링크를 복사할 수 있습니다."
                    : "대학 홈페이지 공개가 완료된 영상입니다. 공개 페이지를 확인하거나 동일 설정으로 새 학과 영상을 복제할 수 있습니다."
                  : req.status === "PUBLISH_PENDING" || req.status === "PUBLISH_SCHEDULED"
                    ? isAdmin
                      ? "최종 검수가 끝난 영상입니다. 다운로드하거나 배포 관리에서 홈페이지 게시를 진행할 수 있습니다."
                      : canViewPublications
                        ? "최종 검수가 완료되어 입학홍보처 관리자의 홈페이지 게시를 기다리고 있습니다. 배포 현황에서 상태를 확인할 수 있습니다."
                        : `검수가 완료되어 입학홍보처의 홈페이지 게시를 기다리고 있습니다. 영상 파일이 필요하시면 입학홍보처(${PORTAL_META.phone})로 요청해 주세요.`
                    : req.status === "REJECTED"
                      ? canEditThis
                        ? "반려 의견을 확인한 뒤 스튜디오에서 내용을 수정해 다시 제출해 주세요."
                        : "요청자에게 수정 요청이 전달되었습니다. 요청자가 수정·재제출하면 다시 검수 대기열에 등록됩니다."
                      : "검수 승인·반려는 검수자 또는 관리자 계정에서 진행할 수 있습니다.";

              return (
                <div className="surface-inset space-y-3.5 border-t hairline p-4 text-[13px]">
                  <div className="space-y-1">
                    <div className="font-bold text-[#0F172A]">{readonlyHeadline}</div>
                    <p className="text-xs leading-relaxed text-[#475569]">{readonlyDesc}</p>
                    {latestPub?.publishedAt && (
                      <p className="tnum text-xs font-medium text-[#065F46]">
                        홈페이지 게시 일시: {latestPub.publishedAt}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {req.status === "PUBLISHED" && copyTargetUrl && (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyToClipboard(copyTargetUrl);
                          if (ok) {
                            showToast("홈페이지 공개 URL을 복사했습니다.", { type: "success" });
                          } else {
                            showToast("자동 복사에 실패했습니다. 공개 페이지를 열어 주소를 복사해 주세요.", {
                              type: "warning",
                            });
                          }
                        }}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-3 text-xs font-semibold text-white hover:bg-[#0A2E5C]"
                      >
                        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                        홈페이지 URL 복사
                      </button>
                    )}

                    {req.status === "PUBLISHED" && (
                      <Link
                        href={publicViewerPath}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#0F3D75] hover:bg-[#EEF2F6]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        공개 페이지 열기
                      </Link>
                    )}

                    {req.status === "REJECTED" && canEditThis && (
                      <Link
                        href={`/requests/${req.id}/edit`}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0F3D75] px-3.5 text-xs font-semibold text-white hover:bg-[#0A2E5C]"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        스튜디오에서 수정 · 재제출
                      </Link>
                    )}

                    {canCreateRequest && (
                      <button
                        type="button"
                        onClick={() => router.push(`/requests/new?duplicate=${req.id}`)}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#EEF2F6]"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        이 설정으로 새 영상 복제
                      </button>
                    )}

                    {(req.status === "PUBLISH_PENDING" || req.status === "PUBLISH_SCHEDULED" || req.status === "PUBLISHED") &&
                      canViewPublications && (
                        <Link
                          href="/publications"
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#0F3D75]/30 bg-white px-3 text-xs font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/5"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          {isAdmin ? "배포 관리로 이동" : "배포 현황 보기"}
                        </Link>
                      )}
                  </div>
                </div>
              );
            })()
          )}

          {/* Review & Publish History (Clickable [MM:SS] Timecode Chips) */}
          {(req.reviews.length > 0 || Boolean(publishedRecord)) && (
            <div className="space-y-2 border-t hairline pt-4 text-[13px]">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-[#475569]">검수 · 배포 이력</h2>
                {req.reviews.length > 0 && (
                  <span className="text-xs text-[#64748B]">타임코드 클릭 시 즉시 이동</span>
                )}
              </div>
              {publishedRecord && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
                  <div className="flex items-center justify-between text-xs text-[#065F46]">
                    <span className="font-bold">홈페이지 공개 배포 완료</span>
                    <span className="tnum">{publishedRecord.publishedAt ?? req.updatedAt}</span>
                  </div>
                  {publishedRecord.externalUrl && (
                    <div className="mt-1 truncate text-xs text-[#065F46]/90">
                      공개 주소: {publishedRecord.externalUrl}
                    </div>
                  )}
                </div>
              )}
              {req.reviews.map((rv) => (
                <div key={rv.id} className="surface-inset px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-[#475569]">
                    <span className="flex items-center gap-1.5 font-medium">
                      <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-xs font-semibold text-[#0F172A]">
                        {rv.version}차본 (v{rv.version})
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-xs font-semibold ${
                          rv.decision === "APPROVED"
                            ? "bg-emerald-100 text-[#065F46]"
                            : rv.decision === "PARTIAL_REGEN"
                              ? "bg-sky-100 text-[#0F3D75]"
                              : "bg-amber-100 text-[#92400E]"
                        }`}
                      >
                        {rv.decision === "APPROVED"
                          ? "승인"
                          : rv.decision === "PARTIAL_REGEN"
                            ? "부분 재생성"
                            : "수정 요청(반려)"}
                      </span>
                      <span>{rv.reviewerName}</span>
                    </span>
                    <span className="tnum">{rv.createdAt}</span>
                  </div>
                  <div className="mt-1 whitespace-pre-wrap break-words leading-relaxed text-[#0F172A]">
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
                          onClick={() => seekTo(targetSec)}
                          title={`${part} 시점으로 플레이어 이동`}
                          className="tnum mx-0.5 inline-flex cursor-pointer items-center gap-0.5 rounded bg-[#0F3D75]/10 px-1.5 py-0.5 text-xs font-semibold text-[#0F3D75] transition hover:bg-[#0F3D75] hover:text-white"
                        >
                          <Clock className="h-3 w-3" aria-hidden="true" />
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
        message="자막 오타 수정 내용을 영상에 추가 비용 없이 먼저 반영한 뒤 계속 진행하시겠습니까?"
        confirmLabel={
          pendingAction?.type === "approve"
            ? "수정 자막 반영 후 바로 승인"
            : pendingAction?.type === "reject"
              ? "수정 자막 반영 후 반려"
              : pendingAction?.type === "regen"
                ? "수정 자막 반영 후 재생성"
                : "수정 자막 반영 후 이동"
        }
        secondaryLabel={
          pendingAction?.type === "approve"
            ? "수정 버리고 승인"
            : pendingAction?.type === "reject"
              ? "수정 버리고 반려"
              : pendingAction?.type === "regen"
                ? "수정 버리고 재생성"
                : "수정 버리고 이동"
        }
        onConfirm={async () => {
          if (savingSubtitlesRef.current || submittingReviewRef.current || submittingRegenRef.current) {
            return;
          }
          if (subtitleValidationError) {
            showToast(subtitleValidationError, { type: "warning" });
            setPendingAction(null);
            return;
          }
          savingSubtitlesRef.current = true;
          setSavingSubtitles(true);
          let ok = false;
          try {
            const normalized = editedCues.map((c) => {
              const sp = (c.speaker ?? "").trim();
              return {
                ...c,
                text: c.text.trim(),
                speaker: sp ? sp : null,
              };
            });
            ok = await updateSubtitlesLightweight(req.id, latestVersionNum, normalized, {
              subtitleStyle: effectiveSubtitleStyle,
              includeEndingCard: effectiveEndingCard,
            });
          } finally {
            savingSubtitlesRef.current = false;
            setSavingSubtitles(false);
          }
          if (!ok) return;
          const act = pendingAction;
          if (
            act &&
            (act.type === "navigate" ||
              act.type === "back" ||
              act.type === "reject" ||
              act.type === "regen")
          ) {
            leavingPageRef.current = true;
            bypassPopstateRef.current = true;
          }
          setDraftCues(null);
          setCueTimeDrafts({});
          setDraftSubtitleStyle(null);
          setDraftEndingCard(null);
          setPendingAction(null);
          if (act?.type === "approve") setApproveConfirmOpen(true);
          else if (act?.type === "reject") await executeReject();
          else if (act?.type === "regen")
            await executeRegen(act.target, act.sceneNos, act.cutPrompts, act.revisionOptions);
          else if (act?.type === "navigate") navigateAwayCleanly(act.href);
          else if (act?.type === "version") applyVersionSwitch(act.version);
          else if (act?.type === "back") {
            const hasSentinel =
              guardPushedRef.current || Boolean(window.history.state?.cnsuReviewGuard);
            guardPushedRef.current = false;
            if (hasSentinel) {
              if (window.history.length <= 2) router.replace("/requests");
              else window.history.go(-2);
            } else if (window.history.length <= 1) {
              router.replace("/requests");
            } else {
              window.history.back();
            }
          }
        }}
        onSecondary={async () => {
          if (savingSubtitlesRef.current || submittingReviewRef.current || submittingRegenRef.current) {
            return;
          }
          const act = pendingAction;
          if (
            act &&
            (act.type === "navigate" ||
              act.type === "back" ||
              act.type === "reject" ||
              act.type === "regen")
          ) {
            leavingPageRef.current = true;
            bypassPopstateRef.current = true;
          }
          setDraftCues(null);
          setCueTimeDrafts({});
          setDraftSubtitleStyle(null);
          setDraftEndingCard(null);
          setPendingAction(null);
          if (act?.type === "approve") setApproveConfirmOpen(true);
          else if (act?.type === "reject") await executeReject();
          else if (act?.type === "regen")
            await executeRegen(act.target, act.sceneNos, act.cutPrompts, act.revisionOptions);
          else if (act?.type === "navigate") navigateAwayCleanly(act.href);
          else if (act?.type === "version") applyVersionSwitch(act.version);
          else if (act?.type === "back") {
            const hasSentinel =
              guardPushedRef.current || Boolean(window.history.state?.cnsuReviewGuard);
            guardPushedRef.current = false;
            if (hasSentinel) {
              if (window.history.length <= 2) router.replace("/requests");
              else window.history.go(-2);
            } else if (window.history.length <= 1) {
              router.replace("/requests");
            } else {
              window.history.back();
            }
          }
        }}
      />

      {/* Final Approval Confirmation Dialog (P0 Safety Guard — Prevents 1-Click Accidental Approval) */}
      <ConfirmDialog
        open={approveConfirmOpen}
        onClose={() => {
          if (!submittingReviewRef.current) setApproveConfirmOpen(false);
        }}
        title="이 영상을 최종 승인하고 배포 대기 목록으로 넘길까요?"
        message={[
          `• 최종 사양: ${latestVersionNum}차본(v${latestVersionNum}) · ${resCode} · ${req.durationSec}초 (${showWatermarkOverlay ? "AI 고지 포함" : "AI 고지 미포함"} · ${effectiveEndingCard ? "공식 엔딩카드 포함" : "엔딩카드 미포함"})`,
          `• 누적 제작 비용: ${formatKrwApprox(req.totalCostUsd)} (승인 자체는 추가 비용 없음)`,
          "• 공개 범위: 즉시 외부 공개되지 않으며 입학홍보처 관리자 확인 후 대학 홈페이지에 게시됩니다.",
          "• 되돌림 안내: 승인 후에는 검수자가 직접 취소할 수 없으며, 수정이 필요하면 관리자에게 요청해야 합니다.",
        ].join("\n")}
        confirmLabel="최종 승인 확정"
        onConfirm={async () => {
          try {
            await executeApprove();
          } finally {
            setApproveConfirmOpen(false);
          }
        }}
      />

      {/* Paid Regeneration Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(pendingRegen)}
        onClose={() => setPendingRegen(null)}
        title="유료 재생성을 실행할까요?"
        message={
          pendingRegen
            ? [
                `‘${pendingRegen.label}’ 실행 시 예상 ${formatKrwApprox(pendingRegen.costUsd)} (${formatUsd(pendingRegen.costUsd)})의 비용이 추가되며, 새 버전(${req.currentVersion}차본 → ${req.currentVersion + 1}차본)이 생성됩니다.`,
                `• 기존 ${req.currentVersion}차본(v${req.currentVersion})은 그대로 보관되어 언제든 비교·확인할 수 있습니다.`,
                `• 실행 후 남은 건당 한도: ${formatKrwApprox(Math.max(0, remainingBudget - pendingRegen.costUsd))}`,
              ].join("\n")
            : ""
        }
        confirmLabel="재생성 시작"
        onConfirm={async () => {
          if (!pendingRegen) return;
          const { target, sceneNos, cutPrompts: pendingCutPrompts, revisionOptions } = pendingRegen;
          try {
            await requestRegenWithGuard(target, sceneNos, pendingCutPrompts, revisionOptions);
          } finally {
            setPendingRegen(null);
          }
        }}
      />
    </div>
  );
}
