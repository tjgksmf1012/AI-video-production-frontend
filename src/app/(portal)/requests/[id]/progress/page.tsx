"use client";

/**
 * S05 제작 진행 현황 화면(`/requests/[id]/progress`).
 *
 * - 전체 시스템에서의 역할:
 *   S03 스튜디오에서 시안을 확정해 제작 요청을 제출한 직후 진입하거나, S04 제작 현황 목록에서
 *   진행·실패·제작 전 요청을 클릭해 진입하는 실시간 파이프라인 추적 화면이다.
 *   5단계 AI 파이프라인(`SCRIPT` → `CLIPS` → `TTS` → `SUBTITLE` → `COMPOSE`)의 상태,
 *   예상 남은 시간, 단계별 소요 시간·추정 비용(KRW 우선 + USD), 완료된 음성 미리듣기, 상세 로그를 보여준다.
 * - URL 파라미터:
 *   - 경로 파라미터 `[id]`: 양의 정수 요청 ID. 유효하지 않거나 권한(403)/미존재(404)/네트워크 오류 시 전용 안내 뷰로 분기.
 * - 역할별 동작:
 *   - 작성자/편집 가능 권한(`canEditRequest`): `DRAFT`/`REJECTED`에서는 '이어서 작성하기·수정/재제출'(`/edit`),
 *     `PROPOSAL_READY`에서는 '시안 선택하기'(`/edit?step=3`) CTA 노출.
 *   - 관리자(`retryFailed` 권한): `FAILED` 상태에서 '실패 단계 재시도' 버튼 제공(목업 모드에서는 비용 상한 초과 사전 차단).
 *   - 검수자(`reviewVideo` 권한) vs 요청자: 완성 후 `REVIEW_PENDING` 이상 상태에서 '검수실에서 보기' 또는 '완성 영상 확인하기'(`/review`)로 연결.
 * - 핵심 UX·안전 규칙:
 *   1) **5초 visibility-aware 자동 폴링**: `QUEUED`/`GENERATING` 중에만 5초 간격으로 폴링하며,
 *      `inFlight` 가드로 중복 틱을 억제한다. 탭이 `hidden`(백그라운드)으로 전환되면 진행 중인 폴링 요청을
 *      `AbortController`로 즉시 중단하고, `visible` 복귀 시 즉시 재조회해 모바일 배터리·연결 정체를 방지한다.
 *   2) **제작 전(Pre-Production) 뷰**: `DRAFT`/`PROPOSAL_READY`이면서 완료 단계가 0건일 때는
 *      빈 5단계 스테퍼 대신 학과·규격·희망 배포일·시안 현황 요약 카드(`<dl>`)를 노출해 혼동을 줄인다.
 *   3) **사용자 친화 로그 치환(`humanizeProgressText`)**: Kling, FFmpeg, SRT, BGM 등 내부 엔진 용어를
 *      대학 교직원·담당자가 바로 이해할 수 있는 자연스러운 한글 문구로 변환한다.
 */
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  FastForward,
  Loader2,
  Play,
  RefreshCw,
  Square,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { StatusBadge } from "@/components/requests/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { ApiError } from "@/lib/api/client";
import { IS_DEMO_MODE, PORTAL_META } from "@/lib/config";
import {
  canEditRequest,
  canViewRequest,
  useAppActions,
  useAuthPolicy,
  useRequestsStore,
} from "@/lib/mock-store";
import { playVoicePreview, stopVoicePreview } from "@/lib/utils/audio-preview";
import { formatKrwApprox, formatKrwWithUsd } from "@/lib/utils/date";
import { hasRolePermission } from "@/lib/utils/permissions";
import {
  PIPELINE_STEPS,
  TTS_VOICES,
  type ContentRequestItem,
  type PipelineStep,
  type StepState,
} from "@/types/domain";

// ==========================================================================
// 1. 페이지 엔트리 및 단건 요청 동기화 게이트(RequestProgressPage)
// ==========================================================================

