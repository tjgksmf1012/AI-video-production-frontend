"use client";

/**
 * S06 영상 검수실 페이지 (`/requests/[id]/review`).
 *
 * 전체 시스템에서 AI 홍보영상 제작이 완료된 뒤 검수자·관리자·요청자가 완성본을 확인하고
 * 자막/엔딩카드 수정, 부분·전체 재생성, 최종 승인 또는 반려 의사결정을 내리는 핵심 작업 공간이다.
 *
 * [연결 흐름]
 * - 앞단: 제작 현황 목록(`/requests`), 생성 진행 현황(`/requests/[id]/progress`),
 *         스튜디오 편집(`/requests/[id]/edit`)
 * - 스토어/API: `useAppStore` (`refreshRequest`, `updateSubtitlesLightweight`, `submitReview`,
 *               `requestPartialRegen`, `resolveVideoDownloadUrl`), 권한(`canViewRequest`,
 *               `canEditRequest`, `hasRolePermission`), 운영 정책(`policy`)
 * - 뒷단: 승인 시 배포 관리(`/publications`, 관리자) 또는 검수 대기열 다음 건(`/requests/{id}/review`),
 *         재생성 요청 시 진행 현황(`/requests/[id]/progress`), 배포 완료 시 공개 뷰어(`/shorts/[id]`)
 *
 * [핵심 아키텍처 및 안전장치]
 * 1. 진입·제작 전 구제 가드(`RequestReviewPage`): URL ID 검증, 단건 조회(`AbortController` + 세션 복구 재시도),
 *    403/404/네트워크 오류 처리, 열람 권한 2차 검증, 완성 버전이 없는 제작 전 상태(`DRAFT`~`CANCELED`) 구제 안내.
 * 2. 검수 대기열 연속 내비게이션(`reviewQueue`): `REVIEW_PENDING`이면서 열람 가능한 요청만 모아
 *    드롭다운 및 이전/다음 건 버튼으로 목록 복귀 없이 연속 검수 지원.
 * 3. 버전 전환(`v1 ↔ v2 ↔ v3+`) + V8 시나리오 스냅샷(`planSnapshot`) 비교 + 인라인/2줄 단어 Diff:
 *    이전 버전 재생·비교는 읽기 전용으로 격리하고, 컷별 대본·연출 프롬프트와 자막 변경점을 하이라이트.
 * 4. 무료($0) 자막 · 스타일 · 공식 엔딩카드 · 음성 싱크 자동 정렬 재인코딩:
 *    텍스트·화자·시점·스타일(`none` 포함)·엔딩카드 편집과 실시간 유효성 검증(`subtitleValidationError`)을 거쳐
 *    추가 비용 없이 FFmpeg 경량 재합성을 수행.
 * 5. 영상 재생성 스튜디오 — 방안 A(5초 컷 부분 교체) vs 방안 B(전체 2차 연속 개편) + 고급 옵션:
 *    어색한 컷만 최소 비용으로 교체하거나 전체 복장·톤을 2차 버전으로 개편하며, 건당 한도(`costLimitUsd`)를
 *    센트 단위 정수 비교로 사전 차단.
 * 6. 미저장 자막 이탈 보호 가드: `cuesDirty` 상태에서 브라우저 종료(`beforeunload`), 링크 클릭(캡처 단계),
 *    프로그래밍 이동(`BEFORE_NAVIGATE_EVENT`), 뒤로가기(`popstate` 센티넬), 버전 전환, 승인·반려·재생성을
 *    가로채어 "반영 후 진행 / 버리고 진행" 확인 모달로 데이터 유실 방지.
 * 7. 승인·반려·유료 재생성 안전장치 & 상호 배타적 UX:
 *    본인 요청 자가 승인 차단(`isSelfOwnRequest`, 관리자 제외), 최신 버전 전용 액션 제한,
 *    재생성 탭(`regen`)과 반려 패널(`reject`)의 상호 배타 전환, 1클릭 오승인 방지 최종 확인 모달,
 *    `Ref` 기반 중복 제출 잠금.
 */

