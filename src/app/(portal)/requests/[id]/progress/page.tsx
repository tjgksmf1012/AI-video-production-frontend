"use client";

import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  FastForward,
  Loader2,
  Play,
  RefreshCw,
  Square,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { StatusBadge } from "@/components/requests/status-badge";
import { InfoTip } from "@/components/ui/info-tip";
import { ApiError } from "@/lib/api/client";
import { IS_DEMO_MODE, PORTAL_META } from "@/lib/config";
import { canEditRequest, canViewRequest, useAppStore } from "@/lib/mock-store";
import { playVoicePreview, stopVoicePreview } from "@/lib/utils/audio-preview";
import { formatKrwApprox, formatKrwWithUsd, formatUsd } from "@/lib/utils/date";
import { hasRolePermission } from "@/lib/utils/permissions";
import {
  PIPELINE_STEPS,
  TTS_VOICES,
  type ContentRequestItem,
  type PipelineStep,
  type StepState,
} from "@/types/domain";

export default function RequestProgressPage() {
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

  // 실서버 모드에서 단건 최신 데이터 로드 (요청 ID 전환 시 상태 리셋 + 언마운트 시 AbortController 취소)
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

  if (fetching) {
    return (
      <div role="status" aria-busy="true" className="space-y-4">
        <span className="sr-only">제작 진행 현황을 불러오는 중입니다.</span>
        <div className="h-12 animate-pulse rounded-xl bg-white/80" />
        <div className="h-44 animate-pulse rounded-xl bg-white/80" />
        <div className="h-80 animate-pulse rounded-xl bg-white/80" />
      </div>
    );
  }

  if (isForbidden) {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-4 p-12 text-center">
        <h1 className="text-lg font-bold text-[#111827]">열람 권한이 없습니다</h1>
        <p className="text-sm leading-relaxed text-[#475569]">
          본인 또는 소속 학과에서 요청한 영상의 진행 현황만 확인할 수 있습니다.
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
      <div role="alert" className="surface-panel mx-auto max-w-md space-y-4 p-12 text-center">
        <h1 className="text-lg font-bold text-[#111827]">진행 현황을 불러오지 못했습니다</h1>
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
            제작 현황으로 이동
          </Link>
        </div>
      </div>
    );
  }

  if (isNotFound || !req) {
    return (
      <div className="surface-panel p-12 text-center text-base">
        <h1 className="text-lg font-bold text-[#111827]">요청을 찾을 수 없습니다</h1>
        <p className="mt-2 text-sm text-[#475569]">
          삭제되었거나 존재하지 않는 영상 요청입니다.
        </p>
        <Link
          href="/requests"
          className="mt-4 inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
        >
          제작 현황으로 이동
        </Link>
      </div>
    );
  }

  if (!canViewRequest(req, currentUser, policy)) {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-4 p-12 text-center">
        <h1 className="text-lg font-bold text-[#111827]">열람 권한이 없습니다</h1>
        <p className="text-sm text-[#475569]">
          현재 권한으로는 본인이 등록한 영상 요청의 진행 현황만 확인할 수 있습니다.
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

  return <RequestProgressView key={req.id} req={req} />;
}

function humanizeProgressText(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .replace(/Kling\s*네이티브\s*한국어\s*음성/gi, "자연어 통합 한국어 음성")
    .replace(/Kling\s*네이티브\s*음성/gi, "자연어 통합 음성")
    .replace(/Kling\s*네이티브/gi, "자연어 통합 한국어 음성")
    .replace(/Kling\s*4\.0(?:\s*Omni)?/gi, "AI 영상 엔진")
    .replace(/\bKling\b/gi, "AI 영상")
    .replace(/외부\s*TTS\s*미사용/gi, "자연어 통합 음성 적용")
    .replace(/FFmpeg\s*실합성\s*완료/gi, "최종 영상·자막 합성 완료")
    .replace(/FFmpeg\s*합성/gi, "최종 영상 합성")
    .replace(/\bFFmpeg\b/gi, "영상 합성 엔진")
    .replace(/자막\s+SRT\b/g, "자막 파일")
    .replace(/\bSRT\b/g, "자막 파일")
    .replace(/자막\s+자막/g, "자막")
    .replace(/\bBGM\b/g, "배경음악");
}