/**
 * 경로 ID 검증, 실서버 단건 최신 조회, 403/404/네트워크 오류·클라이언트 권한 분기를 처리한 뒤
 * 유효한 요청만 `RequestProgressView`에 전달하는 S05 페이지 엔트리.
 */
export default function RequestProgressPage() {
  const params = useParams<{ id: string }>();
  const { currentUser, isMockMode, policy, sessionExpired } = useAuthPolicy();
  const { requests } = useRequestsStore();
  const { refreshRequest } = useAppActions();

  // 양의 정수 요청 ID 검증(비정상 경로의 불필요한 API 요청 방지)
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
  // 스토어에 이미 캐시된 req가 있으면 즉시 화면을 띄우고 백그라운드 갱신, 없을 때만 스켈레톤 노출
  const fetching = !isMockMode && !req && isValidId && !isCurrentFetch;
  const isForbidden = isCurrentFetch && fetchState.status === "forbidden";
  const isNotFound = isCurrentFetch && fetchState.status === "not_found";
  const isNetworkError = isCurrentFetch && fetchState.status === "network";

  // 요청 ID 전환, 타 탭 계정 전환, 세션 만료 복구(재로그인) 시 즉시 재조회 트리거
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
    if (prevSessionExpired && !sessionExpired) {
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
        if (!active || controller.signal.aborted) return;
        if (loaded) {
          setFetchState({ id: numericId, seq: reloadSeq, status: "ok" });
        } else {
          setFetchState({
            id: numericId,
            seq: reloadSeq,
            status: "network",
            message: "세션이 변경되었거나 최신 진행 현황을 확인하지 못했습니다. 다시 시도해 주세요.",
          });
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
          className="inline-flex min-h-11 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C] sm:h-10 sm:min-h-0"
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
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C] sm:h-10 sm:min-h-0"
          >
            다시 시도
          </button>
          <Link
            href="/requests"
            className="inline-flex min-h-11 items-center rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#334155] hover:bg-[#F8FAFC] sm:h-10 sm:min-h-0"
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
          className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C] sm:h-10 sm:min-h-0"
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
          className="inline-flex min-h-11 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C] sm:h-10 sm:min-h-0"
        >
          내 요청 목록으로
        </Link>
      </div>
    );
  }

  // key={req.id}로 다른 요청 전환 시 폴링·로그 펼침·음성 재생 상태를 완전히 초기화
  return (
    <RequestProgressView
      key={req.id}
      req={req}
      syncError={isNetworkError ? (fetchState.message ?? "최신 진행 현황을 동기화하지 못했습니다.") : null}
      onRetrySync={() => setReloadSeq((prev) => prev + 1)}
    />
  );
}

// ==========================================================================
// 2. 내부 기술 용어 사용자 친화 문구 변환(humanizeProgressText)
// ==========================================================================

/**
 * 백엔드 파이프라인 로그/미리보기 문구에 포함된 내부 엔진명(Kling, FFmpeg, SRT, BGM 등)을
 * 대학 실무자가 직관적으로 이해할 수 있는 한글 표현으로 순화한다.
 */