import {
  ArrowDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Maximize2,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { StatusBadge } from "@/components/requests/status-badge";
import { TvcfTemplatePicker } from "@/components/requests/tvcf-template-picker";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { SubtitleStyleSelect } from "@/components/ui/subtitle-style-select";
import { resolveMediaUrl, PORTAL_META } from "@/lib/config";
import { ApiError } from "@/lib/api/client";
import {
  canEditRequest,
  canViewRequest,
  useAppActions,
  useAuthPolicy,
  useRequestsStore,
  useToast,
} from "@/lib/mock-store";
import { copyToClipboard } from "@/lib/utils/clipboard";
import {
  formatDurationTimecode,
  formatKrwApprox,
  formatPreciseTimecode,
  formatUsd,
} from "@/lib/utils/date";
import { diffWords, shouldUseTwoLineDiff } from "@/lib/utils/diff";
import {
  buildUploadCaptionText,
  downloadSubtitleSrt,
  downloadVideoAsset,
} from "@/lib/utils/download";
import { BEFORE_NAVIGATE_EVENT } from "@/lib/utils/nav-guard";
import { hasRolePermission } from "@/lib/utils/permissions";
import {
  BGM_PRESETS,
  calcVideoClipsCostUsd,
  CNSU_DEPARTMENTS,
  getCutCountForDuration,
  normalizeSubtitleStyleCode,
  REJECT_REASONS,
  VIDEO_CUT_SEC,
  type AspectRatioCode,
  type BgmPresetCode,
  type ContentRequestItem,
  type RejectReasonCode,
  type SubtitleCue,
  type SubtitleStyleCode,
  type TvcfBeatSpec,
  type TvcfTemplateCode,
  type VideoResolution,
} from "@/types/domain";

// ==========================================================================
// 1. 상수 및 WebVTT 자막 생성 유틸리티
// ==========================================================================

/** 플레이어 배속 순환 버튼에서 지원하는 재생 속도 목록 */
const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
type PlaybackRate = (typeof PLAYBACK_RATES)[number];

/** 초 단위 실수를 WebVTT 표준 타임스탬프(`HH:MM:SS.mmm`) 문자열로 변환한다. */
function formatVttTimestamp(sec: number): string {
  const totalMs = Math.max(0, Math.round((Number.isFinite(sec) ? sec : 0) * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const wholeSec = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(wholeSec).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

/**
 * 자막 텍스트·화자·장면 라벨에 허용하지 않는 ASCII 제어 문자 패턴.
 * 개행(\n, \r)과 탭(\t)을 제외한 제어 문자는 FFmpeg ASS/SRT/WebVTT 파싱 오류를 유발할 수 있어 차단한다.
 */
const DISALLOWED_SUBTITLE_CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const DISALLOWED_SUBTITLE_CTRL_GLOBAL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/**
 * 자막 큐 배열을 HTML5 `<track>` 요소에 연결할 WebVTT 텍스트로 직렬화한다.
 * WebVTT 타임코드 구분자(`-->`)가 본문에 포함되면 파서가 깨지므로 화살표(`→`)로 치환하고 개행은 공백으로 정규화한다.
 */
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

// ==========================================================================
// 2. 페이지 진입 래퍼 — 단건 조회 · 권한 · 제작 전 구제 가드 (RequestReviewPage)
// ==========================================================================

/**
 * S06 검수실 최상위 진입 컴포넌트.
 *
 * URL 파라미터 검증 → 단건 API 최신화 → 오류/권한/제작 전 상태 분기 처리를 담당하며,
 * 실제로 검수 가능한 영상이 준비된 경우에만 본체(`ReviewWorkspace`)를 마운트한다.
 */
export default function RequestReviewPage() {
  const params = useParams<{ id: string }>();
  const { currentUser, isMockMode, policy, sessionExpired } = useAuthPolicy();
  const { requests } = useRequestsStore();
  const { refreshRequest } = useAppActions();
  // URL 경로 파라미터는 양의 안전 정수만 허용해 비정상 문자열/음수 ID 요청을 사전 차단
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

  // 요청 ID 변경, 로그인 사용자 전환, 세션 만료 복구 시 즉시 최신 단건 조회를 재실행하기 위해 reloadSeq 증가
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

  // 실서버 모드에서 단건 요청 최신화 (빠른 대기열 이동 시 이전 응답이 덮어쓰지 않도록 AbortController로 취소)
  useEffect(() => {
    if (isMockMode || !isValidId) return;
    const controller = new AbortController();
    let active = true;
    (async () => {
      try {
        const loaded = await refreshRequest(numericId, controller.signal, { throwOnError: true });
        if (active && loaded) {
          setFetchState({ id: numericId, seq: reloadSeq, status: "ok" });
        } else if (active && !controller.signal.aborted) {
          // v6.1: 세션 재하이드레이션 등으로 null 반환 시 무한 스켈레톤 정지 방지
          setFetchState({
            id: numericId,
            seq: reloadSeq,
            status: "network",
            message: "세션이 갱신되었습니다. 다시 불러오기 버튼을 눌러 주세요.",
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

  // 현재 상태(오류/권한/요청 제목/사용자 역할)에 맞춰 브라우저 탭 제목을 동적으로 갱신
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

  // --- 가드 1: 초기 단건 조회 로딩 스켈레톤 ---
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

  // --- 가드 2: 서버 403 응답 (열람 권한 없음) ---
  if (isForbidden) {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-4 p-10 text-center">
        <h1 className="text-lg font-bold text-[#0F172A]">열람 권한이 없는 영상입니다</h1>
        <p className="text-sm leading-relaxed text-[#475569]">
          본인 또는 소속 학과에서 요청한 영상만 확인할 수 있습니다.
          <br />
          권한이 필요한 경우 충남도립대학교 관리자({PORTAL_META.phone})에 문의해 주세요.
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

  // --- 가드 3: 네트워크 오류 (캐시된 요청이 없을 때 재시도 UI 제공) ---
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

  // --- 가드 4: 잘못된 ID 또는 삭제된 요청(404) ---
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

  // --- 가드 5: 클라이언트 정책 기반 열람 권한 2차 검증 (Mock 모드·캐시 접근 방어) ---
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

  // --- 가드 6: 완성된 영상 버전이 아직 없는 제작 전 상태 구제 화면 ---
  // 직접 URL 입력·북마크로 검수실에 들어온 경우 스튜디오(작성/시안 선택) 또는 진행 현황으로 자연스럽게 안내한다.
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

  // 요청 ID만 key로 고정해 백그라운드 버전 갱신 시 편집 중이던 자막이 강제 언마운트·유실되지 않게 보호
  return <ReviewWorkspace key={req.id} req={req} />;
}

// ==========================================================================
// 3. 메인 검수 워크스페이스 — 상태 선언 · 자막 Dirty 판정 · 실시간 유효성 검증
// ==========================================================================

/**
 * 실제 검수 작업(영상 재생, 버전 비교, 무료 자막·엔딩카드 편집, 부분/전체 재생성, 승인·반려)을 수행하는 본체 컴포넌트.
 */
function ReviewWorkspace({ req }: { req: ContentRequestItem }) {
  const router = useRouter();
  const pathname = usePathname();
  const { currentUser, isMockMode, policy } = useAuthPolicy();
  const { requests, dashboardSummary } = useRequestsStore();
  const {
    refreshRequest,
    recomposeMotionLightweight,
    exportAspectRatioLightweight,
    cloneRequestForDepartment,
    runVersionQaLightweight,
    submitReview,
    requestPartialRegen,
    resolveVideoDownloadUrl,
  } = useAppActions();
  const { showToast } = useToast();

  // --- 버전 · 미디어 재생 · 자막 초안 상태 ---
  const latestVersionObj = req.versions[req.versions.length - 1];
  const latestVersionNum = latestVersionObj?.version ?? req.currentVersion;
  const latestCues = useMemo(() => latestVersionObj?.cues ?? [], [latestVersionObj]);
  const [trackedLatestVer, setTrackedLatestVer] = useState<number>(latestVersionNum);
  const [selectedVersion, setSelectedVersion] = useState<number>(latestVersionNum);
  const selectedVersionObjEarly =
    req.versions.find((v) => v.version === selectedVersion) ?? latestVersionObj;
  const selectedVersionCues = useMemo(
    () => selectedVersionObjEarly?.cues ?? latestCues,
    [selectedVersionObjEarly, latestCues],
  );
  // v6.0: 멀티포맷(16:9 v1 + 9:16 v2) 공존 시 각 화면비별 최신 버전은 모두 독립 무료($0) 리마스터 가능!
  const isLatestForItsAspect = useMemo(() => {
    const selAspect =
      selectedVersionObjEarly?.motionSpec?.aspectRatio === "9:16" ||
      selectedVersionObjEarly?.motionSpec?.aspectRatio === "16:9"
        ? selectedVersionObjEarly.motionSpec.aspectRatio
        : (req.aspectRatio ?? "16:9");
    let maxVerForAspect = selectedVersion;
    for (const v of req.versions) {
      const va =
        v.motionSpec?.aspectRatio === "9:16" || v.motionSpec?.aspectRatio === "16:9"
          ? v.motionSpec.aspectRatio
          : (req.aspectRatio ?? "16:9");
      if (va === selAspect && v.version > maxVerForAspect) {
        maxVerForAspect = v.version;
      }
    }
    return selectedVersion >= maxVerForAspect;
  }, [req.versions, req.aspectRatio, selectedVersion, selectedVersionObjEarly]);
  const [videoLoadErrorUrl, setVideoLoadErrorUrl] = useState<string | null>(null);
  const [thumbLoadErrorUrl, setThumbLoadErrorUrl] = useState<string | null>(null);
  const [reloadingMedia, setReloadingMedia] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<PlaybackRate>(1);
  const [currentSec, setCurrentSec] = useState(0);
  // draftCues는 최신 버전 자막의 편집본, cueTimeDrafts는 소수점/빈칸 입력 중인 시점 필드의 원문 버퍼
  const [draftCues, setDraftCues] = useState<SubtitleCue[] | null>(null);
  const [cueTimeDrafts, setCueTimeDrafts] = useState<Record<string, string>>({});

  // 백그라운드 새로고침 등으로 최신 버전 번호가 갱신되면 선택 버전과 미저장 초안을 최신본 기준으로 동기화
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

  const editedCues = draftCues ?? selectedVersionCues;

  const [draftSubtitleStyle, setDraftSubtitleStyle] = useState<SubtitleStyleCode | null>(null);
  const [draftTvcfTemplate, setDraftTvcfTemplate] = useState<TvcfTemplateCode | null>(null);
  const [draftTvcfBgm, setDraftTvcfBgm] = useState<BgmPresetCode | "">("");
  const [draftColorLook, setDraftColorLook] = useState<string>("");
  const [draftUpscale1080p, setDraftUpscale1080p] = useState<boolean | null>(null);
  const [draftFoleyEnabled, setDraftFoleyEnabled] = useState<boolean | null>(null);
  const [draftBeats, setDraftBeats] = useState<TvcfBeatSpec[] | null>(null);
  const [draftEndingFields, setDraftEndingFields] = useState<{
    headline?: string;
    subline?: string;
    ctaLine?: string;
  } | null>(null);
  const [showBeatEditor, setShowBeatEditor] = useState(false);
  const [showEndingEditor, setShowEndingEditor] = useState(false);
  const [showSafeZoneOverlay, setShowSafeZoneOverlay] = useState(false);
  const [exportingAspect, setExportingAspect] = useState(false);
  const [cloneDeptModalOpen, setCloneDeptModalOpen] = useState(false);
  const [cloneTargetDept, setCloneTargetDept] = useState<string>(
    CNSU_DEPARTMENTS.find((d) => d !== req.dept && d !== "충남도립대학교") ?? "컴퓨터공학과",
  );
  const [cloningDept, setCloningDept] = useState(false);
  const [recomposingMotion, setRecomposingMotion] = useState(false);
  const [runningQa, setRunningQa] = useState(false);
  const [draftEndingCard, setDraftEndingCard] = useState<boolean | null>(null);
  const [discardDraftsOnApprove, setDiscardDraftsOnApprove] = useState(false);
  // 실제 <video> 메타데이터 로드 완료 후 확정된 실측 영상 길이 (URL별로 묶어 버전 전환 시 오래된 길이 잔존 방지)
  const [mediaDuration, setMediaDuration] = useState<{ url: string; sec: number } | null>(null);
  const effectiveSubtitleStyle: SubtitleStyleCode = normalizeSubtitleStyleCode(
    draftSubtitleStyle ?? req.subtitleStyle ?? "cinema_white",
  );
  const effectiveTvcfTemplate: TvcfTemplateCode =
    draftTvcfTemplate ?? req.tvcfTemplate ?? "none";
  const effectiveEndingCard: boolean =
    draftEndingCard !== null ? draftEndingCard : Boolean(req.includeEndingCard);

  // v5.0 통합 리마스터 Dirty 판정: 자막·타임코드·스타일·TVCF 템플릿·색보정·1080p·BGM·Foley·커스텀 비트·엔딩카드 모두 추적
  const cuesDirty = useMemo(() => {
    if (
      draftSubtitleStyle &&
      normalizeSubtitleStyleCode(draftSubtitleStyle) !==
        normalizeSubtitleStyleCode(req.subtitleStyle ?? "cinema_white")
    ) {
      return true;
    }
    if (draftEndingCard !== null && draftEndingCard !== Boolean(req.includeEndingCard)) {
      return true;
    }
    if (draftTvcfTemplate !== null && draftTvcfTemplate !== (req.tvcfTemplate ?? "none")) {
      return true;
    }
    if (draftTvcfBgm !== "") return true;
    if (draftColorLook !== "") return true;
    if (draftUpscale1080p !== null) return true;
    if (draftFoleyEnabled !== null) return true;
    if (draftBeats !== null) return true;
    if (draftEndingFields !== null) return true;
    if (Object.keys(cueTimeDrafts).length > 0) {
      for (const [k, raw] of Object.entries(cueTimeDrafts)) {
        const [idxStr, field] = k.split("-");
        const orig = selectedVersionCues[Number(idxStr)];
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
    if (draftCues.length !== selectedVersionCues.length) return true;
    return draftCues.some(
      (c, i) =>
        c.text.trim() !== (selectedVersionCues[i]?.text ?? "").trim() ||
        (c.speaker ?? "").trim() !== (selectedVersionCues[i]?.speaker ?? "").trim() ||
        Math.abs(c.startSec - (selectedVersionCues[i]?.startSec ?? 0)) > 0.01 ||
        Math.abs(c.endSec - (selectedVersionCues[i]?.endSec ?? 0)) > 0.01,
    );
  }, [
    draftCues,
    cueTimeDrafts,
    selectedVersionCues,
    draftSubtitleStyle,
    req.subtitleStyle,
    draftEndingCard,
    req.includeEndingCard,
    draftTvcfTemplate,
    req.tvcfTemplate,
    draftTvcfBgm,
    draftColorLook,
    draftUpscale1080p,
    draftFoleyEnabled,
    draftBeats,
    draftEndingFields,
  ]);

  // --- 검수 의견 · 상호 배타 패널(반려 vs 재생성) · 방안 A/B 입력 상태 ---
  const [comment, setComment] = useState("");
  const [reasonCode, setReasonCode] = useState<RejectReasonCode | "">("");
  const [rejectError, setRejectError] = useState<string | null>(null);
  // activePanel("reject" | "regen")과 rightTab("subtitles" | "regen")을 연동해 반려 폼과 재생성 탭이 동시에 열리지 않도록 제어
  const [activePanel, setActivePanel] = useState<"none" | "reject" | "regen">("none");
  const [rightTab, setRightTab] = useState<"subtitles" | "regen">("subtitles");
  const [regenPlan, setRegenPlan] = useState<"planA" | "planB">("planA");
  const [showAdvancedRegen, setShowAdvancedRegen] = useState(false);
  const [showVersionDiffs, setShowVersionDiffs] = useState(true);
  // 장면별 시작/종료 초·화자 미세 편집 입력창 토글 (기본 접힘으로 우측 패널 스크롤 부담 절감)
  const [showSubtitleMeta, setShowSubtitleMeta] = useState(false);
  const [approveConfirmOpen, setApproveConfirmOpen] = useState(false);
  // 방안 A(5초 장면 교체): 선택된 컷 번호 목록 및 컷별 수정 지시 프롬프트
  const [selectedCutNos, setSelectedCutNos] = useState<number[]>([]);
  const [cutPrompts, setCutPrompts] = useState<Record<number, string>>({});
  // 방안 B(전체 2차 연속 개편): 일괄 수정 지시 및 기존 주인공 외형 유지 여부
  const [revisionPrompt, setRevisionPrompt] = useState("");
  const [keepProtagonist, setKeepProtagonist] = useState(true);

  // 미저장 자막 이탈 보호 모달 대기 액션 & 유료 재생성 최종 확인 모달 페이로드
  const [pendingAction, setPendingAction] = useState<
    | null
    | { type: "approve" }
    | { type: "reject" }
    | {
        type: "regen";
        target: "SCRIPT" | "CLIPS" | "SUBTITLE";
        sceneNos?: number[];
        cutPrompts?: Record<number, string>;
        revisionOptions?: { revisionPrompt?: string; keepProtagonist?: boolean };
      }
    | { type: "navigate"; href: string }
    | { type: "version"; version: number }
    | { type: "back" }
  >(null);
  const [pendingRegen, setPendingRegen] = useState<null | {
    target: "SCRIPT" | "CLIPS" | "SUBTITLE";
    sceneNos?: number[];
    cutPrompts?: Record<number, string>;
    revisionOptions?: { revisionPrompt?: string; keepProtagonist?: boolean };
    label: string;
    costUsd: number;
  }>(null);

  // --- 자막 실시간 유효성 검증 (백엔드 FFmpeg/ASS 자막 소각 제약 조건과 동기화) ---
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
      // ASS 오버라이드 태그({..}), HTML 태그(<..>), 이스케이프(\)만 넣는 빈 자막 우회를 방지하기 위해 가시 문자 길이 확인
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
      // 0.001초 여유를 두어 부동소수점 반올림 경계에서의 오탐을 막고 장면 간 시간 겹침 차단
      if (startVal + 0.001 < prevEnd) {
        return `${i + 1}장면 시작 시점(${startVal}초)이 이전 장면 종료 시점(${prevEnd}초)과 겹칩니다.`;
      }
      // 백엔드 자막 상한(req.durationSec + 0.6초 · 엔딩카드 2.5초 구간 침범 방지)과 일치시켜 저장 시 400 오류를 사전 차단
      const maxAllowedEndSec = req.durationSec + 0.6;
      if (endVal > maxAllowedEndSec) {
        return `${i + 1}장면 종료 시점(${endVal}초)이 본편 길이(${req.durationSec}초)를 초과합니다.`;
      }
      prevEnd = endVal;
    }
    return null;
  }, [editedCues, cueTimeDrafts, req.durationSec]);

  // --- DOM Ref · 중복 실행 방지 동기 락 Ref · 히스토리 이탈 가드 Ref ---
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<HTMLTrackElement>(null);
  const commentTextareaRef = useRef<HTMLTextAreaElement>(null);
  const subtitlesTabRef = useRef<HTMLButtonElement>(null);
  const regenTabRef = useRef<HTMLButtonElement>(null);
  const planARadioRef = useRef<HTMLButtonElement>(null);
  const planBRadioRef = useRef<HTMLButtonElement>(null);
  // 재생 타이머/키보드 이벤트 핸들러가 리렌더 지연 없이 최신 재생 위치를 참조하도록 동기 Ref 유지
  const currentSecRef = useRef(0);
  // 빠른 연타·동시 클릭으로 승인/반려/재생성/자막 저장/다운로드 API가 중복 호출되는 것을 막는 동기 뮤텍스 Ref
  const downloadingRef = useRef(false);
  const savingSubtitlesRef = useRef(false);
  const submittingReviewRef = useRef(false);
  const submittingRegenRef = useRef(false);
  // popstate 뒤로가기 가드용 센티넬 엔트리 제어 플래그 (프로그래밍 이탈 시 무한 루프 방지)
  const bypassPopstateRef = useRef(false);
  const guardPushedRef = useRef(false);
  const leavingPageRef = useRef(false);

  // ==========================================================================
  // 4. 검수 대기열 · 활성 버전 · 미디어 소스 및 재생 제어
  // ==========================================================================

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

  // 선택된 버전의 실제 미디어 URL·폴백 여부 판정 (MP4 로드 실패 시 썸네일+타이머 미리보기 모드로 전환)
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
  // 실제 MP4 메타데이터가 로드되면 실측 길이(엔딩카드 포함 등)를, 아니면 요청 설정 길이를 타임라인 기준으로 사용
  const totalSec = hasRealVideoLoaded
    ? (mediaDuration as { url: string; sec: number }).sec
    : req.durationSec;

  const prevVersionObj = useMemo(() => {
    const idx = req.versions.findIndex((v) => v.version === selectedVersion);
    return idx > 0 ? req.versions[idx - 1] : null;
  }, [req.versions, selectedVersion]);

  const isLatestVersion = Boolean(latestVersionObj) && selectedVersion === latestVersionObj?.version;

  /** 플레이어 재생 위치를 [0, totalSec] 범위로 보정해 이동한다 (실영상·폴백 모드 공통). */
  const seekTo = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(totalSec, +sec.toFixed(2)));
      currentSecRef.current = clamped;
      setCurrentSec(clamped);
      if (useNativeVideo && videoRef.current && videoRef.current.readyState > 0) {
        try {
          videoRef.current.currentTime = clamped;
        } catch {
          // 메타데이터 로드 완료 전 WebKit에서 발생하는 InvalidStateError 무시
        }
      }
    },
    [totalSec, useNativeVideo],
  );

  /**
   * 재생/일시정지 토글 (React 19 StrictMode 안전 — 상태 업데이터 내부에 부수효과를 두지 않음).
   * - 실영상 모드: `<video>` 재생 시 코덱 미지원(`NotSupportedError`)·미디어 오류면 폴백 모드로 자동 전환,
   *   빠른 일시정지 경합(`AbortError`)은 정상 중단으로 간주하고 무시한다.
   * - 폴백 모드: 선택한 TTS 성우 미리듣기 오디오와 시뮬레이션 타이머를 연동한다.
   */
  const togglePlay = useCallback(() => {
    const next = !playing;
    setPlaying(next);
    if (useNativeVideo && videoRef.current) {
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
  }, [playing, useNativeVideo, resolvedVideoUrl, muted, playbackRate]);

  // 버전 전환이나 자막 무료 재합성으로 영상 URL이 바뀌면 렌더 시점에 즉시 위치·재생 상태를 0초 정지로 초기화
  const [trackedVideoUrl, setTrackedVideoUrl] = useState<string | null>(resolvedVideoUrl);
  if (trackedVideoUrl !== resolvedVideoUrl) {
    setTrackedVideoUrl(resolvedVideoUrl);
    setCurrentSec(0);
    setPlaying(false);
  }

  // 영상 소스 변경(버전 전환·자막 재합성·새로고침) 시 외부 미디어 재생 상태·위치 초기화
  useEffect(() => {
    currentSecRef.current = 0;
    if (videoRef.current) {
      videoRef.current.pause();
      try {
        videoRef.current.currentTime = 0;
      } catch {
        // ignore before metadata loaded
      }
    }
  }, [resolvedVideoUrl]);

  // 재생 타이머 (실제 <video> 미지원/Stub 디코드 실패 시 배속 반영 시뮬레이션)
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
        return;
      }
      currentSecRef.current = next;
      setCurrentSec(next);
    }, tickMs);
    return () => window.clearInterval(t);
  }, [playing, playbackRate, muted, totalSec, useNativeVideo, resolvedVideoUrl]);

  useEffect(() => {
    return () => {};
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

  // ==========================================================================
  // 5. 미저장 자막 이탈 보호 가드 (beforeunload · 링크 캡처 · popstate 센티넬)
  // ==========================================================================

  /**
   * 승인·반려·재생성 완료 또는 확인 모달 통과 후 안전하게 다른 경로로 이동한다.
   * 히스토리 가드 센티넬이 쌓여 있으면 `router.replace`로 덮어써 뒤로가기 중복 기록이 남지 않게 한다.
   */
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

  // 미저장 자막 보호: beforeunload(탭 닫기/새로고침) + 전역 링크 클릭(캡처) + 프로그래밍 이동 + 브라우저 뒤로가기(popstate)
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
    // 내부 라우트 링크 클릭을 캡처 단계에서 가로채어 Next.js Link 전환 전에 확인 모달 표시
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
    // 사이드바·헤더 등 외부 컴포넌트에서 발행하는 프로그래밍 이동 이벤트(`BEFORE_NAVIGATE_EVENT`) 가로채기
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
    // popstate 가드용 센티넬 엔트리 1회 등록 (Next.js App Router 내부 history.state를 반드시 spread로 보존 — v2.25)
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
      // 사용자가 뒤로가기를 누르면 센티넬을 다시 밀어 넣어 현재 URL을 붙잡아 두고 확인 모달을 띄운다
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

  // ==========================================================================
  // 6. 역할 권한 · 활성 자막 · WebVTT 트랙 · 단어 Diff 계산
  // ==========================================================================

  // 검수 권한 및 상태 기반 액션 가능 여부 계산 (v5.0 셀프서비스 분리)
  // - canReview / canPerformReviewActions: 최종 승인·반려·유료 재생성 (REVIEWER/ADMIN 전용 SoD 유지)
  // - canFreeRemaster: $0 무료 리마스터·자막 교정·AI QA (작성자 본인 REVIEW_PENDING + 검수자/관리자 승인 후에도 허용!)
  // - canExportMultiFormat: $0 16:9 ↔ 9:16 멀티포맷 무료 변환 (작성자·검수자·관리자)
  const isOwner = Boolean(currentUser && currentUser.id === req.requesterId);
  const hasReviewerRole = hasRolePermission(currentUser?.role, "reviewVideo", policy);
  const canReview = hasReviewerRole && req.status === "REVIEW_PENDING";
  const canPerformReviewActions = canReview && isLatestVersion;
  const isApprovedOrPublished =
    req.status === "PUBLISH_PENDING" ||
    req.status === "PUBLISH_SCHEDULED" ||
    req.status === "PUBLISHED";
  const canFreeRemaster =
    (isLatestVersion || isLatestForItsAspect) &&
    ((req.status === "REVIEW_PENDING" && (hasReviewerRole || isOwner)) ||
      (isApprovedOrPublished && hasReviewerRole));
  const isSelfOwnRequest = Boolean(
    currentUser && currentUser.role !== "ADMIN" && currentUser.id === req.requesterId,
  );
  const canEditThis = canEditRequest(req, currentUser, policy);
  const canCreateRequest = hasRolePermission(currentUser?.role, "createRequest", policy);
  const hasMp4DownloadPermission = hasRolePermission(currentUser?.role, "downloadMp4", policy);
  const isDownloadableStatus =
    req.status === "REVIEW_PENDING" || isApprovedOrPublished;
  const canExportMultiFormat = isDownloadableStatus && (hasReviewerRole || isOwner);
  const canDownloadMp4 =
    isDownloadableStatus &&
    (hasMp4DownloadPermission || (isOwner && isApprovedOrPublished));
  const canCloneForDept =
    canCreateRequest && (isOwner || currentUser?.role === "ADMIN" || isApprovedOrPublished);

  const activeCues = useMemo(
    () => (canFreeRemaster ? editedCues : (activeVersionObj?.cues ?? [])),
    [canFreeRemaster, editedCues, activeVersionObj],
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

  // ==========================================================================
  // 7. 검수 액션 핸들러 (버전 전환 · 미디어 제어 · 승인 · 반려 · 재생성 · 자막 · 다운로드)
  // ==========================================================================

  /** v6.1: 모든 리마스터 임시 편집 상태(11개)를 빠짐없이 원자적으로 초기화 */
  const resetAllRemasterDrafts = () => {
    setDraftCues(null);
    setCueTimeDrafts({});
    setDraftTvcfTemplate(null);
    setDraftTvcfBgm("");
    setDraftColorLook("");
    setDraftUpscale1080p(null);
    setDraftFoleyEnabled(null);
    setDraftBeats(null);
    setDraftEndingFields(null);
    setDraftSubtitleStyle(null);
    setDraftEndingCard(null);
  };

  /** 선택된 버전으로 실제로 전환하며 재생 위치·오디오·과거 버전 편집 패널을 초기화한다. */
  const applyVersionSwitch = (version: number) => {
    if (version === selectedVersion) return;
    if (videoRef.current) {
      videoRef.current.pause();
      if (videoRef.current.readyState > 0) {
        try {
          videoRef.current.currentTime = 0;
        } catch {
          // 메타데이터 로드 전 시점 초기화 오류 무시
        }
      }
    }
    currentSecRef.current = 0;
    setSelectedVersion(version);
    setCurrentSec(0);
    setPlaying(false);
    resetAllRemasterDrafts();
    // 과거 버전은 반려/재생성 패널을 닫되 각 비율별 최신본의 무료 리마스터는 유지
    if (version !== latestVersionNum) {
      setActivePanel("none");
    }
  };

  /** 버전 전환 클릭 핸들러 — 미저장 자막이 있으면 이탈 보호 모달을 먼저 띄운다. */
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

  /** 음소거 토글 — 실영상 `<video>` 오디오를 제어한다. */
  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (useNativeVideo && videoRef.current) videoRef.current.muted = nextMuted;
  };

  /** 전체 화면 전환 — 표준 Fullscreen API 실패/미지원 시 iOS Safari 전용 `webkitEnterFullscreen`으로 폴백한다. */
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
            // iOS 전체 화면 진입 거부 시 조용히 무시
          }
        }
      });
    } else {
      const iosVideo = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
      if (typeof iosVideo?.webkitEnterFullscreen === "function") {
        try {
          iosVideo.webkitEnterFullscreen();
        } catch {
          // iOS 전체 화면 진입 거부 시 조용히 무시
        }
      }
    }
  };

  /** 서명 URL 만료 등으로 영상 스트림 로드에 실패했을 때 단건 재조회 후 미디어 에러 상태를 초기화한다. */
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

  /** 현재 플레이어 재생 시점(`[MM:SS] `)을 검수 의견 입력창 끝에 삽입하고 포커스를 이동한다. */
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

  /**
   * 승인·반려·재생성 요청이 실패하거나 사전 검증에서 중단되어 현재 페이지에 남게 되었을 때
   * 이탈 예정 플래그와 잔여 히스토리 센티넬을 원복해 뒤로가기 동작이 꼬이지 않게 한다.
   */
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

  /**
   * 최종 검수 승인 API 실행.
   * 승인 성공 후 역할별 워크플로우에 따라 관리자는 배포 관리(`/publications`),
   * 검수자는 대기열 다음 건 또는 검수 대기 목록으로 자동 이동한다.
   */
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

  /** 승인 버튼 클릭 핸들러 — 자가 승인·구버전·미저장 자막을 순서대로 점검한 뒤 최종 확인 모달을 연다. */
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

  /** 검수 대기열 전환 등 프로그래밍 이동 시 미저장 자막 가드를 거치는 래퍼 */
  const safeNavigate = (href: string) => {
    if (cuesDirty) {
      setPendingAction({ type: "navigate", href });
      return;
    }
    router.push(href);
  };

  /** 수정 요청(반려) API 실행 — 사유 선택 및 4자 이상 구체적 의견 입력을 강제한다. */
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

  /** 반려 확정 버튼 클릭 핸들러 — 입력 검증 후 미저장 자막이 있으면 확인 모달로 넘긴다. */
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

  /**
   * 부분·전체 재생성 API 실행 (방안 A 컷 교체 / 방안 B 2차 연속 개편 / 고급 TTS·CLIPS·SCRIPT 공통).
   * 접수 성공 시 진행 현황 화면(`/requests/[id]/progress`)으로 이동해 파이프라인 진행을 추적한다.
   */
  const executeRegen = async (
    target: "SCRIPT" | "CLIPS" | "SUBTITLE",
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

  /** 재생성 실행 전 미저장 자막이 있는지 확인하는 가드 래퍼 */
  const requestRegenWithGuard = async (
    target: "SCRIPT" | "CLIPS" | "SUBTITLE",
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

  /**
   * 플레이어 하단 "현재 N장면 수정 요청하기" 바로가기 핸들러.
   * 재생성 탭의 방안 A를 열고 현재 재생 중인 컷을 자동 선택한 뒤 해당 컷의 지시 입력창으로 포커스를 이동한다.
   */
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

  /**
   * v5.0 통합 무료($0) 리마스터 저장 핸들러:
   * 수정된 자막 큐·음성 싱크 정렬·TVCF 템플릿·컷별 거대 헤드라인·시네마 색보정·1080p CAS·
   * AI 자동 덕킹 BGM·MMAudio Foley·공식 엔딩카드 문구를 단 1번의 원자적 FFmpeg 패스로 모두 반영합니다.
   * (기존 2버튼 충돌 및 자막 저장 시 색보정/BGM 초기화 버그 완전 해소!)
   */
  const handleSaveSubtitles = async (autoAlignTiming = false) => {
    if (
      savingSubtitlesRef.current ||
      recomposingMotion ||
      exportingAspect ||
      runningQa ||
      submittingReviewRef.current ||
      submittingRegenRef.current ||
      subtitleValidationError
    ) {
      return;
    }
    savingSubtitlesRef.current = true;
    setSavingSubtitles(true);
    setRecomposingMotion(true);
    try {
      const normalized = editedCues.map((c) => {
        const sp = (c.speaker ?? "").trim();
        return {
          ...c,
          text: c.text.trim(),
          speaker: sp ? sp : null,
        };
      });
      const nextMotionSpec: Record<string, unknown> = {};
      if (draftColorLook) {
        nextMotionSpec.colorLook = draftColorLook;
      }
      if (draftUpscale1080p !== null) {
        nextMotionSpec.upscaleTo1080p = draftUpscale1080p;
      }
      if (draftBeats && draftBeats.length > 0) {
        nextMotionSpec.beats = draftBeats;
      }
      const ok = await recomposeMotionLightweight(req.id, selectedVersion, {
        tvcfTemplate: effectiveTvcfTemplate,
        subtitleStyle: effectiveSubtitleStyle,
        includeEndingCard: effectiveEndingCard,
        cues: normalized.length > 0 ? normalized : undefined,
        autoAlignTiming,
        ...(draftTvcfBgm ? { bgmPreset: draftTvcfBgm } : {}),
        ...(draftFoleyEnabled !== null ? { foleyEnabled: draftFoleyEnabled } : {}),
        ...(draftEndingFields ? { endingCard: draftEndingFields } : {}),
        ...(Object.keys(nextMotionSpec).length > 0 ? { motionSpec: nextMotionSpec } : {}),
      });
      if (ok) {
        resetAllRemasterDrafts();
      }
    } finally {
      savingSubtitlesRef.current = false;
      setSavingSubtitles(false);
      setRecomposingMotion(false);
    }
  };

  const exportingAspectRef = useRef(false);
  const cloningDeptRef = useRef(false);
  const runningQaRef = useRef(false);

  /** v5.0 $0 1클릭 멀티포맷 마스터 변환 핸들러 (16:9 ↔ 9:16) */
  const handleExportMultiFormat = async () => {
    if (exportingAspectRef.current || exportingAspect || anyReviewActionBusy) return;
    exportingAspectRef.current = true;
    const targetAspect: AspectRatioCode = aspectCode === "9:16" ? "16:9" : "9:16";
    setExportingAspect(true);
    try {
      await exportAspectRatioLightweight(req.id, selectedVersion, {
        targetAspectRatio: targetAspect,
        upscaleTo1080p: true,
      });
    } finally {
      exportingAspectRef.current = false;
      setExportingAspect(false);
    }
  };

  /** v5.0 1클릭 학과 시리즈 복제 핸들러 ("이 컨셉으로 다른 학과 버전 만들기") */
  const handleCloneForDept = async () => {
    if (cloningDeptRef.current || cloningDept || !cloneTargetDept) return;
    cloningDeptRef.current = true;
    setCloningDept(true);
    try {
      const cloned = await cloneRequestForDepartment(req.id, {
        targetDept: cloneTargetDept,
        autoSwapOfficialPhotos: true,
        autoAdaptScript: true,
      });
      if (cloned) {
        setCloneDeptModalOpen(false);
        leavingPageRef.current = true;
        bypassPopstateRef.current = true;
        navigateAwayCleanly(`/requests/${cloned.id}/edit`);
      }
    } finally {
      cloningDeptRef.current = false;
      setCloningDept(false);
    }
  };

  /** 무료($0) 온디맨드 AI 음성(Whisper/scdet) + 화면(RTX 4090 qwen2.5vl:7b) 정밀 검수 실행 */
  const handleRunVersionQa = async () => {
    if (
      runningQaRef.current ||
      runningQa ||
      recomposingMotion ||
      savingSubtitlesRef.current ||
      submittingReviewRef.current ||
      submittingRegenRef.current
    ) {
      return;
    }
    runningQaRef.current = true;
    setRunningQa(true);
    try {
      await runVersionQaLightweight(req.id, selectedVersion);
    } finally {
      runningQaRef.current = false;
      setRunningQa(false);
    }
  };

  /**
   * 선택된 버전의 영상 파일 다운로드 핸들러.
   * 실서버 모드에서는 권한 검증 및 감사 로그가 기록되는 다운로드 URL을 서버에서 발급받아 사용하며,
   * Mock 모드에서만 클라이언트 캔버스 폴백 생성을 허용한다.
   */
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

  // ==========================================================================
  // 8. 비용 · 예산 한도 · 버전 변경 요약 파생 값 계산
  // ==========================================================================

  const resCode: VideoResolution = activeVersionObj?.resolution ?? req.resolution ?? "720p";
  // v5.0: 멀티포맷 변환 버전(v2 9:16 등)을 고르면 해당 버전의 실제 화면비로 플레이어와 다운로드 메타를 자동 동기화
  const aspectCode: AspectRatioCode =
    activeVersionObj?.motionSpec?.aspectRatio === "9:16" ||
    activeVersionObj?.motionSpec?.aspectRatio === "16:9"
      ? activeVersionObj.motionSpec.aspectRatio
      : (req.aspectRatio ?? "16:9");
  const bgmLabel =
    BGM_PRESETS.find((b) => b.code === (req.bgmPreset ?? "campus_bright"))?.label ??
    "밝은 캠퍼스 팝";
  const anyReviewActionBusy =
    savingSubtitles ||
    recomposingMotion ||
    exportingAspect ||
    runningQa ||
    submittingReview ||
    submittingRegen;
  // 부동소수점 오차를 피하기 위해 센트(×100) 정수로 건당 한도 및 월간 예산 잔여 한도를 동시 판정 (timeupdate 리렌더 비용 절감)
  const monthlySpentUsd = useMemo(
    () =>
      dashboardSummary?.monthlySpentUsd ??
      requests.reduce((acc, item) => acc + (item.totalCostUsd || 0), 0),
    [dashboardSummary, requests],
  );
  const exceedsCostLimit = (addUsd: number) => {
    if (addUsd <= 0) return false;
    const perRequestOver =
      Math.round(req.totalCostUsd * 100) + Math.round(addUsd * 100) >
      Math.round(policy.costLimitUsd * 100);
    const monthlyOver =
      Math.round(monthlySpentUsd * 100) + Math.round(addUsd * 100) >
      Math.round(policy.monthlyBudgetUsd * 100);
    return perRequestOver || monthlyOver;
  };
  const totalCutCount = activeCues.length || getCutCountForDuration(req.durationSec);
  const selectedCutsCost = calcVideoClipsCostUsd(selectedCutNos.length * VIDEO_CUT_SEC, resCode);
  const selectedCutsOverBudget = exceedsCostLimit(selectedCutsCost);
  const videoRegenCost = calcVideoClipsCostUsd(req.durationSec, resCode);
  const videoRegenOverBudget = exceedsCostLimit(videoRegenCost);
  // 고급 옵션 아코디언에 노출되는 재생성 대상별 단가 정의 (SUBTITLE은 무료 1탭에서 직접 처리해 필터 제외)
  const regenOptions = [
    { key: "SUBTITLE" as const, label: "수정된 자막만 다시 입히기 (추가 비용 없음)", cost: 0 },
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
  const latestRevisionNote = useMemo(
    () => (prevVersionObj ? req.reviews.find((rv) => rv.version === prevVersionObj.version) : undefined),
    [prevVersionObj, req.reviews],
  );
  const changedCueCount = useMemo(() => cueDiffs.filter(Boolean).length, [cueDiffs]);
  // 직전 버전 검수 메모에서 "3장면"/"3컷"/"3번" 패턴을 추출해 변경 요약 카드의 바로가기 버튼으로 연결
  const revisionCutMatch = latestRevisionNote?.comment?.match(/(\d+)\s*(?:장면|컷|번)/);
  const highlightedCutNo = revisionCutMatch ? Number(revisionCutMatch[1]) : null;
  const highlightedCue =
    highlightedCutNo && activeCues[highlightedCutNo - 1]
      ? activeCues[highlightedCutNo - 1]
      : null;
  // V8 버전별 시나리오 스냅샷 diff 사전 계산 (재생 중 onTimeUpdate 틱마다 Map·배열 재생성 차단)
  const planSnapshotMeta = useMemo(() => {
    const snap = activeVersionObj?.planSnapshot;
    if (!snap) return null;
    const prevSnap = prevVersionObj?.planSnapshot ?? null;
    const snapScenes = snap.scenes ?? [];
    const prevScenesByNo = new Map((prevSnap?.scenes ?? []).map((sc) => [sc.sceneNo, sc]));
    const changedSceneNos = new Set<number>();
    if (prevSnap) {
      for (const sc of snapScenes) {
        const prevSc = prevScenesByNo.get(sc.sceneNo);
        if (
          !prevSc ||
          (prevSc.narrationKo ?? "").trim() !== (sc.narrationKo ?? "").trim() ||
          (prevSc.visualPromptEn ?? "").trim() !== (sc.visualPromptEn ?? "").trim()
        ) {
          changedSceneNos.add(sc.sceneNo);
        }
      }
    }
    return { snap, snapScenes, changedSceneNos };
  }, [activeVersionObj, prevVersionObj]);

  // ==========================================================================
  // 9. UI 렌더링 — 검수 대기열 · 헤더 · 2단 스플릿 워크스페이스 · 확인 모달
  // ==========================================================================

  return (
    <div className="space-y-5">
      {/* 9-1. 검수 대기열 연속 내비게이션 바 (목록 복귀 없이 REVIEW_PENDING 건을 연속 검수) */}
      {hasRolePermission(currentUser?.role, "reviewVideo", policy) &&
        reviewQueue.length > 0 && (
          <div className="flex flex-col gap-2.5 rounded-xl border hairline bg-white px-4 py-2.5 text-[0.8125rem] shadow-2xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-2.5">
              <span className="shrink-0 font-bold text-[#0F3D75]">
                {`검수 대기 목록 (${queueIdx >= 0 ? `${queueIdx + 1} / ${reviewQueue.length}` : `총 ${reviewQueue.length}건`})`}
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

      {/* 9-2. 상단 컴팩트 헤더 — 메타 배지 · 누적 비용 · 버전 스위처(v1↔v2↔v3+) · MP4 다운로드 통합 (1 Primary CTA 원칙으로 상단 중복 승인 버튼 배제) */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <div className="flex items-center gap-2 text-[0.8125rem] text-[#475569]">
            <Link href="/requests" className="hover:text-[#0F172A] hover:underline">
              ← 제작 현황
            </Link>
            <span aria-hidden="true">/</span>
            <span className="tnum">{`#${req.id}`}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words text-xl font-bold tracking-tight text-[#0F172A] sm:text-2xl">
              {req.title}
            </h1>
            <StatusBadge status={req.status} />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569]">
            <span className="tnum rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-[#334155]">
              {`${resCode} · ${req.durationSec}초${hasRealVideoLoaded && totalSec > req.durationSec + 1 ? ` (실제 ${Math.round(totalSec)}초)` : ""} · ${aspectCode === "9:16" ? "세로형" : "가로형"}`}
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
                const verAspect =
                  v.motionSpec?.aspectRatio === "9:16" || v.motionSpec?.aspectRatio === "16:9"
                    ? v.motionSpec.aspectRatio
                    : null;
                return (
                  <button
                    key={v.version}
                    type="button"
                    disabled={anyReviewActionBusy}
                    aria-pressed={active}
                    onClick={() => handleVersionSwitch(v.version)}
                    className={`tnum inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-2 sm:py-1 font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                      active
                        ? "bg-white text-[#0F172A] shadow-xs"
                        : "text-[#475569] hover:text-[#0F172A]"
                    }`}
                  >
                    <span>{`${v.version}차본 (v${v.version})${verAspect ? ` · ${verAspect}` : ""}${isLatest ? " · 현재" : ""}`}</span>
                  </button>
                );
              })}
            </div>
          )}
          {canCloneForDept && (
            <button
              type="button"
              disabled={anyReviewActionBusy}
              onClick={() => setCloneDeptModalOpen(true)}
              title="이 영상의 검증된 스타일·구성을 그대로 계승해 다른 충남도립대 학과 버전 초안을 1클릭으로 생성합니다."
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/75 px-3 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>다른 학과 버전 복제</span>
            </button>
          )}
          {canDownloadMp4 && (
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownload}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3.5 text-xs font-semibold text-[#0F172A] hover:bg-[#EEF2F6] disabled:opacity-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {downloading ? "준비 중…" : "MP4 다운로드"}
            </button>
          )}
        </div>
      </div>

      {/* v2.37 상단 슬림 버전 변경 요약 배너 (v2+ 진입 시 첫 화면에서 즉시 확인하고, 하단 스크롤 시 플레이어 영역을 밀지 않도록 분리) */}
      {req.versions.length >= 2 && prevVersionObj && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/75 px-4 py-2.5 text-xs text-[#065F46]">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="font-bold">
              {`${prevVersionObj.version}차본(v${prevVersionObj.version}) → ${selectedVersion}차본(v${selectedVersion}) 변경 요약${changedCueCount > 0 ? ` · 자막 ${changedCueCount}개 장면 변경` : " · 영상 장면 수정 반영"}`}
            </div>
            {latestRevisionNote?.comment && (
              <p className="line-clamp-2 whitespace-pre-line break-words text-[#065F46]/90">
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
              {`${highlightedCutNo}장면 바로 보기 ▶`}
            </button>
          )}
        </div>
      )}

      {/* 9-3. 메인 2단 스플릿 워크스페이스 (좌 7/12: 경량 Sticky 시네마 플레이어 + 현재 장면 바 / 우 5/12: 자막·재생성 2탭 · 검수 결정) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* 좌측 Sticky 스테이지: 플레이어(44dvh 상한) + 현재 장면 바만 유지(~520px)해 768px 화면에서 내부 이중 스크롤 및 푸터 도달 시 헤더 뒤 영상 잘림을 구조적으로 원천 차단 */}
        <div className="space-y-2.5 lg:sticky lg:top-[4.5rem] lg:col-span-7 lg:self-start">
          <div
            ref={playerContainerRef}
            data-surface="dark"
            role="region"
            aria-label="영상 미리보기 플레이어"
            className="group/player overflow-hidden rounded-2xl border border-slate-900/15 bg-[#0B0F17] text-white shadow-lg [&:fullscreen]:flex [&:fullscreen]:h-full [&:fullscreen]:w-full [&:fullscreen]:flex-col [&:fullscreen]:justify-between [&:fullscreen]:rounded-none [&:fullscreen]:border-0"
          >
            {/* 영상 스테이지 영역 — 16:9 가로형·9:16 세로형 비율 대응, 실영상 로드 실패 시 썸네일+폴백 오버레이로 자동 전환 */}
            <div className="relative flex w-full items-center justify-center bg-[#070A10] group-[:fullscreen]/player:min-h-0 group-[:fullscreen]/player:flex-1">
              <div
                className={`relative overflow-hidden ${
                  aspectCode === "9:16"
                    ? "mx-auto aspect-[9/16] h-[380px] max-h-[48dvh] w-auto sm:h-[420px] group-[:fullscreen]/player:h-full group-[:fullscreen]/player:max-h-full"
                    : "mx-auto aspect-video w-full lg:max-w-[min(100%,calc(44dvh*16/9))] group-[:fullscreen]/player:h-full group-[:fullscreen]/player:max-w-full group-[:fullscreen]/player:w-full"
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
                      const rawSec = e.currentTarget.currentTime;
                      currentSecRef.current = rawSec;
                      const quantized = Math.floor(rawSec * 10) / 10;
                      setCurrentSec((prev) => (prev === quantized ? prev : quantized));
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

                {/* v5.0 유튜브 쇼츠 / 인스타 릴스 UI 안전영역 오버레이 가이드 (9:16 세로형 전용 토글) */}
                {aspectCode === "9:16" && showSafeZoneOverlay && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between"
                  >
                    <div className="flex h-[10%] items-center justify-center border-b border-dashed border-amber-300/90 bg-amber-500/20 text-[0.625rem] font-bold text-amber-100">
                      상단 UI 회피 존 (배터리·검색)
                    </div>
                    <div className="relative flex-1">
                      <div className="absolute top-1/4 right-0 bottom-4 flex w-[16%] items-center justify-center border-l border-dashed border-rose-300/90 bg-rose-500/20 text-[0.5625rem] font-bold text-rose-100 [writing-mode:vertical-rl]">
                        좋아요·댓글·공유 버튼
                      </div>
                    </div>
                    <div className="flex h-[22%] items-center justify-center border-t border-dashed border-amber-300/90 bg-amber-500/20 text-[0.625rem] font-bold text-amber-100">
                      하단 채널명·캡션 회피 존 (자막 상단 배치 확인)
                    </div>
                  </div>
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
                            {`이전 버전 (${selectedVersion}차본 · v${selectedVersion})`}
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

                  {/* 폴백 모드(실합성 MP4 미로드)일 때만 영상 내부에 실제 9종 스타일 반영 자막 표시 (이중 겹침 원천 차단) */}
                  {!hasRealVideoLoaded && effectiveSubtitleStyle !== "none" && activeCue?.text && (
                    <div className="text-center">
                      <span
                        className={`inline-block max-w-[94%] rounded-md px-3.5 py-1.5 font-semibold leading-snug shadow-sm ${
                          effectiveSubtitleStyle === "highlight_yellow"
                            ? "bg-[#FACC15] font-bold text-[#111827]"
                            : effectiveSubtitleStyle === "cnsu_badge"
                              ? "bg-[#0F3D75]/95 text-white ring-1 ring-white/25"
                              : effectiveSubtitleStyle === "glass_pill"
                                ? "rounded-full bg-slate-900/72 text-white ring-1 ring-white/25 backdrop-blur-xs"
                                : effectiveSubtitleStyle === "cinema_serif"
                                  ? "bg-transparent font-serif text-[#F8F4EC] drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]"
                                  : effectiveSubtitleStyle === "shorts_pop"
                                    ? "bg-transparent font-black text-white drop-shadow-[0_2px_0_#0B1220]"
                                    : effectiveSubtitleStyle === "dual_speaker"
                                      ? "border-l-4 border-sky-400 bg-slate-900/80 text-white"
                                      : effectiveSubtitleStyle === "cinema_gradient"
                                        ? "bg-gradient-to-t from-black/80 to-black/25 text-white"
                                        : "bg-transparent text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]"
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
            {hasRealVideoLoaded && canFreeRemaster && cuesDirty && (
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
                            : effectiveSubtitleStyle === "cnsu_badge"
                              ? "rounded bg-[#0F3D75] px-2 py-0.5 text-white"
                              : effectiveSubtitleStyle === "glass_pill"
                                ? "rounded-full bg-slate-800 px-2.5 py-0.5 text-white ring-1 ring-white/25"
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

            {/* 플레이어 하단 외부 컨트롤 덱 — 5초 컷 세그먼트 바 · 정밀 스크러버 · 재생/음소거/배속/전체화면 */}
            <div className="space-y-2 border-t border-white/10 bg-[#0B0F17] px-4 py-3 sm:px-5">
              {/* 동적 5초 컷 구간 점프 바 (모바일 터치 접근성 44px 타깃 확보) */}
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
                    aria-current={idx === activeCueIdx ? "step" : undefined}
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

              <div className="flex min-h-11 items-center sm:min-h-0">
                <input
                  type="range"
                  aria-label="영상 재생 위치 조절"
                  aria-valuetext={`${formatPreciseTimecode(currentSec)} / ${formatPreciseTimecode(totalSec)}`}
                  min={0}
                  max={totalSec}
                  step={0.1}
                  value={currentSec}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  className="h-2 w-full cursor-pointer accent-sky-400 sm:h-1.5"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[0.8125rem]">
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

          {/* v2.14 Player-Synced Cut Revision Bar (영상 재생 중 타임라인 보며 바로 5초 장면 수정 요청) */}
          {canPerformReviewActions && activeCue && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0F3D75]/20 bg-[#F4F7FB] px-3.5 py-2 text-xs">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md bg-[#0F3D75] px-2 py-0.5 font-bold text-white">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  {`현재 ${activeCueIdx + 1}장면`}
                </span>
                <span className="tnum font-semibold text-[#0F172A]">
                  {`${formatDurationTimecode(activeCue.startSec)} ~ ${formatDurationTimecode(Math.min(activeCue.endSec, totalSec))}`}
                </span>
                <span className="tnum text-[#475569]">
                  {`(재생 위치 ${formatPreciseTimecode(currentSec)})`}
                </span>
              </div>
              <button
                type="button"
                onClick={handleOpenCurrentCutRevision}
                className="inline-flex min-h-11 sm:min-h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 font-semibold text-[#0F3D75] shadow-2xs ring-1 ring-[#0F3D75]/25 transition hover:bg-[#0F3D75] hover:text-white"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {`이 장면(${activeCueIdx + 1}장면) 수정 요청하기`}
              </button>
            </div>
          )}

          {/* v5.0 $0 1클릭 멀티포맷 마스터 변환 바 (16:9 ↔ 9:16 · Kling 추가 결제 0원) */}
          {canExportMultiFormat && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200/80 bg-gradient-to-r from-[#EFF4FA] to-white px-3.5 py-2.5 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <Smartphone className="h-4 w-4 shrink-0 text-[#0F3D75]" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="font-bold text-[#0F3D75]">
                    {aspectCode === "9:16"
                      ? "유튜브 · 홈페이지용 가로(16:9) 마스터 무료 변환"
                      : "유튜브 쇼츠 · 인스타 릴스(9:16) 마스터 무료 변환"}
                  </div>
                  <p className="text-[0.6875rem] text-[#475569]">
                    {aspectCode === "9:16"
                      ? "Kling 재결제 없이 시네마 블러 배경 + 16:9 자막·엔딩카드를 0원으로 추가 생성합니다."
                      : "Kling 재결제 없이 RVM 인물 중심 스마트 크롭 + 쇼츠 안전영역 자막·타이포를 0원으로 추가 생성합니다."}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {aspectCode === "9:16" && (
                  <button
                    type="button"
                    aria-pressed={showSafeZoneOverlay}
                    onClick={() => setShowSafeZoneOverlay((v) => !v)}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[0.75rem] font-semibold transition ${
                      showSafeZoneOverlay
                        ? "border-amber-400 bg-amber-50 text-amber-900"
                        : "border-slate-200 bg-white text-[#475569] hover:bg-slate-50"
                    }`}
                  >
                    <span>{showSafeZoneOverlay ? "안전영역 가이드 ON" : "쇼츠 안전영역 보기"}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={anyReviewActionBusy}
                  onClick={() => void handleExportMultiFormat()}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-3 text-[0.75rem] font-semibold text-white shadow-2xs transition hover:bg-[#0A2E5C] disabled:cursor-wait disabled:opacity-55"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {exportingAspect
                      ? "멀티포맷 변환 중… (약 20초)"
                      : aspectCode === "9:16"
                        ? "가로(16:9) 무료 변환 (0원)"
                        : "쇼츠(9:16) 무료 변환 (0원)"}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 9-4. 우측 작업 패널 (5/12): 2탭 도구([무료 리마스터(0원)] ↔ [영상 재촬영(유료)]) + 하단 검수 의사결정 + 검수 이력 */}
        <div className="surface-panel flex flex-col space-y-5 p-5 sm:p-6 lg:col-span-5 lg:self-start">
          {/* 2탭 전환 헤더 — WAI-ARIA tablist 방향키 탐색 지원 및 반려 패널과의 상호 배타 상태 동기화 */}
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
                무료 즉시 리마스터 (0원)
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
                AI 영상 재촬영 (유료)
              </button>
            </div>
          )}

          {/* 탭 1: v5.0 통합 무료($0) 리마스터 스튜디오 (자막·TVCF 헤드라인·색보정·1080p CAS·BGM·Foley·엔딩카드 원자적 적용) */}
          {(!canPerformReviewActions || rightTab === "subtitles") && (
            <div
              id="review-panel-subtitles"
              role={canPerformReviewActions ? "tabpanel" : undefined}
              aria-labelledby={canPerformReviewActions ? "review-tab-subtitles" : undefined}
              className="space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b hairline pb-2.5">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-base font-bold text-[#0F172A]">무료 리마스터 · 자막</h2>
                  {canFreeRemaster && (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[0.6875rem] font-bold text-[#157347]">
                      0원 · 약 15초
                    </span>
                  )}
                  <InfoTip
                    label="무료 리마스터 안내"
                    text={
                      canFreeRemaster
                        ? "Kling을 다시 결제하지 않고 자막 오타·거대 TVCF 헤드라인·시네마 색보정·1080p CAS·덕킹 BGM·엔딩카드를 한 번에 무료(0원)로 재합성합니다."
                        : "장면 번호를 누르면 해당 시점으로 이동해 자막을 확인할 수 있습니다."
                    }
                  />
                </div>
                {canFreeRemaster && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      aria-pressed={showSubtitleMeta}
                      onClick={() => setShowSubtitleMeta((v) => !v)}
                      title="장면별 시작·종료 시점과 화자 이름 입력창을 펼치거나 접습니다."
                      className={`inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-2 sm:py-1.5 text-xs font-semibold transition ${
                        showSubtitleMeta
                          ? "border-[#0F3D75] bg-[#0F3D75]/10 text-[#0F3D75]"
                          : "hairline-strong bg-white text-[#475569] hover:border-[#0F3D75]/50 hover:text-[#0F172A]"
                      }`}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>시간·화자</span>
                    </button>
                    {canReview && (
                      <button
                        type="button"
                        onClick={() => {
                          const el = document.getElementById("review-decision-box");
                          if (!el) return;
                          commentTextareaRef.current?.focus({ preventScroll: true });
                          const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                          window.requestAnimationFrame(() => {
                            const startY = window.scrollY;
                            const targetY = Math.max(0, startY + el.getBoundingClientRect().top - 96);
                            window.scrollTo({ top: targetY, behavior: reduced ? "instant" : "smooth" });
                            window.setTimeout(() => {
                              if (Math.abs(window.scrollY - startY) < 4) {
                                el.scrollIntoView({ behavior: "instant", block: "center" });
                                if (Math.abs(window.scrollY - startY) < 4) {
                                  document.documentElement.scrollTop = targetY;
                                  document.body.scrollTop = targetY;
                                }
                              }
                            }, 120);
                          });
                        }}
                        className="inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border hairline-strong bg-white px-2.5 py-2 sm:py-1.5 text-xs font-semibold text-[#0F3D75] transition hover:bg-[#0F3D75]/5"
                      >
                        <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>결재</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!cuesDirty || Boolean(subtitleValidationError) || anyReviewActionBusy}
                      title={
                        !cuesDirty
                          ? "자막·TVCF 모션·색보정·BGM·엔딩카드를 변경하면 활성화됩니다."
                          : undefined
                      }
                      onClick={() => void handleSaveSubtitles(false)}
                      className={`inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg px-3 py-2 sm:py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed ${
                        cuesDirty
                          ? "bg-[#157347] text-white shadow-xs hover:opacity-90 disabled:opacity-45"
                          : "border hairline bg-slate-50 text-[#475569]"
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {savingSubtitles || recomposingMotion
                          ? "무료 리마스터 중…"
                          : "변경사항 한 번에 무료 적용 (0원)"}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* V14+ Post-Kling 자동 음성·발음·시각컷·화면(qwen2.5vl:7b) 품질 진단 배너 ($0 RTX 4090) */}
              {(() => {
                const qa = activeVersionObj?.speechQa;
                const vqa = qa?.visualQa ?? null;
                const appeal = qa?.viewerAppeal ?? null;
                const hasSpeech = (qa?.totalCuts ?? 0) > 0;
                const hasVisual = Boolean(vqa && (typeof vqa.visualScore === "number" || vqa.summary));
                const hasAppeal = Boolean(appeal && typeof appeal.appealScore === "number");
                if (!hasSpeech && !hasVisual && !hasAppeal) {
                  return canFreeRemaster ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border hairline bg-slate-50/80 px-3 py-2 text-xs text-[#475569]">
                      <span>AI 음성(Whisper)·화면(Vision) 정밀 검수 결과가 아직 없습니다.</span>
                      <button
                        type="button"
                        disabled={anyReviewActionBusy}
                        onClick={() => void handleRunVersionQa()}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#0F3D75]/30 bg-white px-2.5 py-1 text-[0.6875rem] font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/5 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>{runningQa ? "AI 정밀 검수 중…" : "AI 음성·화면 정밀 검수 (0원)"}</span>
                      </button>
                    </div>
                  ) : null;
                }
                const speechSev = qa?.severity ?? "OK";
                const visualSev = vqa?.severity ?? "OK";
                const isCrit = speechSev === "CRITICAL" || visualSev === "CRITICAL";
                const isWarn = !isCrit && (speechSev === "WARN" || visualSev === "WARN");
                const warns = Array.isArray(qa?.warnings) ? qa.warnings : [];
                const visualIssues = Array.isArray(vqa?.issues) ? vqa.issues : [];
                const sceneDescs = Array.isArray(vqa?.sceneDescriptions) ? vqa.sceneDescriptions : [];
                const affected = Array.isArray(qa?.affectedCuts) ? qa.affectedCuts : [];
                const visualCuts = Array.isArray(qa?.visualCutBoundaries) ? qa.visualCutBoundaries : [];
                return (
                  <div
                    className={`space-y-1.5 rounded-xl border px-3 py-2.5 text-xs ${
                      isCrit
                        ? "border-rose-300 bg-rose-50/90 text-rose-950"
                        : isWarn
                          ? "border-amber-300 bg-amber-50/90 text-amber-950"
                          : "border-emerald-200 bg-emerald-50/75 text-emerald-950"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[0.6875rem] font-bold ${
                            isCrit
                              ? "bg-rose-600 text-white"
                              : isWarn
                                ? "bg-amber-500 text-white"
                                : "bg-emerald-600 text-white"
                          }`}
                        >
                          {isCrit ? "품질 경고" : isWarn ? "점검 필요" : "AI 자동 검수 통과"}
                        </span>
                        {hasSpeech && (
                          <span>
                            음성 {qa?.matchedCuts ?? 0}/{qa?.totalCuts ?? 0}컷 ({qa?.coveragePct ?? 0}%)
                          </span>
                        )}
                        {hasVisual && typeof vqa?.visualScore === "number" && (
                          <span className="rounded-full bg-white/80 px-2 py-0.5 text-[0.6875rem] font-bold text-[#0F3D75] ring-1 ring-black/10">
                            화면 AI {vqa.visualScore}점
                          </span>
                        )}
                        {hasAppeal && typeof appeal?.appealScore === "number" && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-bold ring-1 ${
                              appeal.appealScore >= 85
                                ? "bg-indigo-600 text-white ring-indigo-700/30"
                                : appeal.appealScore >= 75
                                  ? "bg-sky-600 text-white ring-sky-700/30"
                                  : "bg-amber-100 text-amber-950 ring-amber-400/50"
                            }`}
                          >
                            수험생·심사 {appeal.appealScore}점{appeal.grade ? ` · ${appeal.grade}` : ""}
                          </span>
                        )}
                        {qa?.schoolNameExpected && (
                          <span className="text-[0.6875rem] opacity-85">
                            · 교명 발음 {qa.schoolNameHeard ? "정상" : "확인 필요"}
                          </span>
                        )}
                        {visualCuts.length > 0 && (
                          <span className="text-[0.6875rem] opacity-80">
                            · 컷 전환 {visualCuts.map((t) => `${t}s`).join(", ")}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {canFreeRemaster && (
                          <button
                            type="button"
                            disabled={anyReviewActionBusy}
                            onClick={() => void handleRunVersionQa()}
                            className="cursor-pointer rounded-md bg-white/90 px-2 py-1 text-[0.6875rem] font-semibold text-[#0F3D75] ring-1 ring-[#0F3D75]/25 hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            {runningQa ? "재검수 중…" : "AI 재검수 (0원)"}
                          </button>
                        )}
                        {canPerformReviewActions && affected.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCutNos(affected);
                              setRegenPlan("planA");
                              setActivePanel("regen");
                              setRightTab("regen");
                            }}
                            className="cursor-pointer rounded-md bg-white px-2.5 py-1 text-[0.6875rem] font-semibold text-rose-700 ring-1 ring-rose-300 hover:bg-rose-50"
                          >
                            문제 {affected.join(", ")}컷만 재생성 →
                          </button>
                        )}
                      </div>
                    </div>
                    {vqa?.summary && (
                      <p className="text-[0.75rem] font-medium">
                        화면 검수({vqa.model ?? "qwen2.5vl"}): {vqa.summary}
                      </p>
                    )}
                    {(warns.length > 0 || visualIssues.length > 0) && (
                      <ul className="list-disc space-y-0.5 pl-4 text-[0.75rem]">
                        {warns.map((w, idx) => (
                          <li key={`sw-${idx}`}>[음성] {w}</li>
                        ))}
                        {visualIssues.map((vi, idx) => (
                          <li key={`vi-${idx}`}>[화면] {vi}</li>
                        ))}
                      </ul>
                    )}
                    {sceneDescs.length > 0 && (
                      <details className="text-[0.6875rem] opacity-85">
                        <summary className="cursor-pointer font-semibold hover:underline">
                          컷별 AI 화면 분석 보기 ({sceneDescs.length}컷 · 2차 수정 자동 반영)
                        </summary>
                        <ul className="mt-1 space-y-0.5 pl-3">
                          {sceneDescs.map((d, idx) => (
                            <li key={`sd-${idx}`}>• {d}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {qa?.transcript && (
                      <p className="truncate text-[0.6875rem] opacity-75" title={qa.transcript}>
                        AI 음성 인식(STT): “{qa.transcript}”
                      </p>
                    )}
                    {hasAppeal && appeal && (
                      <div className="mt-2 space-y-2 rounded-lg border border-[#0F3D75]/15 bg-white/90 p-2.5 text-[#1E293B]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[0.75rem] font-bold text-[#0F3D75]">
                            수험생 · 공모전 심사위원 냉정 평가 ({appeal.appealScore}/100 · {appeal.grade ?? "심사 완료"})
                          </span>
                          {canPerformReviewActions &&
                            Array.isArray(appeal.topImprovements) &&
                            appeal.topImprovements.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const joined = appeal.topImprovements!.join(" / ");
                                  setRevisionPrompt(
                                    `공모전 대상급 도약을 위해 다음 심사 피드백을 반영해 개편해 주세요: ${joined}`,
                                  );
                                  setRegenPlan("planB");
                                  setActivePanel("regen");
                                  setRightTab("regen");
                                }}
                                className="cursor-pointer rounded-md bg-[#0F3D75] px-2.5 py-1 text-[0.6875rem] font-semibold text-white hover:bg-[#0B2D57]"
                              >
                                심사 피드백으로 2차 개편 채우기 →
                              </button>
                            )}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                          {[
                            { label: "첫 3초 훅", val: appeal.hookPower },
                            { label: "스토리 공감", val: appeal.storyEmotion },
                            { label: "행동 연출", val: appeal.visualAction },
                            { label: "입학 욕구", val: appeal.enrollDesire },
                            { label: "대학 정체성", val: appeal.schoolIdentity },
                          ].map((m) => (
                            <div
                              key={m.label}
                              className="rounded-md bg-slate-50 px-2 py-1 ring-1 ring-slate-200/80"
                            >
                              <div className="flex items-center justify-between text-[0.6875rem]">
                                <span className="text-slate-600">{m.label}</span>
                                <span className="font-bold text-[#0F3D75]">{m.val ?? 0}/20</span>
                              </div>
                              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className={`h-full rounded-full ${
                                    (m.val ?? 0) >= 16
                                      ? "bg-emerald-500"
                                      : (m.val ?? 0) >= 13
                                        ? "bg-sky-500"
                                        : "bg-amber-500"
                                  }`}
                                  style={{ width: `${Math.min(100, Math.max(0, ((m.val ?? 0) / 20) * 100))}%` }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                        {appeal.teenReaction && (
                          <p className="rounded-md bg-slate-50 px-2.5 py-1.5 text-[0.75rem] leading-relaxed text-slate-700">
                            <span className="font-semibold text-[#0F3D75]">고3 수험생 솔직 반응:</span> “{appeal.teenReaction}”
                          </p>
                        )}
                        {appeal.judgeVerdict && (
                          <p className="text-[0.71875rem] text-slate-600">
                            <span className="font-semibold text-slate-800">공모전 심사평:</span> {appeal.judgeVerdict}
                          </p>
                        )}
                        {Array.isArray(appeal.topImprovements) && appeal.topImprovements.length > 0 && (
                          <ul className="list-disc space-y-0.5 pl-4 text-[0.71875rem] text-slate-700">
                            {appeal.topImprovements.map((imp, idx) => (
                              <li key={`imp-${idx}`}>{imp}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* v5.0 통합 $0 리마스터 컨트롤: 시네마 자막 9종 · TVCF 모션/헤드라인 · 색보정 · 1080p CAS · 덕킹 BGM · Foley · 엔딩카드 */}
              {canFreeRemaster && (
                <div className="space-y-3 rounded-xl border hairline bg-[#F8FAFC] p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span
                        id="review-subtitle-style-label"
                        className="shrink-0 font-semibold text-[#475569]"
                      >
                        시네마 자막
                      </span>
                      <SubtitleStyleSelect
                        id="review-subtitle-style"
                        ariaLabelledBy="review-subtitle-style-label"
                        value={effectiveSubtitleStyle}
                        disabled={anyReviewActionBusy}
                        onChange={(st) => setDraftSubtitleStyle(st)}
                        className="min-w-0 flex-1 max-w-[14rem]"
                      />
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

                  {/* TVCF 모션 · 시네마 색보정 · 1080p CAS · AI 덕킹 BGM · Foley (v5.0: 템플릿 'none'이어도 전체 활성화!) */}
                  <div className="space-y-2 border-t hairline pt-2.5">
                    <TvcfTemplatePicker
                      value={effectiveTvcfTemplate}
                      disabled={anyReviewActionBusy}
                      compact
                      onChange={(tpl) => setDraftTvcfTemplate(tpl)}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="review-tvcf-bgm"
                        className="shrink-0 font-semibold text-[#475569]"
                      >
                        AI 자동 덕킹 BGM
                      </label>
                      <Select
                        id="review-tvcf-bgm"
                        aria-label="TVCF AI 자동 덕킹 배경음악"
                        compact
                        disabled={anyReviewActionBusy}
                        wrapperClassName="min-w-0 flex-1 max-w-[15rem]"
                        value={draftTvcfBgm}
                        onChange={(e) => setDraftTvcfBgm(e.target.value as BgmPresetCode | "")}
                      >
                        <option value="">
                          {req.bgmPreset && req.bgmPreset !== "none"
                            ? `원본 BGM 유지 (${bgmLabel})`
                            : "원본 오디오 유지"}
                        </option>
                        <option value="trendy_beat">경쾌한 숏폼 음악 추가 (TVCF 추천 · 0원)</option>
                        <option value="campus_bright">밝은 캠퍼스 배경음악 추가 (0원)</option>
                        <option value="acoustic_calm">따뜻한 어쿠스틱·피아노 감성 추가 (0원)</option>
                        <option value="none">AI BGM 끄기 (Kling 원음만 사용)</option>
                      </Select>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="review-cinema-look"
                        className="shrink-0 font-semibold text-[#475569]"
                      >
                        시네마 색보정 · 35mm 룩
                      </label>
                      <Select
                        id="review-cinema-look"
                        aria-label="시네마 컬러 그레이딩 룩 프리셋"
                        compact
                        disabled={anyReviewActionBusy}
                        wrapperClassName="min-w-0 flex-1 max-w-[15rem]"
                        value={draftColorLook}
                        onChange={(e) => setDraftColorLook(e.target.value)}
                      >
                        <option value="">
                          {activeVersionObj?.motionSpec?.colorLook
                            ? `현재 룩 유지 (${String(activeVersionObj.motionSpec.colorLook)})`
                            : "템플릿 자동 추천 (기본)"}
                        </option>
                        <option value="clean_campus">클린 캠퍼스 (TVCF 추천 · 0원)</option>
                        <option value="warm_golden">웜 골든 필름 (따뜻한 캠퍼스 감성 · 0원)</option>
                        <option value="cinema_2383">시네마 Kodak 2383 (살목지 트레일러 · 0원)</option>
                        <option value="vibrant_pop">바이브런트 팝 (숏폼·네온 팝 · 0원)</option>
                        <option value="none">색보정 끄기 (원본 색감)</option>
                      </Select>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="inline-flex min-h-9 sm:min-h-0 cursor-pointer items-center gap-2 text-xs font-medium text-[#334155]">
                        <input
                          type="checkbox"
                          disabled={anyReviewActionBusy}
                          checked={
                            draftUpscale1080p !== null
                              ? draftUpscale1080p
                              : Boolean(activeVersionObj?.motionSpec?.upscaleTo1080p ?? true)
                          }
                          onChange={(e) => setDraftUpscale1080p(e.target.checked)}
                          className="h-4 w-4 shrink-0 accent-[#0F3D75] disabled:cursor-not-allowed disabled:opacity-50"
                        />
                        <span>1080p 고선명(CAS) 마스터링 (0원)</span>
                      </label>
                      <label
                        className="inline-flex min-h-9 sm:min-h-0 cursor-pointer items-center gap-1.5 text-xs font-medium text-[#334155]"
                        title="학교 RTX 4090 MMAudio 44.1kHz 현장 효과음(Foley)을 강제로 켜거나 끕니다 (토킹 영상은 기본 OFF 권장)."
                      >
                        <input
                          type="checkbox"
                          disabled={anyReviewActionBusy}
                          checked={
                            draftFoleyEnabled !== null
                              ? draftFoleyEnabled
                              : Boolean(activeVersionObj?.motionSpec?.foleyEnabled ?? false)
                          }
                          onChange={(e) => setDraftFoleyEnabled(e.target.checked)}
                          className="h-4 w-4 shrink-0 accent-[#0F3D75] disabled:cursor-not-allowed disabled:opacity-50"
                        />
                        <span>현장 폴리음(MMAudio)</span>
                      </label>
                    </div>

                    {/* v5.0: 컷별 거대 TVCF 모션 헤드라인·서브라인 직접 편집기 */}
                    {effectiveTvcfTemplate !== "none" && (
                      <div className="border-t hairline pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (!showBeatEditor && !draftBeats) {
                              const curBeats = Array.isArray(activeVersionObj?.motionSpec?.beats)
                                ? activeVersionObj.motionSpec.beats
                                : editedCues.map((c, idx) => ({
                                    startSec: c.startSec,
                                    endSec: c.endSec,
                                    headline: c.sceneLabel || `${idx + 1}장면`,
                                    subline: req.dept,
                                  }));
                              setDraftBeats(curBeats.map((b) => ({ ...b })));
                            }
                            setShowBeatEditor((v) => !v);
                          }}
                          className="flex w-full cursor-pointer items-center justify-between py-1 text-xs font-semibold text-[#0F3D75] hover:underline"
                        >
                          <span>컷별 거대 TVCF 헤드라인 · 서브라인 직접 편집 (0원)</span>
                          {showBeatEditor ? (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                        {showBeatEditor && (draftBeats ?? activeVersionObj?.motionSpec?.beats) && (
                          <div className="mt-2 space-y-2 rounded-lg border hairline bg-white p-2.5">
                            {(draftBeats ?? activeVersionObj?.motionSpec?.beats ?? []).map((b, bi) => (
                              <div key={bi} className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                <input
                                  type="text"
                                  maxLength={28}
                                  value={b.headline ?? ""}
                                  placeholder={`${bi + 1}컷 거대 헤드라인 (예: 등록금 0원)`}
                                  onChange={(e) => {
                                    const base = draftBeats ?? (activeVersionObj?.motionSpec?.beats ?? []).map((x) => ({ ...x }));
                                    const next = base.map((item, idx) =>
                                      idx === bi ? { ...item, headline: e.target.value } : item,
                                    );
                                    setDraftBeats(next);
                                  }}
                                  className="rounded-md border hairline px-2 py-1.5 text-xs font-semibold text-[#0F172A] focus:border-[#0F3D75]"
                                />
                                <input
                                  type="text"
                                  maxLength={40}
                                  value={b.subline ?? ""}
                                  placeholder={`${bi + 1}컷 보조 서브라인`}
                                  onChange={(e) => {
                                    const base = draftBeats ?? (activeVersionObj?.motionSpec?.beats ?? []).map((x) => ({ ...x }));
                                    const next = base.map((item, idx) =>
                                      idx === bi ? { ...item, subline: e.target.value } : item,
                                    );
                                    setDraftBeats(next);
                                  }}
                                  className="rounded-md border hairline px-2 py-1.5 text-xs text-[#475569] focus:border-[#0F3D75]"
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* 공식 엔딩카드 ON/OFF + v5.0 커스텀 슬로건·모집기간·연락처 직접 편집 */}
                  <div className="space-y-2 border-t hairline pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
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
                      {effectiveEndingCard && (
                        <button
                          type="button"
                          onClick={() => setShowEndingEditor((v) => !v)}
                          className="cursor-pointer text-[0.71875rem] font-semibold text-[#0F3D75] hover:underline"
                        >
                          {showEndingEditor ? "문구 접기" : "엔딩카드 문구 편집"}
                        </button>
                      )}
                    </div>
                    {effectiveEndingCard && showEndingEditor && (
                      <div className="space-y-1.5 rounded-lg border hairline bg-white p-2.5">
                        <input
                          type="text"
                          maxLength={64}
                          value={
                            draftEndingFields?.headline ??
                            activeVersionObj?.motionSpec?.endingCard?.headline ??
                            `${req.dept} · 2027 수시모집`
                          }
                          onChange={(e) =>
                            setDraftEndingFields((prev) => ({
                              ...(prev ?? activeVersionObj?.motionSpec?.endingCard ?? {}),
                              headline: e.target.value,
                            }))
                          }
                          placeholder="엔딩카드 메인 헤드라인 (예: 자치행정학과 · 2027 수시모집)"
                          className="w-full rounded-md border hairline px-2.5 py-1.5 text-xs font-semibold text-[#0F172A] focus:border-[#0F3D75]"
                        />
                        <input
                          type="text"
                          maxLength={96}
                          value={
                            draftEndingFields?.subline ??
                            activeVersionObj?.motionSpec?.endingCard?.subline ??
                            "전액장학금(등록금 0원) · 신축 기숙사 · 실무 중심 교육"
                          }
                          onChange={(e) =>
                            setDraftEndingFields((prev) => ({
                              ...(prev ?? activeVersionObj?.motionSpec?.endingCard ?? {}),
                              subline: e.target.value,
                            }))
                          }
                          placeholder="핵심 혜택 서브라인"
                          className="w-full rounded-md border hairline px-2.5 py-1.5 text-xs text-[#475569] focus:border-[#0F3D75]"
                        />
                        <input
                          type="text"
                          maxLength={80}
                          value={
                            draftEndingFields?.ctaLine ??
                            activeVersionObj?.motionSpec?.endingCard?.ctaLine ??
                            "입학 안내  ipsi.cnsu.ac.kr  |  충남도립대학교"
                          }
                          onChange={(e) =>
                            setDraftEndingFields((prev) => ({
                              ...(prev ?? activeVersionObj?.motionSpec?.endingCard ?? {}),
                              ctaLine: e.target.value,
                            }))
                          }
                          placeholder="하단 안내 문구 / URL / 전화번호"
                          className="w-full rounded-md border hairline px-2.5 py-1.5 text-xs text-[#475569] focus:border-[#0F3D75]"
                        />
                      </div>
                    )}
                  </div>

                  {/* 단일 통합 무료 적용 CTA (2버튼 혼선·데이터 덮어쓰기 완전 제거!) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t hairline pt-2.5">
                    <span className="text-[0.6875rem] text-[#64748B]">
                      자막·타이포·색보정·1080p·BGM·엔딩카드 변경사항을 단 1번에 0원으로 재합성합니다.
                    </span>
                    <button
                      type="button"
                      disabled={!cuesDirty || Boolean(subtitleValidationError) || anyReviewActionBusy}
                      onClick={() => void handleSaveSubtitles(false)}
                      className="inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md bg-[#157347] px-3 py-2 sm:py-1.5 text-xs font-semibold text-white shadow-2xs hover:opacity-95 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-[#475569]"
                    >
                      <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {savingSubtitles || recomposingMotion
                          ? "무료 리마스터 합성 중…"
                          : "전체 변경사항 무료 적용 (0원)"}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {canReview && !isLatestVersion && !canFreeRemaster && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-[#92400E]">
                  <span>
                    최신 버전({latestVersionNum}차본 · v{latestVersionNum})에서만 무료 리마스터·승인·반려·재생성을 진행할 수 있습니다.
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

              {subtitleValidationError && canFreeRemaster && (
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

              {/* 장면별 자막 편집 카드 목록 (시점 점프 · 선택 시 시간/화자 미세 편집 · 자막 텍스트 · 권장 글자 수 경고 · 직전 버전 Diff) */}
              <div className="space-y-2">
                {activeCues.map((c, idx) => {
                  const isActive = idx === activeCueIdx;
                  const editable = canFreeRemaster;
                  const hasTimingOrSpeakerError = Boolean(
                    subtitleValidationError &&
                      /시작 시점|종료 시점|화자|앞 장면|초 이내/.test(subtitleValidationError),
                  );
                  const showMetaInputs = editable && (showSubtitleMeta || hasTimingOrSpeakerError);
                  const diffInfo = cueDiffs[idx];
                  // 화면 비율별 2줄 가독성 안전 글자 수 기준 (세로형 9:16은 가로 폭이 좁아 더 보수적 기준 적용)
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
                              {showMetaInputs
                                ? `${idx + 1}장면`
                                : `${idx + 1}장면 · ${c.startSec.toFixed(1)}~${displayEndSec.toFixed(1)}초`}
                            </span>
                          </button>
                          {showMetaInputs && (
                            <div className="tnum inline-flex items-center gap-1 text-xs text-[#475569]">
                              <input
                                type="number"
                                step="0.1"
                                min={0}
                                max={Math.ceil(Math.max(req.durationSec, totalSec))}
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
                                    (prev ?? selectedVersionCues).map((item, i) =>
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
                                max={Math.ceil(Math.max(req.durationSec, totalSec)) + 0.5}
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
                                    (prev ?? selectedVersionCues).map((item, i) =>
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
                          {showMetaInputs ? (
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
                                  (prev ?? selectedVersionCues).map((item, i) =>
                                    i === idx ? { ...item, speaker: val } : item,
                                  ),
                                );
                              }}
                              placeholder="화자 (선택)"
                              className="w-24 rounded-full border hairline bg-[#F8FAFC] px-2.5 py-0.5 text-xs font-medium text-[#0F3D75] placeholder:text-[#475569] focus:border-[#0F3D75] focus:bg-white disabled:cursor-not-allowed disabled:opacity-50"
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
                            (prev ?? selectedVersionCues).map((item, i) =>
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

          {/* 탭 2: 영상 재생성 스튜디오 — 2-Way 라디오(방안 A 5초 부분 교체 vs 방안 B 전체 2차 개편) + 접이식 고급 옵션 */}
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

              {/* 재생성 방식 2-Way 라디오 선택 (WAI-ARIA radiogroup 방향키 전환 지원) */}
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
                  <div className="font-bold text-[#157347]">
                    방안 B · 전체 {latestVersionNum + 1}차본 개편
                  </div>
                  <p className="mt-0.5 text-xs text-[#475569]">
                    전체 분위기 · 대본 · 연출 일괄 개편
                  </p>
                </button>
              </div>

              {/* 방안 A 폼: 원하는 5초 장면만 골라 장면별 수정 지시(프리셋 칩 포함)로 최소 비용 교체 */}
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
                      text={`어색한 5초 장면만 골라 다시 만들고, ${latestVersionNum}차본 영상의 주인공 얼굴·복장을 자동으로 이어받아 이질감과 비용을 줄입니다.`}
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
                          ? `${formatKrwApprox(selectedCutsCost)} · 한도 초과`
                          : `예상 ${formatKrwApprox(selectedCutsCost)}`}
                      </span>
                    )}
                  </button>
                </div>
              )}

              {/* 방안 B 폼: 전체 복장·톤·대본을 2차 연속 버전으로 일괄 개편 (기존 주인공 얼굴·복장 유지 토글) */}
              {regenPlan === "planB" && (
                <div className="space-y-3 rounded-xl border border-emerald-700/25 bg-emerald-50/35 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#065F46]">
                      전체 톤 · 복장 · 대본 {latestVersionNum + 1}차본 연속 수정 ({req.durationSec}초)
                    </span>
                    <InfoTip
                      align="right"
                      label={`전체 ${latestVersionNum + 1}차본 연속 수정 안내`}
                      text={`수정 요청을 AI가 전체 장면에 반영하고, ${latestVersionNum}차본 영상의 주인공 얼굴·복장을 이어받아 자연스럽게 이어지는 ${latestVersionNum + 1}차본을 만듭니다.`}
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
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-[#0F172A] sm:min-h-0">
                    <input
                      type="checkbox"
                      checked={keepProtagonist}
                      onChange={(e) => setKeepProtagonist(e.target.checked)}
                      className="h-4 w-4 accent-[#157347]"
                    />
                    <span>
                      기존 영상의 주인공 얼굴·기본 인상 유지{" "}
                      <span className="font-normal text-[#475569]">(복장 변경 지시 시 복장만 교체)</span>
                    </span>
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
                        label: `전체 ${latestVersionNum + 1}차본 연속 수정 (${keepProtagonist ? "주인공 유지" : "새 인물"})`,
                        costUsd: videoRegenCost,
                      });
                    }}
                    className="flex min-h-11 sm:min-h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-lg bg-[#157347] px-3.5 py-2 text-left text-xs font-semibold text-white hover:opacity-95 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-[#475569]"
                  >
                    <span>
                      {submittingRegen
                        ? `${latestVersionNum + 1}차본 요청 중…`
                        : `지시 내용으로 ${latestVersionNum + 1}차본 만들기`}
                    </span>
                    <span className="tnum shrink-0">
                      {videoRegenOverBudget
                        ? `${formatKrwApprox(videoRegenCost)} · 한도 초과`
                        : `예상 ${formatKrwApprox(videoRegenCost)}`}
                    </span>
                  </button>
                </div>
              )}

              {/* 접이식 고급 전체 재생성 옵션 (무료 TTS 재합성 / 전체 컷 재생성 / 대본부터 처음부터 재생성) */}
              <div className="border-t hairline pt-2">
                <button
                  type="button"
                  aria-expanded={showAdvancedRegen}
                  aria-controls="review-advanced-regen-panel"
                  onClick={() => setShowAdvancedRegen((v) => !v)}
                  className="flex min-h-11 sm:min-h-0 w-full cursor-pointer items-center justify-between py-2 sm:py-1.5 text-xs font-semibold text-[#475569] hover:text-[#0F172A]"
                >
                  <span>고급 재촬영 옵션 (전체 클립 · 대본부터 처음부터)</span>
                  {showAdvancedRegen ? (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                {showAdvancedRegen && (
                  <div id="review-advanced-regen-panel" className="mt-2 space-y-1.5">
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
                              setPendingRegen({
                                target: opt.key,
                                label: opt.label,
                                costUsd: opt.cost,
                              });
                            }}
                            className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border hairline bg-white px-3 py-2 text-left text-xs font-medium text-[#0F172A] hover:border-[#0F3D75]/50 hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-[#64748B] sm:min-h-0"
                          >
                            <span>{opt.label}</span>
                            <span className="tnum shrink-0 font-semibold text-[#0F3D75]">
                              {overBudget
                                ? `${formatKrwApprox(opt.cost)} · 한도 초과`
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

          {/* 하단 검수 의사결정 영역 — 검수 가능 시 승인/반려 폼(재생성 탭과 상호 배타), 그 외 상태·역할은 읽기 전용 자산 액션 표시 */}
          {canReview ? (
            <div id="review-decision-box" className="scroll-mt-24 space-y-3.5 border-t hairline pt-5 text-sm">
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
                    className="tnum inline-flex min-h-11 sm:min-h-0 cursor-pointer items-center gap-1 rounded-md border hairline-strong bg-[#F8FAFC] px-2.5 py-2 sm:px-2 sm:py-0.5 text-[0.6875rem] font-semibold text-[#0F3D75] transition hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-45"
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

              {/* 하단 단일 주요 승인 CTA (자가 승인·구버전·처리 중 비활성화, 클릭 시 최종 확인 모달 경유) */}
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
                      ? "최종 승인하기"
                      : "검수 승인 완료"}
              </button>

              {/* 반려(수정 요청) 토글 버튼 — 반려 패널을 열 때 재생성 탭이 열려 있으면 자막 탭으로 돌려 상호 배타성 유지 */}
              <button
                type="button"
                disabled={!isLatestVersion || anyReviewActionBusy}
                aria-expanded={activePanel === "reject"}
                aria-controls="review-reject-panel"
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
                <div
                  id="review-reject-panel"
                  className="space-y-2.5 rounded-lg border border-red-200 bg-red-50/70 p-3.5"
                >
                  <label htmlFor="reject-reason" className="sr-only">
                    반려 사유 선택
                  </label>
                  <Select
                    id="reject-reason"
                    aria-label="반려 사유 선택"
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
                    <option value="" disabled>
                      반려 사유 선택 (필수)
                    </option>
                    {REJECT_REASONS.map((rr) => (
                      <option key={rr.code} value={rr.code}>
                        {rr.label}
                      </option>
                    ))}
                  </Select>
                  <p className="text-xs leading-relaxed text-[#7F1D1D]">
                    반려 자체는 추가 비용이 발생하지 않으며(무료), 최종 승인이 보류되고 요청자에게 수정 알림이 전송됩니다.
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
            // 비검수 권한(요청자) 또는 이미 승인·반려된 상태용 읽기 전용 안내 및 후속 액션(MP4 · SRT · 문구 · 재제출 · 복제)
            (() => {
              const isAdmin = currentUser?.role === "ADMIN";
              const canViewArchive =
                isAdmin ||
                (currentUser?.role === "REVIEWER" &&
                  hasRolePermission("REVIEWER", "reviewVideo", policy));

              const isUploadReady =
                req.status === "PUBLISH_PENDING" ||
                req.status === "PUBLISH_SCHEDULED" ||
                req.status === "PUBLISHED";

              const readonlyHeadline = isUploadReady
                ? "검수 승인 완료 · 업로드 준비됨"
                : req.status === "REJECTED"
                  ? "반려됨 · 요청자 수정 대기"
                  : "읽기 전용 열람 모드";

              const readonlyDesc = isUploadReady
                ? canDownloadMp4
                  ? "최종 검수가 끝난 영상입니다. 아래에서 유튜브·SNS·충남도립대학교 공식 홈페이지 업로드용 MP4·자막(.srt)·설명 문구를 바로 내려받고 복사할 수 있습니다."
                  : canViewArchive
                    ? "최종 검수가 완료되었습니다. 자막(.srt)과 업로드 문구는 바로 복사할 수 있으며, MP4 다운로드가 필요하면 충남도립대학교 관리자에게 권한 허용을 요청해 주세요."
                    : `최종 검수가 완료되었습니다. 유튜브·홈페이지 업로드용 MP4 파일이 필요하면 충남도립대학교 관리자(${PORTAL_META.phone})로 요청해 주세요.`
                : req.status === "REJECTED"
                  ? canEditThis
                    ? "반려 의견을 확인한 뒤 스튜디오에서 내용을 수정해 다시 제출해 주세요."
                    : "요청자에게 수정 요청이 전달되었습니다. 요청자가 수정·재제출하면 다시 검수 대기 목록에 등록됩니다."
                  : "검수 승인·반려는 검수자 또는 관리자 계정에서 진행할 수 있습니다.";

              return (
                <div className="surface-inset space-y-3.5 border-t hairline p-4 text-[0.8125rem]">
                  <div className="space-y-1">
                    <div className="font-bold text-[#0F172A]">{readonlyHeadline}</div>
                    <p className="text-xs leading-relaxed text-[#475569]">{readonlyDesc}</p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {isUploadReady && canDownloadMp4 && (
                      <button
                        type="button"
                        disabled={downloading}
                        onClick={handleDownload}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-3.5 text-xs font-semibold text-white hover:bg-[#0A2E5C] disabled:opacity-50 sm:h-9 sm:min-h-0"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        {downloading ? "준비 중…" : "MP4 다운로드"}
                      </button>
                    )}

                    {isUploadReady && activeCues.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            const res = downloadSubtitleSrt({
                              title: req.title,
                              version: selectedVersion,
                              cues: activeCues,
                            });
                            showToast(`자막 파일 ‘${res.filename}’을 내려받았습니다.`, {
                              type: "success",
                            });
                          } catch (err) {
                            showToast(
                              err instanceof Error ? err.message : "내려받을 자막이 없습니다.",
                              { type: "warning" },
                            );
                          }
                        }}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#EEF2F6] sm:h-9 sm:min-h-0"
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        자막 (.srt)
                      </button>
                    )}

                    {isUploadReady && (
                      <button
                        type="button"
                        onClick={async () => {
                          const caption = buildUploadCaptionText({
                            title: req.title,
                            dept: req.dept,
                            durationSec: req.durationSec,
                            aspectRatio: aspectCode,
                            summary: req.purpose,
                            cues: activeCues,
                            aiNoticeText: policy.aiWatermarkText,
                            portalPhone: PORTAL_META.phone,
                            admissionsUrl: PORTAL_META.admissionUrl,
                          });
                          const ok = await copyToClipboard(caption);
                          if (ok) {
                            showToast("유튜브·SNS·홈페이지 업로드 문구를 복사했습니다.", {
                              type: "success",
                            });
                          } else {
                            showToast("클립보드 자동 복사에 실패했습니다.", { type: "warning" });
                          }
                        }}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#EEF2F6] sm:h-9 sm:min-h-0"
                      >
                        <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
                        업로드 문구 복사
                      </button>
                    )}

                    {req.status === "REJECTED" && canEditThis && (
                      <Link
                        href={`/requests/${req.id}/edit`}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#0F3D75] px-3.5 text-xs font-semibold text-white hover:bg-[#0A2E5C] sm:h-9 sm:min-h-0"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        스튜디오에서 수정 · 재제출
                      </Link>
                    )}

                    {canCreateRequest && (
                      <button
                        type="button"
                        onClick={() => router.push(`/requests/new?duplicate=${req.id}`)}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#EEF2F6] sm:h-9 sm:min-h-0"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        이 설정으로 새 영상 복제
                      </button>
                    )}

                    {isUploadReady && canViewArchive && (
                      <Link
                        href="/publications"
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[#0F3D75]/30 bg-white px-3 text-xs font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/5 sm:h-9 sm:min-h-0"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        완성 영상 보관함
                      </Link>
                    )}
                  </div>
                </div>
              );
            })()
          )}

          {/* 검수 이력 타임라인 — 코멘트 속 `[MM:SS]` 패턴을 클릭 가능한 플레이어 시점 이동 칩으로 자동 파싱 */}
          {req.reviews.length > 0 && (
            <div className="space-y-2 border-t hairline pt-4 text-[0.8125rem]">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-[#475569]">검수 이력</h2>
                <span className="text-xs text-[#64748B]">타임코드 클릭 시 즉시 이동</span>
              </div>
              {req.reviews.map((rv) => (
                <div key={rv.id} className="surface-inset px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-[#475569]">
                    <span className="flex items-center gap-1.5 font-medium">
                      <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-xs font-semibold text-[#0F172A]">
                        {`${rv.version}차본 (v${rv.version})`}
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

      {/* 9-4b. 하단 참조 정보 영역 — 대본·장면 구성 + 원본 요청 정보를 Sticky 플레이어 밖으로 분리해 자유롭게 펼쳐볼 수 있도록 배치 */}
      <div className={`grid grid-cols-1 gap-4 ${planSnapshotMeta ? "lg:grid-cols-2" : ""}`}>
        {planSnapshotMeta && (
          <details className="surface-panel group self-start overflow-hidden text-xs">
            <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-2.5 font-semibold text-[#0F172A] hover:bg-[#F8FAFC] sm:min-h-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-[#E8EFF8] px-2 py-0.5 text-[0.6875rem] font-bold text-[#0F3D75]">
                  {`${selectedVersion}차본 대본·장면 구성`}
                </span>
                <span className="text-[#334155]">
                  {planSnapshotMeta.snap.proposalName
                    ? planSnapshotMeta.snap.proposalCode &&
                      !planSnapshotMeta.snap.proposalName.startsWith(
                        `${planSnapshotMeta.snap.proposalCode}안`,
                      )
                      ? `${planSnapshotMeta.snap.proposalCode}안 · ${planSnapshotMeta.snap.proposalName}`
                      : planSnapshotMeta.snap.proposalName
                    : `${planSnapshotMeta.snapScenes.length}개 장면 구성`}
                </span>
                {planSnapshotMeta.changedSceneNos.size > 0 && prevVersionObj && (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-[#157347]">
                    {`${prevVersionObj.version}차본 대비 ${planSnapshotMeta.changedSceneNos.size}장면 변경`}
                  </span>
                )}
              </div>
              <span className="text-[0.6875rem] font-medium text-[#475569] group-open:hidden">
                펼쳐서 보기 ▾
              </span>
              <span className="hidden text-[0.6875rem] font-medium text-[#475569] group-open:inline">
                접기 ▴
              </span>
            </summary>
            <div className="space-y-3 border-t hairline bg-[#F8FAFC]/60 px-4 py-3.5">
              <div className="space-y-1">
                {planSnapshotMeta.snap.title && (
                  <div className="break-words text-sm font-bold text-[#0F172A]">
                    {planSnapshotMeta.snap.title}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2 text-[0.6875rem] text-[#475569]">
                  {planSnapshotMeta.snap.dept && <span>{planSnapshotMeta.snap.dept}</span>}
                  {planSnapshotMeta.snap.durationSec && (
                    <span>{`· ${planSnapshotMeta.snap.durationSec}초`}</span>
                  )}
                  {planSnapshotMeta.snap.tone && <span>{`· 톤: ${planSnapshotMeta.snap.tone}`}</span>}
                </div>
                {planSnapshotMeta.snap.purpose && (
                  <p className="whitespace-pre-line break-words leading-relaxed text-[#334155]">
                    {planSnapshotMeta.snap.purpose}
                  </p>
                )}
              </div>
              {planSnapshotMeta.snapScenes.length > 0 && (
                <div className="space-y-2">
                  {planSnapshotMeta.snapScenes.map((sc) => {
                    const sceneChanged = planSnapshotMeta.changedSceneNos.has(sc.sceneNo);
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
                            <span className="tnum rounded bg-[#0F3D75]/10 px-1.5 py-0.5 text-[0.6875rem] text-[#0F3D75]">
                              {`${sc.sceneNo}장면`}
                            </span>
                            {sc.timeRangeLabel && (
                              <span className="tnum text-[0.6875rem] text-[#475569]">
                                {sc.timeRangeLabel}
                              </span>
                            )}
                            {sc.label && <span>{sc.label}</span>}
                          </div>
                          {sceneChanged && prevVersionObj && (
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-[#065F46]">
                              {`${prevVersionObj.version}차본 대비 변경`}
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
                            <summary className="cursor-pointer text-[0.6875rem] text-[#475569] hover:text-[#0F3D75]">
                              영상 연출 상세 보기
                            </summary>
                            <p className="mt-1 rounded bg-[#F8FAFC] p-2 font-mono text-[0.6875rem] leading-relaxed text-[#475569]">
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
        )}

        {/* 접이식 원본 요청 정보 요약 (학과·요청자·목적·배경음악·첨부 수량) */}
        <div className="surface-panel self-start overflow-hidden text-sm">
          <button
            type="button"
            aria-expanded={infoOpen}
            aria-controls="review-request-info-panel"
            onClick={() => setInfoOpen((v) => !v)}
            className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-semibold hover:bg-[#F8FAFC] sm:min-h-0"
          >
            <span className="min-w-0 truncate">
              {`요청 정보 · ${req.dept} ${req.requesterName} · ${req.durationSec}초 (5초×${totalCutCount}장면 · ${resCode} · ${aspectCode})`}
            </span>
            {infoOpen ? (
              <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
          </button>
          {infoOpen && (
            <div
              id="review-request-info-panel"
              className="space-y-2 border-t hairline px-5 py-4 text-[0.8125rem] text-[#4B5563]"
            >
              <div className="break-words">
                <strong className="text-[#111827]">목적:</strong> {req.purpose}
              </div>
              <div>
                <strong className="text-[#111827]">사양 · 배경음악:</strong>{" "}
                {`${resCode} · ${aspectCode} · ${bgmLabel}`}
              </div>
              <div>
                <strong className="text-[#111827]">희망 배포일:</strong> {req.desiredPublishDate}
              </div>
              <div>
                <strong className="text-[#111827]">첨부:</strong>{" "}
                {`문서 ${req.documents.length}건 · 사진 ${req.photos.length}장`}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 9-5. 안전장치 확인 모달 3종 (미저장 자막 이탈 보호 / 최종 승인 확인 / 유료 재생성 비용 확인) */}

      {/* 모달 1: 미저장 자막 이탈 보호 다이얼로그 — "무료 반영 후 진행" 또는 "수정 버리고 진행" 2중 선택 */}
      <ConfirmDialog
        open={Boolean(pendingAction)}
        onClose={() => setPendingAction(null)}
        title="수정 중인 자막이 아직 반영되지 않았습니다"
        message="자막 오타 수정 내용을 영상에 추가 비용 없이 먼저 반영한 뒤 계속 진행하시겠습니까?"
        confirmLabel={
          pendingAction?.type === "approve"
            ? "수정 자막 반영 후 승인 확인"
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
            const nextMotionSpec: Record<string, unknown> = {};
            if (draftColorLook) nextMotionSpec.colorLook = draftColorLook;
            if (draftUpscale1080p !== null) nextMotionSpec.upscaleTo1080p = draftUpscale1080p;
            if (draftBeats && draftBeats.length > 0) nextMotionSpec.beats = draftBeats;
            ok = await recomposeMotionLightweight(req.id, selectedVersion, {
              tvcfTemplate: effectiveTvcfTemplate,
              subtitleStyle: effectiveSubtitleStyle,
              includeEndingCard: effectiveEndingCard,
              cues: normalized.length > 0 ? normalized : undefined,
              ...(draftTvcfBgm ? { bgmPreset: draftTvcfBgm } : {}),
              ...(draftFoleyEnabled !== null ? { foleyEnabled: draftFoleyEnabled } : {}),
              ...(draftEndingFields ? { endingCard: draftEndingFields } : {}),
              ...(Object.keys(nextMotionSpec).length > 0 ? { motionSpec: nextMotionSpec } : {}),
            });
          } finally {
            savingSubtitlesRef.current = false;
            setSavingSubtitles(false);
          }
          if (!ok) return;
          const act = pendingAction;
          // 페이지 이탈이 수반되는 후속 액션은 cuesDirty 해제 이펙트의 센티넬 자동 back()과 충돌하지 않도록 먼저 플래그 설정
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
          // v6.1: 서버에 이미 저장 완료되었으므로 모든 임시 편집 상태(11개)를 즉시 초기화
          resetAllRemasterDrafts();
          setPendingAction(null);
          if (act?.type === "approve") {
            setDiscardDraftsOnApprove(false);
            setApproveConfirmOpen(true);
            return;
          }
          if (act?.type === "reject") await executeReject();
          else if (act?.type === "regen")
            await executeRegen(act.target, act.sceneNos, act.cutPrompts, act.revisionOptions);
          else if (act?.type === "navigate") navigateAwayCleanly(act.href);
          else if (act?.type === "version") applyVersionSwitch(act.version);
          else if (act?.type === "back") {
            // 센티넬 엔트리가 스택 맨 위에 추가되어 있으므로 go(-2)로 센티넬과 현재 페이지를 함께 건너뛰어 실제 이전 페이지로 복귀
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
          if (act?.type === "approve") {
            // 최종 승인 모달에서 취소하더라도 작성 중이던 자막 편집이 사라지지 않도록 확정 시점까지 보존
            setPendingAction(null);
            setDiscardDraftsOnApprove(true);
            setApproveConfirmOpen(true);
            return;
          }
          resetAllRemasterDrafts();
          setPendingAction(null);
          if (act?.type === "reject") await executeReject();
          else if (act?.type === "regen")
            await executeRegen(act.target, act.sceneNos, act.cutPrompts, act.revisionOptions);
          else if (act?.type === "navigate") navigateAwayCleanly(act.href);
          else if (act?.type === "version") applyVersionSwitch(act.version);
          else if (act?.type === "back") {
            // 미저장 자막을 폐기하고 뒤로갈 때도 센티넬 엔트리를 포함해 2단계 뒤로 이동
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

      {/* 모달 2: 최종 승인 확인 다이얼로그 — 1클릭 실수 승인을 방지하고 최종 사양·비용·공개 범위·되돌림 불가 고지 */}
      <ConfirmDialog
        open={approveConfirmOpen}
        onClose={() => {
          if (!submittingReviewRef.current) {
            setApproveConfirmOpen(false);
            setDiscardDraftsOnApprove(false);
          }
        }}
        title="이 영상을 최종 승인할까요?"
        message={[
          `• 최종 사양: ${latestVersionNum}차본 · ${resCode} · ${req.durationSec}초 (${showWatermarkOverlay ? "AI 고지 포함" : "AI 고지 미포함"} · ${effectiveEndingCard ? "공식 엔딩카드 포함" : "엔딩카드 미포함"})`,
          `• 누적 제작 비용: ${formatKrwApprox(req.totalCostUsd)} (승인 자체는 추가 비용 없음)`,
          "• 승인 후 진행: '승인 완료' 상태로 전환되며, '완성 영상 보관함'에서 유튜브·SNS·충남도립대학교 공식 홈페이지 업로드용 MP4·자막(.srt)·설명 문구를 바로 내려받고 복사할 수 있습니다.",
          "• 되돌림 안내: 승인 후에는 검수자가 직접 취소할 수 없으며, 수정이 필요하면 관리자에게 요청해야 합니다.",
        ].join("\n")}
        confirmLabel="최종 승인 확정"
        onConfirm={async () => {
          try {
            if (discardDraftsOnApprove) {
              resetAllRemasterDrafts();
              setDiscardDraftsOnApprove(false);
            }
            await executeApprove();
          } finally {
            setApproveConfirmOpen(false);
          }
        }}
      />

      {/* 모달 3: 재생성 실행 확인 다이얼로그 (유료/무료 공용 — 1클릭 실수 파이프라인 리셋 방지) */}
      <ConfirmDialog
        open={Boolean(pendingRegen)}
        onClose={() => setPendingRegen(null)}
        title={
          pendingRegen && pendingRegen.costUsd <= 0
            ? "무료 재생성을 실행할까요?"
            : "유료 재생성을 실행할까요?"
        }
        message={
          pendingRegen
            ? pendingRegen.costUsd <= 0
              ? [
                  `‘${pendingRegen.label}’ 실행 시 추가 비용 없이(0원) 새 버전(${req.currentVersion}차본 → ${req.currentVersion + 1}차본)이 생성됩니다.`,
                  "• 진행 중에는 영상 상태가 '만드는 중'으로 전환되며 완료 후 다시 검수할 수 있습니다.",
                  `• 기존 ${req.currentVersion}차본은 그대로 보관되어 언제든 비교·확인할 수 있습니다.`,
                ].join("\n")
              : [
                  `‘${pendingRegen.label}’ 실행 시 예상 ${formatKrwApprox(pendingRegen.costUsd)} (${formatUsd(pendingRegen.costUsd)})의 비용이 추가되며, 새 버전(${req.currentVersion}차본 → ${req.currentVersion + 1}차본)이 생성됩니다.`,
                  `• 기존 ${req.currentVersion}차본은 그대로 보관되어 언제든 비교·확인할 수 있습니다.`,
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
      {/* v5.0 모달 4: 1클릭 학과 시리즈 복제("이 컨셉으로 다른 학과 버전 만들기") */}
      <Modal
        open={cloneDeptModalOpen}
        onClose={() => {
          if (!cloningDept) setCloneDeptModalOpen(false);
        }}
        title="이 컨셉으로 다른 학과 버전 만들기"
      >
        <div className="space-y-4 text-sm">
          <p className="text-xs leading-relaxed text-[#475569]">
            현재 영상의 검증된 스타일(<strong>{effectiveTvcfTemplate}</strong> ·{" "}
            <strong>{aspectCode}</strong> · <strong>{req.durationSec}초</strong>)을 그대로 유지하면서,
            선택한 학과의 <strong>공식 DSLR 화보 4장</strong>과{" "}
            <strong>학과 스토리 DNA(공감 훅·공식 팩트·진로)</strong>로 새 초안을 자동 생성합니다.
          </p>
          <div>
            <label htmlFor="clone-target-dept" className="mb-1.5 block text-xs font-semibold text-[#334155]">
              대상 학과 선택 (14개 공식 학과)
            </label>
            <Select
              id="clone-target-dept"
              wrapperClassName="w-full"
              value={cloneTargetDept}
              onChange={(e) => setCloneTargetDept(e.target.value)}
            >
              {CNSU_DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={cloningDept}
              onClick={() => setCloneDeptModalOpen(false)}
              className="h-9 cursor-pointer rounded-lg border hairline-strong bg-white px-4 text-xs font-semibold text-[#475569] hover:bg-slate-50"
            >
              취소
            </button>
            <button
              type="button"
              disabled={cloningDept || !cloneTargetDept}
              onClick={() => void handleCloneForDept()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-4 text-xs font-semibold text-white hover:bg-[#0A2E5C] disabled:opacity-50"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{cloningDept ? "학과 버전 생성 중…" : `${cloneTargetDept} 초안 바로 만들기`}</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