function RequestProgressView({ req }: { req: ContentRequestItem }) {
  const { isMockMode, currentUser, policy, sessionExpired, advanceRequestStep, retryFailedJob } =
    useAppStore();
  const [logsOpen, setLogsOpen] = useState(false);
  const [playingVoice, setPlayingVoice] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const retryingRef = useRef(false);
  const [pollError, setPollError] = useState<{
    message: string;
    terminal?: boolean;
  } | null>(null);
  const [pollTrigger, setPollTrigger] = useState(0);

  const reqId = req.id;
  const isRunning = req.status === "GENERATING" || req.status === "QUEUED";
  const visiblePollError =
    pollError && (pollError.terminal || isRunning) ? pollError.message : null;

  // 5초 주기 자동 폴링 (중복 틱 억제, 연속 일시 장애 안내, 탭 복귀 시 즉시 재조회 — v2.23)
  const currentUserId = currentUser?.id ?? null;
  useEffect(() => {
    if (!reqId || !isRunning || !currentUserId || sessionExpired) return;
    let stopped = false;
    let inFlight = false;
    let consecutiveErrors = 0;
    let activeCtrl: AbortController | null = null;

    const runPoll = () => {
      if (stopped || inFlight || document.visibilityState !== "visible") return;
      inFlight = true;
      const ctrl = new AbortController();
      activeCtrl = ctrl;
      void advanceRequestStep(reqId, ctrl.signal)
        .then((res) => {
          if (stopped || activeCtrl !== ctrl || res?.status === 499) return;
          if (res?.error) {
            consecutiveErrors += 1;
            if (consecutiveErrors >= 2) {
              setPollError({
                message: "서버 연결이 일시적으로 지연되고 있습니다. 자동 재연결을 시도 중입니다.",
              });
            }
            return;
          }
          consecutiveErrors = 0;
          if (!res?.stopPolling) {
            setPollError(null);
            return;
          }
          stopped = true;
          window.clearInterval(timer);
          if (res.status === 404) {
            setPollError({
              message: "진행 상태를 불러올 수 없어 자동 갱신을 중단했습니다.",
              terminal: true,
            });
          } else if (res.status === 403) {
            setPollError({
              message: "이 요청의 진행 상태를 조회할 권한이 없습니다.",
              terminal: true,
            });
          } else {
            // 정상 완료/실패 터미널 전환 시 이전 일시 지연 경고를 정리 (v2.25)
            setPollError(null);
          }
        })
        .finally(() => {
          if (activeCtrl === ctrl) {
            activeCtrl = null;
            inFlight = false;
          }
        });
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        // 모바일 백그라운드 진입 시 정체된 인플라이트 폴링을 중단해 복귀 시 즉시 재조회 가능하게 유지
        activeCtrl?.abort();
        activeCtrl = null;
        inFlight = false;
        return;
      }
      if (document.visibilityState === "visible") {
        runPoll();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    const timer = window.setInterval(runPoll, 5000);
    if (pollTrigger > 0) {
      runPoll();
    }
    return () => {
      stopped = true;
      activeCtrl?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(timer);
    };
  }, [reqId, isRunning, advanceRequestStep, currentUserId, sessionExpired, pollTrigger]);

  useEffect(() => {
    return () => stopVoicePreview();
  }, []);

  const safeSteps: StepState[] = Array.isArray(req.steps) ? req.steps : [];
  const stepByKey = new Map<PipelineStep, StepState>(safeSteps.map((s) => [s.step, s]));
  const runningStep = safeSteps.find((s) => s.status === "RUNNING");
  const failedStep = safeSteps.find((s) => s.status === "FAILED");
  const ttsStep = stepByKey.get("TTS");
  const doneCount = safeSteps.filter((s) => s.status === "DONE").length;
  const estRemainingSec = isRunning ? Math.max(10, (5 - doneCount) * 28) : 0;
  const progressPct = Math.round((doneCount / 5) * 100);
  const canEditThis = canEditRequest(req, currentUser, policy);
  const clipsDone = stepByKey.get("CLIPS")?.status === "DONE";
  const isFreeRetryStep =
    (failedStep?.step === "TTS" && clipsDone) ||
    failedStep?.step === "SUBTITLE" ||
    failedStep?.step === "COMPOSE";
  // 실서버에서는 이미 완료된 컷·무료 재합성 여부를 백엔드가 정확히 판정하므로 목업 모드에서만 클라이언트 사전 차단 적용 (v2.23)
  const overCostLimit = isMockMode && !isFreeRetryStep && req.totalCostUsd >= policy.costLimitUsd;

  const isCompletedVideo =
    req.status === "REVIEW_PENDING" ||
    req.status === "PUBLISH_PENDING" ||
    req.status === "PUBLISH_SCHEDULED" ||
    req.status === "PUBLISHED";

  const canReviewVideo = hasRolePermission(currentUser?.role, "reviewVideo", policy);
  const isPreProduction = req.status === "DRAFT" || req.status === "PROPOSAL_READY";
  const showPipelineProgress = !isPreProduction || doneCount > 0;
  const estDurationGuide =
    req.durationSec <= 10
      ? "10초 실영상은 보통 1~2분 걸립니다."
      : req.durationSec <= 15
        ? "15초 실영상은 보통 2~3분 걸립니다."
        : req.durationSec <= 20
          ? "20초 실영상은 보통 3~4분 걸립니다."
          : `${req.durationSec}초 실영상은 보통 4~6분 걸립니다.`;

  let statusHeadline = "영상 제작이 완료되었습니다";
  let statusSubcopy = canReviewVideo
    ? "최종 영상과 자막 합성이 끝났습니다. 검수실에서 영상을 확인해 주세요."
    : "최종 영상과 자막 합성이 끝났습니다. 완성된 영상을 확인해 보세요.";
  if (req.status === "FAILED" || failedStep) {
    const failedLabel =
      PIPELINE_STEPS.find((p) => p.key === failedStep?.step)?.label ?? "영상 제작";
    statusHeadline = `${failedLabel} 단계에서 중단되었습니다`;
    statusSubcopy =
      failedStep?.error ?? "서버 응답 지연으로 중단되었습니다. 관리자 재시도가 필요합니다.";
  } else if (req.status === "QUEUED") {
    statusHeadline = "제작 대기열에 등록되었습니다";
    statusSubcopy =
      "순차적으로 자동 영상 제작이 시작됩니다. 창을 닫거나 다른 업무를 보셔도 백그라운드에서 계속 진행되며 완료 시 상단 알림으로 안내됩니다.";
  } else if (req.status === "GENERATING" || runningStep) {
    const runningLabel =
      PIPELINE_STEPS.find((p) => p.key === runningStep?.step)?.label ?? "영상 제작";
    statusHeadline = `${runningLabel} 진행 중`;
    statusSubcopy = `${estDurationGuide} 창을 닫거나 다른 메뉴로 이동해도 백그라운드에서 계속 생성되며 완료 시 알림이 도착합니다.`;
  } else if (req.status === "DRAFT") {
    statusHeadline = "작성 중인 초안입니다";
    statusSubcopy = canEditThis
      ? "제작 요청을 완료하면 5단계 자동 영상 제작이 시작됩니다."
      : `${req.requesterName} 담당자가 스튜디오에서 초안을 작성 중입니다. 제작 요청이 접수되면 5단계 자동 생성이 시작됩니다.`;
  } else if (req.status === "PROPOSAL_READY") {
    statusHeadline = canEditThis
      ? "AI 시안 3안이 준비되어 선택을 기다리고 있습니다"
      : "요청자가 AI 대본 시안을 검토 중입니다";
    statusSubcopy = canEditThis
      ? "마음에 드는 시안을 선택하면 최종 영상 제작이 시작됩니다."
      : `${req.requesterName} 담당자가 3가지 대본 시안 중 하나를 확정하면 자동 영상 제작이 시작됩니다.`;
  } else if (req.status === "CANCELED") {
    statusHeadline = "취소된 요청입니다";
    statusSubcopy = "요청이 취소되어 더 이상 제작이 진행되지 않습니다.";
  } else if (req.status === "REJECTED") {
    statusHeadline = "검수 수정 요청(반려) 상태입니다";
    statusSubcopy = "검수 의견을 반영해 내용을 수정한 뒤 재제출해 주세요.";
  }

  const handleVoiceToggle = () => {
    if (playingVoice) {
      stopVoicePreview();
      setPlayingVoice(false);
      return;
    }
    const v = TTS_VOICES.find((x) => x.code === req.ttsVoice) ?? TTS_VOICES[0];
    playVoicePreview(v.code, v.name, {
      audioUrl: ttsStep?.audioPreviewUrl ?? null,
      onStart: () => setPlayingVoice(true),
      onEnd: () => setPlayingVoice(false),
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex min-h-[64px] flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[0.8125rem] text-[#475569]">
            <Link href="/requests" className="hover:text-[#0F172A]">
              제작 현황
            </Link>
            <span aria-hidden="true">/</span>
            <span className="tnum">#{req.id}</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#0F172A]">{req.title}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-[0.8125rem]">
          {isPreProduction && req.totalCostUsd <= 0 ? (
            <span className="rounded-lg bg-[#EEF2F6] px-3.5 py-2 font-medium text-[#475569]">
              제작 요청 전 (비용 미발생)
            </span>
          ) : (
            <span className="tnum rounded-lg bg-[#EEF2F6] px-3.5 py-2 font-semibold text-[#0F172A]">
              추정 비용 {formatKrwApprox(req.totalCostUsd)}{" "}
              <span className="font-normal text-[#475569]">
                ({formatUsd(req.totalCostUsd)} / 상한 {formatUsd(policy.costLimitUsd)})
              </span>
            </span>
          )}
          {IS_DEMO_MODE && isRunning && (
            <button
              type="button"
              onClick={() => void advanceRequestStep(req.id)}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-4 font-semibold hover:bg-[#EEF2F6]"
            >
              <FastForward className="h-4 w-4 text-[#0F3D75]" aria-hidden="true" />
              다음 단계 (개발)
            </button>
          )}
          {req.status === "FAILED" && hasRolePermission(currentUser?.role, "retryFailed", policy) && (
            <button
              type="button"
              disabled={retrying || overCostLimit}
              title={
                overCostLimit
                  ? `요청당 비용 상한(${formatUsd(policy.costLimitUsd)}) 초과로 재시도할 수 없습니다.`
                  : undefined
              }
              onClick={async () => {
                if (retryingRef.current || overCostLimit) return;
                retryingRef.current = true;
                setRetrying(true);
                try {
                  await retryFailedJob(req.id);
                } finally {
                  retryingRef.current = false;
                  setRetrying(false);
                }
              }}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-4 font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <RefreshCw
                aria-hidden="true"
                className={`h-4 w-4 ${retrying ? "animate-spin" : ""}`}
              />
              {overCostLimit
                ? "상한 초과 (재시도 불가)"
                : retrying
                  ? "재시도 요청 중…"
                  : "실패 단계 재시도"}
            </button>
          )}
          {(req.status === "DRAFT" || req.status === "REJECTED") && canEditThis && (
            <Link
              href={`/requests/${req.id}/edit`}
              className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C]"
            >
              {req.status === "REJECTED" ? "수정 · 재제출" : "이어서 작성하기"}{" "}
              <span aria-hidden="true" className="ml-1">
                →
              </span>
            </Link>
          )}
          {req.status === "PROPOSAL_READY" && canEditThis && (
            <Link
              href={`/requests/${req.id}/edit?step=3`}
              className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C]"
            >
              시안 선택하기{" "}
              <span aria-hidden="true" className="ml-1">
                →
              </span>
            </Link>
          )}
          {isPreProduction && !canEditThis && (
            <Link
              href="/requests"
              className="inline-flex h-10 items-center rounded-lg border hairline-strong bg-white px-4 font-semibold text-[#334155] hover:bg-[#F8FAFC]"
            >
              제작 현황으로 돌아가기
            </Link>
          )}
          {isCompletedVideo && (
            <Link
              href={`/requests/${req.id}/review`}
              className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C]"
            >
              {canReviewVideo ? "검수실에서 보기" : "완성 영상 확인하기"}{" "}
              <span aria-hidden="true" className="ml-1">
                →
              </span>
            </Link>
          )}
        </div>
      </div>

      {visiblePollError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-[#92400E]"
        >
          <span>{visiblePollError}</span>
          {isRunning && (
            <button
              type="button"
              onClick={() => {
                setPollError(null);
                setPollTrigger((n) => n + 1);
              }}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-[#92400E] hover:bg-amber-100/60 sm:h-8 sm:min-h-0"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              다시 확인
            </button>
          )}
        </div>
      )}

      {/* Live Status Summary + Connected Horizontal 5-Step Stepper */}
      <div className="surface-panel space-y-6 p-6 [overflow-anchor:none]">
        <div className="flex min-h-[82px] flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5" aria-live="polite" role="status">
            <div className="flex flex-wrap items-center gap-2.5">
              <StatusBadge
                status={req.status}
                extra={showPipelineProgress ? `${doneCount}/5` : undefined}
              />
              {isRunning && (
                <span className="tnum text-[0.8125rem] text-[#475569]">
                  · 약 {estRemainingSec}초 남음
                </span>
              )}
            </div>
            <div className="text-lg font-bold text-[#111827]">{statusHeadline}</div>
            <p className="text-[0.8125rem] text-[#475569]">{statusSubcopy}</p>
          </div>
          {isRunning && !visiblePollError && (
            <div className="flex items-center gap-2 text-[0.8125rem] text-[#475569]">
              <span>5초 자동 갱신</span>
              <InfoTip
                label="진행 상태 자동 갱신"
                align="right"
                text="다른 화면으로 이동해도 상단 바에서 진행 상태를 확인할 수 있습니다. 단계 실패 시 1회 자동 재시도 후 관리자에게 알림이 발송됩니다."
              />
            </div>
          )}
        </div>

        {showPipelineProgress ? (
        /* Connected Horizontal 5-Step Stepper (첫·마지막 원 중심 10%~90% 정확 정렬 — 돌출 원천 제거) */
        <div
          role="progressbar"
          aria-label="영상 제작 5단계 진행률"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          className="relative pt-1"
        >
          <div
            aria-hidden="true"
            className="absolute top-5 right-[10%] left-[10%] h-0.5 overflow-hidden rounded-full bg-[#E2E8F0]"
          >
            <div
              className="h-full bg-[#0F3D75] transition-all duration-300"
              style={{
                width: `${Math.max(
                  0,
                  Math.min(
                    100,
                    ((isRunning || Boolean(failedStep)
                      ? Math.min(4, doneCount)
                      : Math.max(0, doneCount - 1)) /
                      4) *
                      100,
                  ),
                )}%`,
              }}
            />
          </div>
          <ol className="relative grid grid-cols-5 gap-2">
            {PIPELINE_STEPS.map((meta, idx) => {
              const st = stepByKey.get(meta.key);
              const isDone = st?.status === "DONE";
              const isRun = st?.status === "RUNNING";
              const isFail = st?.status === "FAILED";
              return (
                <li key={meta.key} className="flex flex-col items-center text-center">
                  <div
                    className={`flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-bold transition ${
                      isFail
                        ? "border-[#C81E1E] bg-[#FEF2F2] text-[#C81E1E]"
                        : isRun
                          ? "border-[#0F3D75] bg-[#0F3D75] text-white shadow-xs"
                          : isDone
                            ? "border-[#157347] bg-[#157347] text-white"
                            : "border-[#94A3B8] bg-white text-[#475569]"
                    }`}
                  >
                    {isFail ? (
                      <AlertCircle className="h-4 w-4" aria-hidden="true" />
                    ) : isRun ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : isDone ? (
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <span className="tnum">{idx + 1}</span>
                    )}
                  </div>
                  <span
                    className={`mt-2 whitespace-nowrap text-xs font-semibold ${
                      isFail
                        ? "text-[#991B1B]"
                        : isRun
                          ? "text-[#0F3D75]"
                          : isDone
                            ? "text-[#111827]"
                            : "text-[#475569]"
                    }`}
                  >
                    {meta.short}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
        ) : (
          <dl className="grid grid-cols-2 gap-3 rounded-xl border hairline bg-[#F8FAFC] p-4 text-xs sm:grid-cols-4">
            <div>
              <dt className="text-[#64748B]">학과 · 요청자</dt>
              <dd className="mt-1 font-semibold text-[#0F172A]">
                {req.dept} · {req.requesterName}
              </dd>
            </div>
            <div>
              <dt className="text-[#64748B]">영상 규격</dt>
              <dd className="tnum mt-1 font-semibold text-[#0F172A]">
                {req.durationSec}초 · {req.resolution ?? "720p"} · {req.aspectRatio ?? "16:9"}
              </dd>
            </div>
            <div>
              <dt className="text-[#64748B]">희망 배포일</dt>
              <dd className="tnum mt-1 font-semibold text-[#0F172A]">{req.desiredPublishDate}</dd>
            </div>
            <div>
              <dt className="text-[#64748B]">AI 시안 현황</dt>
              <dd className="tnum mt-1 font-semibold text-[#0F172A]">
                {req.proposals.length > 0 ? `${req.proposals.length}개 시안 생성됨` : "작성 중"}
              </dd>
            </div>
          </dl>
        )}
      </div>

      {/* Vertical Pipeline Timeline */}
      {showPipelineProgress && (
      <section className="surface-panel overflow-hidden">
        <div className="flex items-center justify-between border-b hairline px-6 py-4">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-[#111827]">제작 단계별 진행 내역</h2>
            <InfoTip
              label="제작 단계별 진행 내역"
              text="완료된 단계의 대본과 음성은 전체 영상이 끝나기 전에도 각 단계 안에서 바로 미리 확인할 수 있습니다."
            />
          </div>
          <span className="tnum text-xs font-semibold text-[#475569]">
            {doneCount} / 5 완료
          </span>
        </div>

        <ol className="divide-y divide-hairline">
          {PIPELINE_STEPS.map((meta, idx) => {
            const st = stepByKey.get(meta.key);
            const isDone = st?.status === "DONE";
            const isRun = st?.status === "RUNNING";
            const isFail = st?.status === "FAILED";
            const statusText = isFail ? "실패" : isRun ? "진행 중" : isDone ? "완료" : "대기";

            return (
              <li
                key={meta.key}
                className={`px-6 py-4 transition ${
                  isFail
                    ? "bg-[#FEF2F2]/60"
                    : isRun
                      ? "bg-[#0F3D75]/[0.03]"
                      : "bg-white"
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3.5">
                    <div className="mt-0.5 shrink-0">
                      {isFail ? (
                        <AlertCircle className="h-5 w-5 text-[#C81E1E]" aria-hidden="true" />
                      ) : isRun ? (
                        <Loader2 className="h-5 w-5 animate-spin text-[#0F3D75]" aria-hidden="true" />
                      ) : isDone ? (
                        <CheckCircle2 className="h-5 w-5 text-[#157347]" aria-hidden="true" />
                      ) : (
                        <Circle className="h-5 w-5 text-[#64748B]" aria-hidden="true" />
                      )}
                    </div>

                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="tnum text-xs font-bold text-[#475569]">
                          STEP {idx + 1}
                        </span>
                        <span className="text-[0.9375rem] font-bold text-[#111827]">
                          {meta.label.replace(/^\d+\.\s*/, "")}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                            isFail
                              ? "bg-[#FEE2E2] text-[#991B1B]"
                              : isRun
                                ? "bg-[#EBF2FB] text-[#0F3D75]"
                                : isDone
                                  ? "bg-[#E7F5EE] text-[#065F46]"
                                  : "bg-[#F1F5F9] text-[#475569]"
                          }`}
                        >
                          {statusText}
                        </span>
                      </div>

                      {/* 완료 단계에서 결과 요약이 있을 때는 중복 로그 줄을 생략해 정보 밀도 최적화 */}
                      {(!isDone || !st?.previewText) && (
                        <p
                          className={`text-[0.8125rem] leading-relaxed ${
                            isFail ? "font-medium text-[#991B1B]" : "text-[#475569]"
                          }`}
                        >
                          {humanizeProgressText(st?.error ?? st?.log) || "대기 중"}
                        </p>
                      )}

                      {isDone && st?.previewText && (
                        <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2 text-[0.8125rem] leading-relaxed text-[#475569]">
                          <span>{humanizeProgressText(st.previewText)}</span>
                          {meta.key === "TTS" && (Boolean(ttsStep?.audioPreviewUrl) || isMockMode) && (
                            <button
                              type="button"
                              aria-pressed={playingVoice}
                              onClick={handleVoiceToggle}
                              className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition sm:min-h-[32px] ${
                                playingVoice
                                  ? "bg-[#0F3D75] text-white"
                                  : "bg-white text-[#0F3D75] ring-1 ring-[#0F3D75]/30 hover:bg-[#0F3D75]/10"
                              }`}
                            >
                              {playingVoice ? (
                                <>
                                  <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                                  <span>재생 중 · 정지</span>
                                </>
                              ) : (
                                <>
                                  <Play className="h-3 w-3" aria-hidden="true" />
                                  <span>음성 미리듣기</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Metadata: Duration & KRW-first Cost */}
                  <div className="tnum flex shrink-0 items-center gap-3 pl-8 text-xs text-[#475569] sm:flex-col sm:items-end sm:gap-1 sm:pl-0">
                    <span className="font-semibold text-[#111827]">
                      {st && (isDone || isFail) ? (
                        st.costUsd > 0 ? (
                          formatKrwWithUsd(st.costUsd)
                        ) : (
                          "무료"
                        )
                      ) : (
                        <>
                          <span aria-hidden="true">—</span>
                          <span className="sr-only">미산정</span>
                        </>
                      )}
                    </span>
                    <span className="text-[#475569]">
                      {st?.durationSec ? `소요 ${st.durationSec}초` : isRun ? "실행 중" : ""}
                      {st && st.attempts > 0 ? ` · 시도 ${st.attempts}회` : ""}
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </section>
      )}

      {/* Collapsible Raw Step Execution Log */}
      {showPipelineProgress && safeSteps.length > 0 && (
      <section className="surface-panel overflow-hidden">
        <h2>
          <button
            type="button"
            aria-expanded={logsOpen}
            aria-controls="progress-raw-logs"
            onClick={() => setLogsOpen((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-between px-6 py-4 text-sm font-bold text-[#111827] hover:bg-[#F8FAFC]"
          >
            <span>상세 처리 로그</span>
            {logsOpen ? (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </h2>
        {logsOpen && (
          <div
            id="progress-raw-logs"
            className="divide-y divide-hairline border-t hairline px-6 py-2.5 text-[0.8125rem]"
          >
            {safeSteps.map((s) => {
              const meta = PIPELINE_STEPS.find((p) => p.key === s.step);
              const stLabel =
                s.status === "DONE"
                  ? "완료"
                  : s.status === "RUNNING"
                    ? "진행 중"
                    : s.status === "FAILED"
                      ? "실패"
                      : "대기";
              return (
                <div key={s.step} className="flex flex-wrap justify-between gap-2 py-2.5">
                  <span>
                    <strong className="text-[#111827]">{meta?.label ?? s.step}</strong> · {stLabel}{" "}
                    (시도 {s.attempts}회) — {humanizeProgressText(s.error ?? s.log)}
                  </span>
                  <span className="tnum text-[#475569]">
                    {s.costUsd > 0 ? formatKrwWithUsd(s.costUsd) : "무료"}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
      )}
    </div>
  );
}