function humanizeProgressText(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .replace(/Kling\s*네이티브\s*한국어\s*음성/gi, "AI 한국어 음성")
    .replace(/Kling\s*네이티브\s*음성/gi, "AI 한국어 음성")
    .replace(/Kling\s*네이티브/gi, "AI 한국어 음성")
    .replace(/Kling\s*4\.0(?:\s*Omni)?/gi, "AI 영상 생성")
    .replace(/\bKling\b/gi, "AI 영상")
    .replace(/외부\s*TTS\s*미사용/gi, "AI 통합 음성 적용")
    .replace(/\bTTS\b/gi, "한국어 음성")
    .replace(/FFmpeg\s*실합성\s*완료/gi, "최종 영상·자막 합성 완료")
    .replace(/FFmpeg\s*합성/gi, "최종 영상 합성")
    .replace(/\bFFmpeg\b/gi, "영상 마무리 합성")
    .replace(/자막\s+SRT\b/g, "자막 파일")
    .replace(/\bSRT\b/g, "자막 파일")
    .replace(/자막\s+자막/g, "자막")
    .replace(/\bBGM\b/g, "배경음악")
    .replace(/(\d+)\s*개\s*컷/g, "$1개 장면")
    .replace(/(\d+)\s*컷/g, "$1장면")
    .replace(/파이프라인/g, "제작 과정")
    .replace(/\bnavy_bar\b/gi, "충남 블루")
    .replace(/\bhighlight_yellow\b/gi, "옐로")
    .replace(/\bclean_white\b/gi, "화이트")
    .replace(/\bcampus_bright\b/gi, "밝은 캠퍼스")
    .replace(/\bacoustic_calm\b/gi, "차분한 어쿠스틱")
    .replace(/\btrendy_beat\b/gi, "경쾌한 리듬")
    .replace(/\bwarm_acoustic\b/gi, "따뜻한 어쿠스틱")
    .replace(/\bcalm_piano\b/gi, "잔잔한 피아노")
    .replace(/\btrendy_pop\b/gi, "경쾌한 팝")
    .replace(/프롬프트/g, "영상 기획안");
}

// ==========================================================================
// 3. 실시간 파이프라인 뷰(RequestProgressView) 및 5초 visibility-aware 폴링
// ==========================================================================

/**
 * 단건 영상 요청의 5단계 진행 현황을 렌더링하고, 생성 중(`QUEUED`/`GENERATING`)일 때
 * 5초 주기의 가시성 인지(visibility-aware) 자동 폴링을 관리하는 핵심 뷰 컴포넌트.
 */
