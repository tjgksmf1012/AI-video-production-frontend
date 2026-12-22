"use client";

/**
 * S07 배포 관리 / 배포 현황 화면(`/publications`).
 *
 * - 전체 시스템에서의 역할:
 *   S06 검수실(`/requests/[id]/review`)에서 최종 승인(`PUBLISH_PENDING`)된 영상을
 *   충남도립대학교 공식 공개 페이지(`/shorts/[id]`)로 즉시 또는 예약 게시하고,
 *   전체 배포 이력의 공개 URL 복사·MP4 다운로드·CSV 내보내기·예약 취소·게시 내리기를 관리한다.
 * - URL 쿼리 파라미터 (북마크·새로고침·공유 동기화):
 *   - `status`: 배포 이력 상태 필터(`PUBLISHED` | `SCHEDULED` | `CANCELED` | `FAILED`, 기본 전체)
 *   - `q`: 콘텐츠명·학과 검색어 (250ms 디바운스 + `lastPushedQuery` 에코 방어)
 *   - `page` / `size`: 배포 이력 페이지 번호 및 보기 개수(10 | 20 | 50)
 * - 역할별 동작:
 *   - ADMIN(입학홍보처 관리자): 배포 대기 목록 선택, 즉시/예약 배포 실행, 예약 취소, 게시 내리기, MP4 다운로드, CSV 내보내기 전체 권한.
 *   - REVIEWER(검수자, `reviewVideo` 정책 활성 시): 열람 전용 '배포 현황' 모드로 동작 — 승인 후 배포 대기 요약, 배포 이력 검색/필터,
 *     공개 페이지 확인, 링크 복사, CSV(및 정책상 `downloadMp4` 허용 시 MP4)만 이용 가능하며 게시 실행·취소·내리기는 숨김.
 *   - REQUESTER 등 비권한자: 즉시 접근 차단 안내 카드를 표시한다.
 * - 핵심 UX·안전 규칙:
 *   1) 예약 배포 시각은 한국 표준시(KST) 기준으로 현재 시각 이후 ~ 최대 5년 이내(윤년 2/29 보정)만 허용한다.
 *   2) 배포 실행(`publishingRef`) 및 요청별 MP4 다운로드(`downloadingIdsRef`)에 동기 ref 가드를 두어 중복 요청을 차단한다.
 *   3) 즉시 공개·예약 등록·예약 취소·게시 내리기 모두 `ConfirmDialog` 2차 확인을 거쳐 대외 노출 사고를 예방한다.
 */
import { Check, Copy, Download, ExternalLink, Globe, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Select } from "@/components/ui/select";
import { VideoThumbnail } from "@/components/ui/video-thumbnail";
import { buildPublicShareUrl, resolveMediaUrl, resolveRequestThumbnailUrl } from "@/lib/config";
import {
  useAdminDomain,
  useAppActions,
  useAuthPolicy,
  useRequestsStore,
  useToast,
} from "@/lib/mock-store";
import { copyToClipboard } from "@/lib/utils/clipboard";
import { downloadCsv } from "@/lib/utils/csv";
import { formatDurationTimecode, getNowKstDateTimeLocal } from "@/lib/utils/date";
import { downloadVideoAsset } from "@/lib/utils/download";
import { hasRolePermission } from "@/lib/utils/permissions";
import type { PublicationRecord } from "@/types/domain";

// ==========================================================================
// 1. 배포 상태 메타데이터 및 기본 예약 시각 헬퍼
// ==========================================================================

/** 배포 이력 상태 코드별 한글 표시 라벨 및 상태 점(dot) 색상 */
const PUB_STATUS_META = {
  SCHEDULED: { label: "예약됨", dot: "#0F3D75" },
  PUBLISHED: { label: "배포 완료", dot: "#157347" },
  FAILED: { label: "실패", dot: "#C81E1E" },
  CANCELED: { label: "취소", dot: "#64748B" },
} as const;

/** 알 수 없는 상태 코드가 들어와도 화면이 깨지지 않도록 기본 메타를 반환한다. */
function getPubStatusMeta(status: PublicationRecord["status"]) {
  return PUB_STATUS_META[status] ?? { label: String(status ?? "확인 중"), dot: "#64748B" };
}

/**
 * 예약 배포 입력창의 초기 기본값(내일 오전 09:00, Asia/Seoul 기준 `YYYY-MM-DDTHH:mm`)을 생성한다.
 * 브라우저 로컬 타임존이 KST가 아니더라도 대학 운영 기준(KST)에 맞춰 날짜가 어긋나지 않게 계산한다.
 */
function defaultFutureDateTimeLocal(): string {
  const now = new Date();
  const future = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(future);
  return `${parts}T09:00`;
}

// ==========================================================================
// 2. 권한 판별 · 배포 대기 상태 · 예약 일시 유효성 검증(PublicationsPageInner)
// ==========================================================================

/**
 * S07 배포 관리/현황 본문 컴포넌트.
 * 관리자 배포 실행 패널, 검수자 열람 전용 요약, URL 동기화 배포 이력 테이블/카드, 3종 확인 모달을 관리한다.
 */
function PublicationsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentUser, isMockMode, policy } = useAuthPolicy();
  const { requests, domainHydrating, domainErrors } = useRequestsStore();
  const { publications } = useAdminDomain();
  const {
    refreshServerData,
    refreshRequest,
    publishRequest,
    cancelPublication,
    unpublishPublication,
    resolveVideoDownloadUrl,
  } = useAppActions();
  const { showToast } = useToast();

  // 역할 기반 접근 권한 판별: 관리자는 전체 관리, 검수자는 reviewVideo 정책이 켜져 있을 때 열람 전용 접근 허용
  const currentUserId = currentUser?.id;
  const currentUserRole = currentUser?.role;
  const isAdmin = currentUserRole === "ADMIN";
  const canViewPublications =
    isAdmin ||
    (currentUserRole === "REVIEWER" && hasRolePermission(currentUserRole, "reviewVideo", policy));
  const canDownloadMp4 = hasRolePermission(currentUserRole, "downloadMp4", policy);
  useEffect(() => {
    if (isMockMode || !canViewPublications || !currentUserId) return;
    void refreshServerData();
  }, [isMockMode, currentUserId, canViewPublications, refreshServerData]);

  // 검수 승인되어 홈페이지 게시를 기다리는 요청 목록(PUBLISH_PENDING) 및 검수 대기 건수
  const pendingList = useMemo(
    () => requests.filter((r) => r.status === "PUBLISH_PENDING"),
    [requests],
  );
  const reviewPendingCount = useMemo(
    () => requests.filter((r) => r.status === "REVIEW_PENDING").length,
    [requests],
  );

  const [selectedReqId, setSelectedReqId] = useState<number | null>(pendingList[0]?.id ?? null);
  const [mode, setMode] = useState<"IMMEDIATE" | "SCHEDULED">("IMMEDIATE");
  const [scheduledAt, setScheduledAt] = useState(defaultFutureDateTimeLocal);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  // 배포 실행 버튼 연타 시 중복 발행 방지용 동기 ref
  const publishingRef = useRef(false);
  const copyTimerRef = useRef<number | null>(null);
  const [pendingPublish, setPendingPublish] = useState<{
    id: number;
    title: string;
    dept: string;
    mode: "IMMEDIATE" | "SCHEDULED";
    scheduledAt: string;
  } | null>(null);
  // URL ?status= 파라미터 화이트리스트 검증 (허용 외 값은 ALL로 정규화)
  const rawPubStatus = searchParams.get("status");
  const pubStatusFilter: "ALL" | PublicationRecord["status"] =
    rawPubStatus === "PUBLISHED" ||
    rawPubStatus === "SCHEDULED" ||
    rawPubStatus === "CANCELED" ||
    rawPubStatus === "FAILED"
      ? rawPubStatus
      : "ALL";

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [downloadingIds, setDownloadingIds] = useState<Set<number>>(() => new Set());
  const downloadingIdsRef = useRef<Set<number>>(new Set());
  const [pendingCancelPub, setPendingCancelPub] = useState<PublicationRecord | null>(null);
  const [pendingUnpublishPub, setPendingUnpublishPub] = useState<PublicationRecord | null>(null);

  // 예약 배포 허용 상한: 현재 KST 시각으로부터 5년 뒤 (윤년 2월 29일에 접속 시 평년 2월 28일로 보정)
  const maxScheduleDateTime = useMemo(() => {
    const nowStr = getNowKstDateTimeLocal();
    const yr = Number(nowStr.slice(0, 4));
    if (!Number.isFinite(yr)) return "2031-12-31T23:59";
    const nextYr = yr + 5;
    const rest = nowStr.slice(4);
    const isNextLeap = (nextYr % 4 === 0 && nextYr % 100 !== 0) || nextYr % 400 === 0;
    if (!isNextLeap && rest.startsWith("-02-29")) {
      return `${nextYr}-02-28${rest.slice(6)}`;
    }
    return `${nextYr}${rest}`;
  }, []);

  // 예약 배포 모드에서 입력 일시의 과거/5년 초과 여부를 실시간 검증
  const scheduleValidationError = useMemo(() => {
    if (mode !== "SCHEDULED") return null;
    if (!scheduledAt) return "예약 배포 일시를 선택해 주세요.";
    if (scheduledAt <= getNowKstDateTimeLocal()) {
      return "예약 배포 일시는 현재 시각 이후로 선택해 주세요.";
    }
    if (scheduledAt > maxScheduleDateTime) {
      return "예약 배포는 현재로부터 최대 5년 이내로만 설정할 수 있습니다.";
    }
    return null;
  }, [mode, scheduledAt, maxScheduleDateTime]);
  const isScheduledInvalid = Boolean(scheduleValidationError);

  const immediateRadioRef = useRef<HTMLButtonElement>(null);
  const scheduledRadioRef = useRef<HTMLButtonElement>(null);

  // ==========================================================================
  // 3. URL 동기화 검색(250ms 디바운스) · 배포 이력 필터링 및 페이지네이션
  // ==========================================================================

  // URL-synced history state with 250ms debounced search (자신이 push한 URL 에코로 키 입력 유실 방지 — v2.27)
  const urlQuery = searchParams.get("q") || "";
  const [prevUrlQuery, setPrevUrlQuery] = useState(urlQuery);
  const [lastPushedQuery, setLastPushedQuery] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState(urlQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(urlQuery);

  if (prevUrlQuery !== urlQuery) {
    setPrevUrlQuery(urlQuery);
    if (lastPushedQuery === urlQuery) {
      setLastPushedQuery(null);
    } else {
      setSearchInput(urlQuery);
      setDebouncedQuery(urlQuery);
    }
  }

  const pageSize = ([10, 20, 50].includes(Number(searchParams.get("size")))
    ? Number(searchParams.get("size"))
    : 10) as 10 | 20 | 50;
  const rawPage = Number(searchParams.get("page"));
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  const updateParams = useCallback(
    (patch: Record<string, string | null>) => {
      const base =
        typeof window !== "undefined" ? window.location.search : searchParams.toString();
      const next = new URLSearchParams(base);
      for (const [k, v] of Object.entries(patch)) {
        if (!v || (k === "page" && v === "1")) next.delete(k);
        else next.set(k, v);
      }
      const qs = next.toString();
      const nextUrl = qs ? `/publications?${qs}` : "/publications";
      router.replace(nextUrl, { scroll: false });
    },
    [router, searchParams],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmedInput = searchInput.trim();
      const trimmedUrl = urlQuery.trim();
      setDebouncedQuery(trimmedInput);
      if (trimmedInput !== trimmedUrl) {
        setLastPushedQuery(trimmedInput);
        updateParams({ q: trimmedInput || null, page: "1" });
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput, urlQuery, updateParams]);

  const filteredPubs = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return publications.filter((p) => {
      if (pubStatusFilter !== "ALL" && p.status !== pubStatusFilter) return false;
      if (q && !`${p.requestTitle} ${p.dept}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [publications, debouncedQuery, pubStatusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredPubs.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const pagePubs = filteredPubs.slice(start, start + pageSize);

  // 선택한 대상이 이미 배포되어 대기 목록에서 사라졌다면 첫 번째 대기 항목으로 자동 폴백
  const activeTargetId =
    selectedReqId && pendingList.some((r) => r.id === selectedReqId)
      ? selectedReqId
      : (pendingList[0]?.id ?? null);
  const activeTarget = pendingList.find((r) => r.id === activeTargetId) ?? null;
  const plannedExternalUrl = activeTargetId
    ? isMockMode
      ? buildPublicShareUrl(activeTargetId)
      : typeof window !== "undefined"
        ? `${window.location.origin}/shorts/${activeTargetId}`
        : `/shorts/${activeTargetId}`
    : "발행 시 자동 생성";

  // ==========================================================================
  // 4. 비권한 접근 가드 및 사용자 액션 핸들러(URL 복사 · MP4 · CSV · 배포 실행)
  // ==========================================================================

  if (!canViewPublications) {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-4 p-12 text-center">
        <h1 className="text-lg font-bold text-[#0F172A]">열람 권한이 없습니다</h1>
        <p className="text-sm text-[#475569]">
          홈페이지 배포 현황은 검수자 또는 입학홍보처 관리자 계정에서 확인할 수 있습니다.
        </p>
        <Link
          href="/"
          className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
        >
          홈으로 이동
        </Link>
      </div>
    );
  }

  /** 게시 완료된 홈페이지 공유 URL을 클립보드에 복사하고 1.5초간 '복사됨' 상태를 표시한다. */
  const copyUrl = async (id: number, url: string) => {
    const ok = await copyToClipboard(url);
    if (!ok) {
      showToast("자동 복사에 실패했습니다. URL을 직접 복사해 주세요.", { type: "warning" });
      return;
    }
    setCopiedId(id);
    showToast("게시용 URL을 복사했습니다.", { type: "success" });
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId((cur) => (cur === id ? null : cur));
      copyTimerRef.current = null;
    }, 1500);
  };

  /**
   * 요청 ID 기준 최신 버전 영상의 다운로드 URL(실서버에서는 서명/프록시 링크)을 조회해 MP4를 내려받는다.
   * 동일 요청에 대한 중복 다운로드를 `downloadingIdsRef`로 막는다.
   */
  const handleDownloadByRequestId = async (
    requestId: number,
    fallbackTitle: string,
    fallbackDept: string,
  ) => {
    if (downloadingIdsRef.current.has(requestId)) return;
    downloadingIdsRef.current.add(requestId);
    setDownloadingIds((prev) => {
      const next = new Set(prev);
      next.add(requestId);
      return next;
    });
    try {
      let req = requests.find((r) => r.id === requestId);
      if (!isMockMode && !req) {
        req = (await refreshRequest(requestId)) ?? undefined;
      }
      const latestVer = req?.versions?.[req.versions.length - 1];
      const version = req?.currentVersion ?? latestVer?.version ?? 1;
      let resolvedUrl = resolveMediaUrl(latestVer?.videoUrl);
      if (!isMockMode) {
        const linkRes = await resolveVideoDownloadUrl(requestId, version);
        if (!linkRes.ok) {
          showToast(linkRes.error, { type: "error" });
          return;
        }
        resolvedUrl = resolveMediaUrl(linkRes.downloadUrl) ?? resolvedUrl;
      }
      const res = await downloadVideoAsset({
        title: req?.title ?? fallbackTitle,
        dept: req?.dept ?? fallbackDept,
        durationSec: req?.durationSec ?? 20,
        version,
        videoUrl: resolvedUrl,
        thumbColor: req?.thumbColor,
        cues: latestVer?.cues,
        aspectRatio: req?.aspectRatio,
        allowClientFallback: isMockMode,
      });
      showToast(`‘${res.filename}’ (${res.format}) 다운로드를 시작했습니다.`, { type: "success" });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "영상 다운로드에 실패했습니다.", {
        type: "error",
      });
    } finally {
      downloadingIdsRef.current.delete(requestId);
      setDownloadingIds((prev) => {
        const next = new Set(prev);
        next.delete(requestId);
        return next;
      });
    }
  };

  /** 현재 검색·상태 필터가 적용된 배포 이력을 CSV 파일로 내보낸다. */
  const handleCsvExport = () => {
    if (filteredPubs.length === 0) return;
    downloadCsv(
      "cnsu_publications.csv",
      ["ID", "콘텐츠명", "학과/부서", "채널", "상태", "배포일시", "URL"],
      filteredPubs.map((p) => [
        p.id,
        p.requestTitle,
        p.dept,
        p.channel === "HOMEPAGE" ? "홈페이지" : p.channel,
        getPubStatusMeta(p.status).label,
        p.publishedAt ?? p.scheduledAt ?? "-",
        p.externalUrl ?? "-",
      ]),
    );
    showToast("배포 이력 CSV를 다운로드했습니다.", { type: "success" });
  };

  /** 확인 모달 승인 시 확정된 스냅샷으로 즉시 배포 또는 예약 배포 API를 실행한다. */
  const handlePublish = async (snapshot: {
    id: number;
    mode: "IMMEDIATE" | "SCHEDULED";
    scheduledAt: string;
  }) => {
    if (publishingRef.current) return;
    publishingRef.current = true;
    setPublishError(null);
    setPublishing(true);
    try {
      const res = await publishRequest(
        snapshot.id,
        snapshot.mode,
        snapshot.mode === "SCHEDULED" ? snapshot.scheduledAt.replace("T", " ") : null,
      );
      if (!res.ok) {
        setPublishError(res.error ?? "배포를 처리할 수 없습니다.");
      }
    } finally {
      publishingRef.current = false;
      setPublishing(false);
    }
  };

  /** 배포 이력 검색어를 지우고 URL `?q=` 파라미터를 제거한다. */
  const resetSearch = () => {
    setSearchInput("");
    setDebouncedQuery("");
    setLastPushedQuery(urlQuery !== "" ? "" : null);
    updateParams({ q: null, page: "1" });
  };

  /** WAI-ARIA radiogroup 규격에 맞춰 방향키로 즉시/예약 배포 옵션을 전환하고 포커스를 이동한다. */
  const handleModeKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = mode === "IMMEDIATE" ? "SCHEDULED" : "IMMEDIATE";
      setMode(next);
      setPublishError(null);
      (next === "IMMEDIATE" ? immediateRadioRef : scheduledRadioRef).current?.focus();
    }
  };

  // ==========================================================================
  // 5. 화면 렌더링 (관리자 배포 패널 vs 검수자 요약 · 배포 이력 · 확인 모달 3종)
  // ==========================================================================

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            {isAdmin ? "배포 관리" : "배포 현황 (열람 전용)"}
          </h1>
          <InfoTip
            label={isAdmin ? "배포 관리" : "배포 현황"}
            text={
              isAdmin
                ? "검수 승인된 영상을 홈페이지 게시용 URL로 발행하거나 영상 파일로 내려받습니다."
                : "승인된 영상의 홈페이지 공개 여부와 링크를 확인할 수 있습니다. 게시 실행 및 내리기는 관리자 권한으로 처리됩니다."
            }
          />
        </div>
        <button
          type="button"
          disabled={filteredPubs.length === 0}
          onClick={handleCsvExport}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#0F172A] hover:bg-[#EEF2F6] disabled:opacity-45 sm:h-10 sm:min-h-0 ${
            filteredPubs.length === 0 ? "cursor-not-allowed" : "cursor-pointer"
          }`}
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          엑셀(CSV) 내려받기
        </button>
      </div>

      {/* 실서버 초기 동기화 실패 시 재시도 안내 배너 */}
      {!isMockMode && (domainErrors.publications || domainErrors.requests) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-[#92400E]"
        >
          <span>배포 목록을 불러오지 못했습니다. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.</span>
          <button
            type="button"
            onClick={() => void refreshServerData(true)}
            className="inline-flex min-h-[44px] cursor-pointer items-center rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-[#92400E] hover:bg-amber-100/60 sm:h-9 sm:min-h-0"
          >
            다시 불러오기
          </button>
        </div>
      )}

      {/* 최초 하이드레이션 스켈레톤 (빈 상태 깜빡임 방지) */}
      {!isMockMode && domainHydrating && pendingList.length === 0 && publications.length === 0 ? (
        <div role="status" aria-busy="true" className="space-y-6">
          <span className="sr-only">배포 관리 데이터를 불러오는 중입니다.</span>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="h-64 animate-pulse rounded-2xl bg-white/80 lg:col-span-7" />
            <div className="h-64 animate-pulse rounded-2xl bg-white/80 lg:col-span-5" />
          </div>
          <div className="h-56 animate-pulse rounded-2xl bg-white/80" />
        </div>
      ) : (
        <>

      {/* 배포 대기 목록 + 배포 실행 패널 (관리자 전용; 검수자에게는 열람 전용 안내·대기 요약 노출) */}
      {isAdmin ? (
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        <section className="surface-panel flex flex-col p-6 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between text-base">
            <h2 className="font-bold text-[#111827]">{`배포 대기 (${pendingList.length})`}</h2>
          </div>
          {pendingList.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center text-sm text-[#475569]">
              <p>승인되어 배포 대기 중인 영상이 없습니다.</p>
              {reviewPendingCount > 0 ? (
                <Link
                  href="/requests?status=REVIEW_PENDING"
                  className="inline-flex min-h-11 items-center rounded-lg border border-[#0F3D75]/25 bg-[#0F3D75]/[0.05] px-4 py-1.5 text-xs font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/10 sm:min-h-9"
                >
                  {`검수 대기 ${reviewPendingCount}건 확인하기 →`}
                </Link>
              ) : (
                <Link
                  href="/requests"
                  className="text-xs font-semibold text-[#0F3D75] hover:underline"
                >
                  제작 현황 보기 →
                </Link>
              )}
            </div>
          ) : (
            <div className="divide-y divide-hairline text-sm">
              {pendingList.map((r) => {
                const selected = r.id === activeTargetId;
                const radioId = `pub-target-${r.id}`;
                return (
                  <div
                    key={r.id}
                    className={`flex flex-col gap-2.5 rounded-lg px-3.5 py-3.5 transition sm:flex-row sm:items-center sm:justify-between ${
                      selected ? "bg-[#0F3D75]/[0.06]" : "hover:bg-[#F8FAFC]"
                    }`}
                  >
                    <label
                      htmlFor={radioId}
                      className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 sm:items-center"
                    >
                      <input
                        id={radioId}
                        type="radio"
                        name="publish-target"
                        aria-label={`${r.title} 선택`}
                        checked={selected}
                        onChange={() => {
                          setSelectedReqId(r.id);
                          setPublishError(null);
                        }}
                        className="mt-1 h-4 w-4 shrink-0 accent-[#0F3D75] sm:mt-0"
                      />
                      <div className="min-w-0">
                        <div className="line-clamp-2 font-semibold text-[#111827] sm:truncate">
                          {r.title}
                        </div>
                        <div className="tnum mt-0.5 text-[0.8125rem] text-[#475569]">
                          {r.dept} · {formatDurationTimecode(r.durationSec)} · {r.currentVersion}차본
                        </div>
                      </div>
                    </label>
                    <div className="flex shrink-0 items-center justify-end gap-2.5 pl-7 sm:pl-0">
                      <Link
                        href={`/requests/${r.id}/review`}
                        aria-label={`${r.title} 검수 화면 보기`}
                        className="inline-flex min-h-11 min-w-11 items-center justify-center px-1.5 text-xs font-semibold text-[#475569] hover:text-[#0F3D75] hover:underline md:min-h-8 md:min-w-0"
                      >
                        보기
                      </Link>
                      <button
                        type="button"
                        aria-label={`${r.title} MP4 다운로드`}
                        disabled={downloadingIds.has(r.id)}
                        onClick={() => handleDownloadByRequestId(r.id, r.title, r.dept)}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-[0.8125rem] font-semibold hover:bg-[#EEF2F6] disabled:opacity-45 md:h-8 md:min-h-0"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        {downloadingIds.has(r.id) ? "준비 중" : "MP4"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 우측 배포 설정·실행 박스 (채널 안내, 즉시/예약 라디오, KST 예약 일시 검증) */}
        <section className="surface-panel space-y-5 p-6 text-sm lg:col-span-5">
          <h2 className="text-base font-bold text-[#0F172A]">배포 설정</h2>

          {activeTarget ? (
            <div className="space-y-2.5 rounded-xl border border-[#0F3D75]/20 bg-[#0F3D75]/[0.04] p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#0F3D75]">
                <span>선택된 배포 대상</span>
                <span className="tnum rounded bg-white px-1.5 py-0.5 text-[#0F3D75] ring-1 ring-[#0F3D75]/15">
                  {activeTarget.currentVersion}차본 · {(activeTarget.aspectRatio ?? "16:9") === "9:16" ? "세로형" : "가로형"}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-16 shrink-0 overflow-hidden rounded-md">
                  <VideoThumbnail
                    seed={activeTarget.id}
                    baseColor={activeTarget.thumbColor}
                    imageUrl={resolveRequestThumbnailUrl(activeTarget)}
                    durationSec={activeTarget.durationSec}
                    aspectRatio={activeTarget.aspectRatio}
                    compact
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="line-clamp-1 font-semibold text-[#0F172A]">
                    {activeTarget.title}
                  </div>
                  <div className="tnum mt-0.5 text-xs text-[#475569]">
                    {activeTarget.dept} · {formatDurationTimecode(activeTarget.durationSec)}
                  </div>
                </div>
              </div>
              <div className="truncate rounded-md bg-white/90 px-2.5 py-1.5 text-xs text-[#334155] ring-1 ring-slate-900/10">
                <span>예정 URL: </span>
                <span className={plannedExternalUrl.startsWith("http") ? "font-mono" : ""}>
                  {plannedExternalUrl}
                </span>
              </div>
            </div>
          ) : (
            <div className="surface-inset px-3.5 py-3 text-xs text-[#475569]">
              배포 대기 목록에서 배포할 영상을 선택해 주세요.
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-[#334155]">
              <span>배포 채널</span>
              <InfoTip
                label="외부 SNS 채널 안내"
                text="대학 홈페이지 URL이 기본 발행됩니다. YouTube·Instagram 등 외부 SNS 게시가 필요하면 MP4 파일을 내려받아 업로드해 주세요."
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border hairline-strong bg-[#F8FAFC] px-3.5 py-2.5">
              <span className="flex items-center gap-2 whitespace-nowrap font-semibold text-[#0F172A]">
                <Globe className="h-4 w-4 shrink-0 text-[#0F3D75]" aria-hidden="true" />
                <span>대학 홈페이지 (URL 발행)</span>
              </span>
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#E7F5EE] px-2.5 py-0.5 text-xs font-bold text-[#065F46]">
                기본 연동 · 활성
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-[0.8125rem] font-semibold text-[#334155]">배포 방식</div>
            <div
              role="radiogroup"
              aria-label="배포 방식 선택"
              className="grid grid-cols-2 rounded-lg bg-[#EEF2F6] p-1"
            >
              <button
                ref={immediateRadioRef}
                type="button"
                role="radio"
                aria-checked={mode === "IMMEDIATE"}
                tabIndex={mode === "IMMEDIATE" ? 0 : -1}
                onKeyDown={handleModeKeyDown}
                onClick={() => {
                  setMode("IMMEDIATE");
                  setPublishError(null);
                }}
                className={`min-h-11 cursor-pointer rounded-md text-sm font-semibold transition sm:h-9 sm:min-h-0 ${
                  mode === "IMMEDIATE"
                    ? "bg-white text-[#0F172A] shadow-xs"
                    : "text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                즉시 배포
              </button>
              <button
                ref={scheduledRadioRef}
                type="button"
                role="radio"
                aria-checked={mode === "SCHEDULED"}
                tabIndex={mode === "SCHEDULED" ? 0 : -1}
                onKeyDown={handleModeKeyDown}
                onClick={() => {
                  setMode("SCHEDULED");
                  setPublishError(null);
                }}
                className={`min-h-11 cursor-pointer rounded-md text-sm font-semibold transition sm:h-9 sm:min-h-0 ${
                  mode === "SCHEDULED"
                    ? "bg-white text-[#0F172A] shadow-xs"
                    : "text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                예약 배포
              </button>
            </div>
            {mode === "SCHEDULED" && (
              <div className="space-y-1.5">
                <label htmlFor="pub-scheduled-at" className="sr-only">
                  예약 배포 일시
                </label>
                <input
                  id="pub-scheduled-at"
                  type="datetime-local"
                  min={getNowKstDateTimeLocal()}
                  max={maxScheduleDateTime}
                  aria-invalid={Boolean(publishError || isScheduledInvalid)}
                  aria-describedby={
                    isScheduledInvalid
                      ? "publish-scheduled-past-error"
                      : publishError
                        ? "publish-error-alert"
                        : undefined
                  }
                  value={scheduledAt}
                  onChange={(e) => {
                    setScheduledAt(e.target.value);
                    setPublishError(null);
                  }}
                  className={`tnum h-10 w-full rounded-lg border px-3.5 focus:border-[#0F3D75] ${
                    isScheduledInvalid ? "border-[#C81E1E] bg-red-50/40" : "hairline-strong"
                  }`}
                />
                {scheduleValidationError && (
                  <p
                    id="publish-scheduled-past-error"
                    role="alert"
                    className="text-xs font-medium text-[#C81E1E]"
                  >
                    {scheduleValidationError}
                  </p>
                )}
              </div>
            )}
          </div>

          {publishError && (
            <div
              id="publish-error-alert"
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-[0.8125rem] font-medium text-[#991B1B]"
            >
              {publishError}
            </div>
          )}

          <button
            type="button"
            disabled={!activeTargetId || publishing || isScheduledInvalid}
            onClick={() => {
              if (mode === "SCHEDULED") {
                const nowStr = getNowKstDateTimeLocal();
                if (!scheduledAt || scheduledAt <= nowStr) {
                  setPublishError("예약 배포 일시는 현재 시각 이후로 선택해 주세요.");
                  return;
                }
                if (scheduledAt > maxScheduleDateTime) {
                  setPublishError("예약 배포는 현재로부터 최대 5년 이내로만 설정할 수 있습니다.");
                  return;
                }
              }
              if (!activeTarget) return;
              setPublishError(null);
              setPendingPublish({
                id: activeTarget.id,
                title: activeTarget.title,
                dept: activeTarget.dept,
                mode,
                scheduledAt,
              });
            }}
            className="h-11 w-full cursor-pointer rounded-lg bg-[#0F3D75] font-semibold text-white shadow-xs hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {publishing
              ? "처리 중…"
              : mode === "IMMEDIATE"
                ? "URL 발행 · 즉시 배포"
                : "예약 배포 등록"}
          </button>
        </section>
      </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs leading-relaxed text-[#0F3D75]">
            검수자 권한으로 <strong>배포 현황을 열람</strong> 중입니다. 승인 완료 후 배포 대기 중인 영상과 공개 완료된 영상의 링크 복사·공개 페이지 확인을 이용할 수 있으며, 최종 홈페이지 게시 및 내리기는 입학홍보처 관리자가 처리합니다.
          </div>
          {pendingList.length > 0 && (
            <section className="surface-panel p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="tnum text-base font-bold text-[#111827]">
                  승인 완료 · 관리자 배포 대기 ({pendingList.length})
                </h2>
                <span className="text-xs text-[#475569]">입학홍보처 게시 대기 중</span>
              </div>
              <div className="divide-y divide-hairline text-sm">
                {pendingList.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[#111827]">{r.title}</div>
                      <div className="tnum text-xs text-[#475569]">
                        {r.dept} · {formatDurationTimecode(r.durationSec)} · v{r.currentVersion}
                      </div>
                    </div>
                    <Link
                      href={`/requests/${r.id}/review`}
                      className="inline-flex min-h-11 items-center rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#0F3D75] hover:bg-[#EEF2F6] sm:h-8 sm:min-h-0"
                    >
                      영상 보기
                    </Link>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* 홈페이지 배포 이력 (URL 동기화 검색·상태 필터·페이지네이션) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
            <h2 className="tnum text-lg font-bold tracking-tight text-[#0F172A]">
              배포 이력 ({filteredPubs.length})
            </h2>
            <div className="relative w-full sm:w-56">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#475569]"
              />
              <label htmlFor="pub-search" className="sr-only">
                배포 이력 검색
              </label>
              <input
                id="pub-search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="콘텐츠 · 학과 검색"
                className="h-11 w-full rounded-lg border hairline-strong bg-white pr-11 pl-9 text-sm focus:border-[#0F3D75] sm:h-10 sm:pr-8"
              />
              {searchInput && (
                <button
                  type="button"
                  aria-label="검색어 지우기"
                  onClick={resetSearch}
                  className="absolute top-1/2 right-0 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[#475569] hover:bg-[#EEF2F6] hover:text-[#0F172A] sm:right-1.5 sm:h-7 sm:w-7"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <Select
              aria-label="배포 상태 필터"
              value={pubStatusFilter}
              onChange={(e) => {
                const next = e.target.value;
                updateParams({ status: next === "ALL" ? null : next, page: "1" });
              }}
              wrapperClassName="w-full sm:w-36"
            >
              <option value="ALL">전체 상태</option>
              <option value="PUBLISHED">배포 완료</option>
              <option value="SCHEDULED">예약됨</option>
              <option value="CANCELED">취소</option>
              <option value="FAILED">실패</option>
            </Select>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="tnum whitespace-nowrap text-[0.8125rem] text-[#475569]">
              전체 {filteredPubs.length}건 중 {filteredPubs.length ? start + 1 : 0}–
              {Math.min(start + pageSize, filteredPubs.length)}
            </span>
            <Select
              aria-label="배포 이력 보기 개수"
              value={pageSize}
              onChange={(e) => updateParams({ size: e.target.value, page: "1" })}
              wrapperClassName="w-36"
            >
              <option value={10}>10개씩 보기</option>
              <option value={20}>20개씩 보기</option>
              <option value={50}>50개씩 보기</option>
            </Select>
          </div>
        </div>

        {/* 모바일·태블릿 카드 뷰 (< lg: 터치 기기 44px 타깃 보호) */}
        <div className="space-y-3 lg:hidden">
          {pagePubs.length === 0 ? (
            <div className="surface-panel space-y-2 p-10 text-center text-sm text-[#475569]">
              <div>
                {debouncedQuery || pubStatusFilter !== "ALL"
                  ? "조건에 맞는 배포 이력이 없습니다."
                  : "등록된 배포 이력이 없습니다."}
              </div>
              {(debouncedQuery || pubStatusFilter !== "ALL") && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    setDebouncedQuery("");
                    setLastPushedQuery("");
                    updateParams({ q: null, status: null, page: "1" });
                  }}
                  className="inline-flex min-h-11 cursor-pointer items-center px-3 font-semibold text-[#0F3D75] hover:underline"
                >
                  필터 초기화
                </button>
              )}
            </div>
          ) : (
            pagePubs.map((p) => {
              const st = getPubStatusMeta(p.status);
              return (
                <div key={p.id} className="surface-panel space-y-2.5 p-4 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="break-words font-bold text-[#111827]">{p.requestTitle}</div>
                      <div className="truncate text-xs text-[#475569]">
                        {`${p.dept} · 홈페이지 · ${p.publishedAt ?? p.scheduledAt ?? "-"}`}
                      </div>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: st.dot }}
                      />
                      {st.label}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2 border-t hairline pt-2.5 text-xs">
                    <Link
                      href={`/requests/${p.requestId}/review`}
                      aria-label={`${p.requestTitle} 영상 보기`}
                      className="inline-flex min-h-11 items-center rounded-md border hairline-strong px-3 font-semibold text-[#334155]"
                    >
                      영상 보기
                    </Link>
                    {p.status === "PUBLISHED" && (
                      <Link
                        href={`/shorts/${p.requestId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${p.requestTitle} 공개 페이지 열기 (새 창)`}
                        className="inline-flex min-h-11 items-center gap-1 rounded-md border border-[#0F3D75]/25 bg-[#E8EFF8] px-3 font-semibold text-[#0F3D75]"
                      >
                        <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>공개 페이지</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        <span className="sr-only"> (새 창 열림)</span>
                      </Link>
                    )}
                    {canDownloadMp4 && (
                      <button
                        type="button"
                        disabled={downloadingIds.has(p.requestId)}
                        aria-label={`${p.requestTitle} MP4 다운로드`}
                        onClick={() => handleDownloadByRequestId(p.requestId, p.requestTitle, p.dept)}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md border hairline-strong px-3 font-semibold disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        MP4
                      </button>
                    )}
                    {p.status === "PUBLISHED" && p.externalUrl && (
                      <button
                        type="button"
                        aria-label={`${p.requestTitle} URL 복사`}
                        onClick={() => copyUrl(p.id, p.externalUrl!)}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md border hairline-strong px-3 font-semibold"
                      >
                        {copiedId === p.id ? "복사됨" : "URL 복사"}
                      </button>
                    )}
                    {isAdmin && p.status === "SCHEDULED" && (
                      <button
                        type="button"
                        aria-label={`${p.requestTitle} 예약 취소`}
                        onClick={() => setPendingCancelPub(p)}
                        className="inline-flex min-h-11 cursor-pointer items-center px-2.5 font-semibold text-[#C81E1E]"
                      >
                        예약 취소
                      </button>
                    )}
                    {isAdmin && p.status === "PUBLISHED" && (
                      <button
                        type="button"
                        aria-label={`${p.requestTitle} 게시 내리기`}
                        onClick={() => setPendingUnpublishPub(p)}
                        className="inline-flex min-h-11 cursor-pointer items-center px-2.5 font-semibold text-[#C81E1E]"
                      >
                        게시 내리기
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* 데스크톱 테이블 뷰 (>= lg, 우측 고정 액션 열 적용) */}
        <div className="surface-panel hidden overflow-x-auto lg:block">
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">홈페이지 배포 이력</caption>
            <thead>
              <tr className="border-b hairline bg-[#F8FAFC] text-[0.8125rem] text-[#475569]">
                <th scope="col" className="w-[38%] px-4 py-3.5 font-medium">
                  콘텐츠명
                </th>
                <th scope="col" className="w-[10%] whitespace-nowrap px-4 py-3.5 font-medium">
                  채널
                </th>
                <th scope="col" className="w-[15%] whitespace-nowrap px-3.5 py-3.5 font-medium">
                  일시
                </th>
                <th scope="col" className="w-[12%] whitespace-nowrap px-3.5 py-3.5 font-medium">
                  상태
                </th>
                <th scope="col" className="sticky-action-col min-w-[16rem] whitespace-nowrap bg-[#F8FAFC] px-4 py-3.5 text-right font-medium">
                  파일 · 링크 · 작업
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {pagePubs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-12 text-center text-sm text-[#475569]">
                    <div>
                      {debouncedQuery || pubStatusFilter !== "ALL"
                        ? "조건에 맞는 배포 이력이 없습니다."
                        : "등록된 배포 이력이 없습니다."}
                    </div>
                    {(debouncedQuery || pubStatusFilter !== "ALL") && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchInput("");
                          setDebouncedQuery("");
                          setLastPushedQuery("");
                          updateParams({ q: null, status: null, page: "1" });
                        }}
                        className="mt-2 cursor-pointer font-semibold text-[#0F3D75] hover:underline"
                      >
                        필터 초기화
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                pagePubs.map((p) => {
                  const st = getPubStatusMeta(p.status);
                  return (
                    <tr key={p.id} className="group hover:bg-[#F8FAFC]">
                      <td className="max-w-[26rem] px-4 py-3.5">
                        <Link
                          href={`/requests/${p.requestId}/review`}
                          className="line-clamp-2 break-words font-semibold text-[#0F172A] hover:text-[#0F3D75] hover:underline"
                        >
                          {p.requestTitle}
                        </Link>
                        <div className="truncate text-xs text-[#475569]">{p.dept}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-[0.8125rem] text-[#475569]">
                        홈페이지
                      </td>
                      <td className="tnum whitespace-nowrap px-3.5 py-3.5 text-[0.8125rem] text-[#475569]">
                        {p.publishedAt ?? p.scheduledAt ?? "-"}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3.5 text-[0.8125rem]">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: st.dot }}
                          />
                          {st.label}
                        </span>
                      </td>
                      <td className="sticky-action-col whitespace-nowrap bg-white px-4 py-3.5 text-right text-[0.8125rem] group-hover:bg-[#F8FAFC]">
                        <div className="inline-flex items-center gap-1.5">
                          {p.status === "PUBLISHED" && (
                            <Link
                              href={`/shorts/${p.requestId}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`${p.requestTitle} 공개 페이지 열기 (새 창)`}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#0F3D75]/25 bg-[#E8EFF8] px-2.5 font-semibold text-[#0F3D75] hover:bg-[#DCE7F5]"
                            >
                              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>공개 페이지</span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              <span className="sr-only"> (새 창 열림)</span>
                            </Link>
                          )}
                          {canDownloadMp4 && (
                            <button
                              type="button"
                              aria-label={`${p.requestTitle} MP4 다운로드`}
                              disabled={downloadingIds.has(p.requestId)}
                              onClick={() =>
                                handleDownloadByRequestId(p.requestId, p.requestTitle, p.dept)
                              }
                              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border hairline-strong bg-white px-2.5 font-medium text-[#0F172A] hover:bg-[#EEF2F6] disabled:opacity-45"
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>MP4</span>
                            </button>
                          )}
                          {p.status === "PUBLISHED" && p.externalUrl && (
                            <button
                              type="button"
                              aria-label={`${p.requestTitle} 게시 URL 복사`}
                              onClick={() => copyUrl(p.id, p.externalUrl!)}
                              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border hairline-strong bg-white px-2.5 font-medium text-[#0F172A] hover:bg-[#EEF2F6]"
                            >
                              {copiedId === p.id ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-[#157347]" aria-hidden="true" />
                                  <span className="text-[#157347]">복사됨</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>URL</span>
                                </>
                              )}
                            </button>
                          )}
                          {isAdmin && p.status === "SCHEDULED" && (
                            <button
                              type="button"
                              aria-label={`${p.requestTitle} 예약 배포 취소`}
                              onClick={() => setPendingCancelPub(p)}
                              className="ml-1 inline-flex h-8 cursor-pointer items-center rounded-lg border border-red-200 bg-red-50/60 px-2.5 font-medium text-[#C81E1E] hover:bg-red-100/70"
                            >
                              예약 취소
                            </button>
                          )}
                          {isAdmin && p.status === "PUBLISHED" && (
                            <button
                              type="button"
                              aria-label={`${p.requestTitle} 게시 내리기`}
                              onClick={() => setPendingUnpublishPub(p)}
                              className="ml-1 inline-flex h-8 cursor-pointer items-center rounded-lg border border-red-200 bg-red-50/60 px-2.5 font-medium text-[#C81E1E] hover:bg-red-100/70"
                            >
                              게시 내리기
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* 배포 이력 페이지네이션 */}
        {totalPages > 1 && (
          <nav
            aria-label="배포 이력 페이지 이동"
            className="tnum flex flex-wrap items-center justify-center gap-1.5 pt-1 text-[0.8125rem]"
          >
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => updateParams({ page: String(safePage - 1) })}
              className="min-h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-3.5 font-medium hover:bg-[#F8FAFC] disabled:opacity-45 sm:h-9 sm:min-h-0"
            >
              이전
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
              .reduce<(number | "ellipsis")[]>((acc, p, idx, arr) => {
                if (idx > 0 && p - arr[idx - 1] > 1) acc.push("ellipsis");
                acc.push(p);
                return acc;
              }, [])
              .map((item, idx) =>
                item === "ellipsis" ? (
                  <span key={`e-${idx}`} className="px-1.5 text-[#475569]" aria-hidden="true">
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    aria-label={`${item}페이지`}
                    aria-current={item === safePage ? "page" : undefined}
                    onClick={() => updateParams({ page: String(item) })}
                    className={`min-h-11 min-w-11 cursor-pointer rounded-lg border px-3 font-semibold sm:h-9 sm:min-h-0 sm:min-w-9 ${
                      item === safePage
                        ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                        : "hairline-strong bg-white hover:bg-[#F8FAFC]"
                    }`}
                  >
                    {item}
                  </button>
                ),
              )}
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => updateParams({ page: String(safePage + 1) })}
              className="min-h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-3.5 font-medium hover:bg-[#F8FAFC] disabled:opacity-45 sm:h-9 sm:min-h-0"
            >
              다음
            </button>
          </nav>
        )}
      </section>
      </>
      )}

      <ConfirmDialog
        open={Boolean(pendingPublish)}
        onClose={() => {
          if (!publishingRef.current) setPendingPublish(null);
        }}
        title={
          pendingPublish?.mode === "IMMEDIATE"
            ? "대학 홈페이지에 즉시 공개 게시할까요?"
            : "예약 배포 일정을 등록할까요?"
        }
        message={
          pendingPublish
            ? [
                `• 대상 영상: ${pendingPublish.title} (${pendingPublish.dept})`,
                pendingPublish.mode === "IMMEDIATE"
                  ? "• 공개 범위: 즉시 외부 공개 링크(/shorts/" + pendingPublish.id + ")가 활성화되어 수험생과 학부모가 열람할 수 있습니다."
                  : `• 예약 일시: ${pendingPublish.scheduledAt.replace("T", " ")} (KST)에 자동 공개됩니다.`,
                "• 안내: 게시 후에도 이 화면에서 언제든 '게시 내리기'로 비공개 전환할 수 있습니다.",
              ].join("\n")
            : ""
        }
        confirmLabel={pendingPublish?.mode === "IMMEDIATE" ? "즉시 공개 게시" : "예약 등록"}
        onConfirm={async () => {
          if (!pendingPublish) return;
          const snap = pendingPublish;
          try {
            await handlePublish(snap);
          } finally {
            setPendingPublish(null);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingCancelPub)}
        onClose={() => setPendingCancelPub(null)}
        returnFocusSelector="#pub-search"
        title="예약 배포를 취소하시겠습니까?"
        message={`‘${pendingCancelPub?.requestTitle ?? ""}’의 예약 배포(${pendingCancelPub?.scheduledAt ?? ""})를 취소하고 배포 대기 상태로 되돌립니다.`}
        confirmLabel="예약 취소"
        danger
        onConfirm={async () => {
          if (pendingCancelPub) await cancelPublication(pendingCancelPub.id);
          setPendingCancelPub(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingUnpublishPub)}
        onClose={() => setPendingUnpublishPub(null)}
        returnFocusSelector="#pub-search"
        title="홈페이지 공개 게시를 내리시겠습니까?"
        message={`‘${pendingUnpublishPub?.requestTitle ?? ""}’의 외부 공개 링크(/shorts/${pendingUnpublishPub?.requestId ?? ""}) 접근을 즉시 차단하고 배포 대기 상태로 되돌립니다.`}
        confirmLabel="게시 내리기"
        danger
        onConfirm={async () => {
          if (pendingUnpublishPub) await unpublishPublication(pendingUnpublishPub.id);
          setPendingUnpublishPub(null);
        }}
      />
    </div>
  );
}

// ==========================================================================
// 6. 페이지 엔트리(Suspense 래퍼)
// ==========================================================================

/**
 * `useSearchParams()` 사용을 위해 `Suspense` 경계로 감싼 S07 배포 관리 페이지 엔트리.
 */
export default function PublicationsPage() {
  return (
    <Suspense
      fallback={
        <div role="status" aria-busy="true" className="space-y-4">
          <span className="sr-only">배포 관리 화면을 불러오는 중입니다.</span>
          <div className="h-10 w-48 animate-pulse rounded-lg bg-white/80" />
          <div className="h-80 animate-pulse rounded-xl bg-white/80" />
        </div>
      }
    >
      <PublicationsPageInner />
    </Suspense>
  );
}