function RequestProgressView({
  req,
  syncError,
  onRetrySync,
}: {
  req: ContentRequestItem;
  syncError?: string | null;
  onRetrySync?: () => void;
}) {
  const { isMockMode, currentUser, policy, sessionExpired } = useAuthPolicy();
  const { advanceRequestStep, retryFailedJob, cancelRequest } = useAppActions();
  const [logsOpen, setLogsOpen] = useState(false);
  const [playingVoice, setPlayingVoice] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  // 실패 재시도 버튼 연타로 중복 작업이 큐에 쌓이는 것을 방지하는 동기 가드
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

  // 5초 주기 자동 폴링 (중복 틱 억제, 2회 연속 일시 장애 시 경고 배너, 탭 복귀 시 즉시 재조회 — v2.23)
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
          // 499는 클라이언트 AbortController 취소이므로 오류 카운트에 포함하지 않는다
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
    // 사용자가 '다시 확인' 버튼을 눌렀을 때(pollTrigger > 0)는 5초를 기다리지 않고 즉시 1회 폴링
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

  // 화면 이탈 시 재생 중인 음성 미리듣기 오디오를 즉시 정지해 잔류 사운드 방지
  useEffect(() => {
    return () => stopVoicePreview();
  }, []);

  // ==========================================================================
  // 4. 파이프라인 진행률 · 비용 상한 재시도 가드 · 상태별 헤드라인 계산
  // ==========================================================================

  const safeSteps: StepState[] = Array.isArray(req.steps) ? req.steps : [];
  const stepByKey = new Map<PipelineStep, StepState>(safeSteps.map((s) => [s.step, s]));
  const runningStep = safeSteps.find((s) => s.status === "RUNNING");
  const failedStep = safeSteps.find((s) => s.status === "FAILED");
  const ttsStep = stepByKey.get("TTS");
  const doneCount = safeSteps.filter((s) => s.status === "DONE").length;
  const progressPct = Math.round((doneCount / 5) * 100);
  const canEditThis = canEditRequest(req, currentUser, policy);
  const canCancelQueued =
    req.status === "QUEUED" &&
    hasRolePermission(currentUser?.role, "createRequest", policy) &&
    (currentUser?.role === "ADMIN" || req.requesterId === currentUser?.id);
  const canCreateRequest = hasRolePermission(currentUser?.role, "createRequest", policy);
  const clipsDone = stepByKey.get("CLIPS")?.status === "DONE";
  // 대본·음성·자막·최종 합성 단계 실패는 추가 유료 영상 생성 없이 무료 재시도 가능
  const isFreeRetryStep =
    failedStep?.step === "TTS" ||
    failedStep?.step === "SUBTITLE" ||
    failedStep?.step === "COMPOSE";
  // 실서버에서는 이미 완료된 컷·무료 재합성 여부를 백엔드가 정확히 판정하므로 목업 모드에서만 클라이언트 사전 차단 적용 (v2.23)
  const overCostLimit = isMockMode && !isFreeRetryStep && req.totalCostUsd >= policy.costLimitUsd;
  const estRemainingLabel =
    req.status === "QUEUED"
      ? "대기열 순번 대기 중"
      : clipsDone
        ? "마무리 단계 (약 30초 내외)"
        : req.durationSec <= 10
          ? "약 1~2분 소요 예정"
          : req.durationSec <= 15
            ? "약 2~3분 소요 예정"
            : req.durationSec <= 20
              ? "약 3~4분 소요 예정"
              : "약 4~6분 소요 예정";

  const isCompletedVideo =
    req.status === "REVIEW_PENDING" ||
    req.status === "PUBLISH_PENDING" ||
    req.status === "PUBLISH_SCHEDULED" ||
    req.status === "PUBLISHED";

  const canReviewVideo = hasRolePermission(currentUser?.role, "reviewVideo", policy);
  // 제작 요청 제출 전(DRAFT/PROPOSAL_READY)에는 파이프라인 단계가 없으므로 요약 카드(Pre-Production 뷰)로 전환
  const isPreProduction = req.status === "DRAFT" || req.status === "PROPOSAL_READY";
  const showPipelineProgress = !isPreProduction || doneCount > 0;
  const estDurationGuide =
    req.durationSec <= 10
      ? "10초 영상은 보통 1~2분 걸립니다."
      : req.durationSec <= 15
        ? "15초 영상은 보통 2~3분 걸립니다."
        : req.durationSec <= 20
          ? "20초 영상은 보통 3~4분 걸립니다."
          : `${req.durationSec}초 영상은 보통 4~6분 걸립니다.`;

  // 현재 요청 상태 및 실패/실행 단계에 따라 상단 요약 카드의 제목과 안내 문구를 결정
  let statusHeadline = "영상 제작이 완료되었습니다";
  let statusSubcopy = canReviewVideo
    ? "최종 영상과 자막 합성이 끝났습니다. 검수실에서 영상을 확인해 주세요."
    : "최종 영상과 자막 합성이 끝났습니다. 완성된 영상을 확인해 보세요.";
  if (req.status === "FAILED" || failedStep) {
    const failedLabel = (
      PIPELINE_STEPS.find((p) => p.key === failedStep?.step)?.label ?? "영상 제작"
    ).replace(/^\d+\.\s*/, "");
    statusHeadline = `${failedLabel} 단계에서 중단되었습니다`;
    statusSubcopy = failedStep?.error
      ? humanizeProgressText(failedStep.error)
      : "서버 응답 지연으로 중단되었습니다. 관리자가 실패 단계를 다시 시도하거나 복제해 새로 만들 수 있습니다.";
  } else if (req.status === "QUEUED") {
    statusHeadline = "제작 순서 대기 중입니다";
    statusSubcopy =
      "순차적으로 자동 영상 제작이 시작됩니다. 화면을 닫거나 다른 업무를 보셔도 자동으로 계속 제작되며 완료 시 상단 알림으로 안내됩니다.";
  } else if (req.status === "GENERATING" || runningStep) {
    const runningLabel = (
      PIPELINE_STEPS.find((p) => p.key === runningStep?.step)?.label ?? "영상 제작"
    ).replace(/^\d+\.\s*/, "");
    statusHeadline = `${runningLabel} 진행 중`;
    statusSubcopy = `${estDurationGuide} 화면을 닫거나 다른 메뉴로 이동해도 자동으로 계속 제작되며 완료 시 알림이 도착합니다.`;
  } else if (req.status === "DRAFT") {
    statusHeadline = "작성 중인 초안입니다";
    statusSubcopy = canEditThis
      ? "제작 요청을 완료하면 5단계 자동 영상 제작이 시작됩니다."
      : `${req.requesterName} 담당자가 스튜디오에서 초안을 작성 중입니다. 제작 요청이 접수되면 5단계 자동 생성이 시작됩니다.`;
  } else if (req.status === "PROPOSAL_READY") {
    statusHeadline = canEditThis
      ? "3가지 대본 시안이 준비되어 선택을 기다리고 있습니다"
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

  /** 완료된 TTS 단계의 생성 음성(또는 목업 샘플 음성)을 재생·정지 토글한다. */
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

  // ==========================================================================
  // 5. 화면 렌더링 (헤더/액션 · 5단계 수평 스테퍼/프리-프로덕션 · 단계 타임라인 · 상세 로그)
  // ==========================================================================

  return (
    <div className="space-y-6">
      {/* 상단 브레드크럼·요청 제목·추정 비용 배지 및 상태/권한별 주요 액션 버튼 */}
      <div className="flex min-h-[64px] flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[0.8125rem] text-[#475569]">
            <Link
              href="/requests"
              className="inline-flex min-h-11 items-center hover:text-[#0F172A] sm:min-h-0"
            >
              제작 현황
            </Link>
            <span aria-hidden="true">/</span>
            <span className="tnum">{`#${req.id}`}</span>
          </div>
          <h1 className="mt-1 break-words text-2xl font-bold tracking-tight text-[#0F172A]">
            {req.title}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-[0.8125rem]">
          {isPreProduction && req.totalCostUsd <= 0 ? (
            <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-[#475569]">
              제작 요청 전 · 비용 미발생
            </span>
          ) : (
            <span className="tnum inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-[#0F172A]">
              추정 비용 {formatKrwApprox(req.totalCostUsd)}{" "}
              <span className="ml-1 font-normal text-[#475569]">
                (상한 {formatKrwApprox(policy.costLimitUsd)})
              </span>
            </span>
          )}
          {canCancelQueued && (
            <button
              type="button"
              disabled={canceling}
              onClick={() => setCancelConfirmOpen(true)}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-red-200 bg-white px-4 font-semibold text-[#C81E1E] hover:bg-red-50 disabled:opacity-45 sm:h-10 sm:min-h-0"
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
              {canceling ? "취소 중…" : "대기 취소"}
            </button>
          )}
          {IS_DEMO_MODE && isRunning && (
            <button
              type="button"
              onClick={() => void advanceRequestStep(req.id)}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-4 font-semibold hover:bg-[#EEF2F6] sm:h-10 sm:min-h-0"
            >
              <FastForward className="h-4 w-4 text-[#0F3D75]" aria-hidden="true" />
              다음 단계 (시연)
            </button>
          )}
          {req.status === "FAILED" && hasRolePermission(currentUser?.role, "retryFailed", policy) && (
            <button
              type="button"
              disabled={retrying || overCostLimit}
              title={
                overCostLimit
                  ? `요청당 비용 상한(${formatKrwApprox(policy.costLimitUsd)}) 초과로 재시도할 수 없습니다.`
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
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-4 font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-45 sm:h-10 sm:min-h-0"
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
          {req.status === "FAILED" && !hasRolePermission(currentUser?.role, "retryFailed", policy) && (
            <>
              {canCreateRequest && (
                <Link
                  href={`/requests/new?duplicate=${req.id}`}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#0F3D75] px-4 font-semibold text-white hover:bg-[#0A2E5C] sm:h-10 sm:min-h-0"
                >
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>복제해서 새로 시도</span>
                </Link>
              )}
              <Link
                href="/requests"
                className="inline-flex min-h-11 items-center rounded-lg border hairline-strong bg-white px-4 font-semibold text-[#334155] hover:bg-[#F8FAFC] sm:h-10 sm:min-h-0"
              >
                제작 현황으로
              </Link>
            </>
          )}
          {(req.status === "DRAFT" || req.status === "REJECTED") && canEditThis && (
            <Link
              href={`/requests/${req.id}/edit`}
              className="inline-flex min-h-11 items-center rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] sm:h-10 sm:min-h-0"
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
              className="inline-flex min-h-11 items-center rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] sm:h-10 sm:min-h-0"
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
              className="inline-flex min-h-11 items-center rounded-lg border hairline-strong bg-white px-4 font-semibold text-[#334155] hover:bg-[#F8FAFC] sm:h-10 sm:min-h-0"
            >
              제작 현황으로 돌아가기
            </Link>
          )}
          {isCompletedVideo && (
            <Link
              href={`/requests/${req.id}/review`}
              className="inline-flex min-h-11 items-center rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] sm:h-10 sm:min-h-0"
            >
              {canReviewVideo ? "검수실에서 보기" : "완성 영상 확인하기"}{" "}
              <span aria-hidden="true" className="ml-1">
                →
              </span>
            </Link>
          )}
        </div>
      </div>

      {syncError && !visiblePollError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-[#92400E]"
        >
          <span>{syncError}</span>
          {onRetrySync && (
            <button
              type="button"
              onClick={onRetrySync}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-[#92400E] hover:bg-amber-100/60 sm:h-8 sm:min-h-0"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              다시 불러오기
            </button>
          )}
        </div>
      )}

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

      {/* 실시간 상태 요약 + 5단계 수평 스테퍼 (제작 전 초안/시안 단계에서는 요청 요약 카드로 전환) */}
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
                  · {estRemainingLabel}
                </span>
              )}
            </div>
            <h2 className="text-lg font-bold text-[#111827]">{statusHeadline}</h2>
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
        /* 5단계 연결형 수평 스테퍼 (첫·마지막 원 중심 10%~90% 정확 정렬로 연결선 돌출 원천 제거) */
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
                {req.durationSec}초 ·{" "}
                {(req.resolution ?? "720p") === "1080p" ? "고화질 (1080p)" : "표준 (720p)"} ·{" "}
                {(req.aspectRatio ?? "16:9") === "9:16" ? "세로형 (9:16)" : "가로형 (16:9)"}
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

      {/* 5단계 세로 타임라인: 단계별 상태·순화 로그·음성 미리듣기·소요 시간 및 원화 우선 비용 */}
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
                          {`${idx + 1}단계`}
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

                  {/* 우측 메타데이터: 원화 우선 비용(USD 병기)·소요 시간·시도 횟수 */}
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
                      {[
                        st?.durationSec ? `소요 ${st.durationSec}초` : isRun ? "실행 중" : "",
                        st && st.attempts > 0 ? `시도 ${st.attempts}회` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </section>
      )}

      {/* 접이식 상세 처리 로그 (사용자 친화 용어로 치환된 단계별 시도/비용 원시 내역) */}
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
            <span>단계별 상세 처리 내역</span>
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

      <ConfirmDialog
        open={cancelConfirmOpen}
        onClose={() => {
          if (!canceling) setCancelConfirmOpen(false);
        }}
        title="대기 중인 영상 제작을 취소하시겠습니까?"
        message={
          isMockMode
            ? `‘${req.title}’ 제작 대기를 취소합니다. 취소 직후 상단 알림에서 되돌릴 수 있습니다.`
            : `‘${req.title}’ 제작 대기를 취소합니다. 취소된 요청은 되돌릴 수 없으며, 필요 시 복제해 다시 요청해야 합니다.`
        }
        confirmLabel="대기 취소"
        danger
        onConfirm={async () => {
          setCanceling(true);
          try {
            await cancelRequest(req.id);
            setCancelConfirmOpen(false);
          } finally {
            setCanceling(false);
          }
        }}
      />
    </div>
  );
}
