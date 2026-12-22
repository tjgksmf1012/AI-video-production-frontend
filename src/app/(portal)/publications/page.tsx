"use client";

/**
 * S07 영상 보관 · 배포 화면(`/publications`).
 *
 * - 전체 시스템에서의 역할:
 *   1) [기본 · 주 업무] 유튜브 쇼츠 · 인스타그램 릴스 · 충남도립대학교 공식 홈페이지에
 *      직접 업로드할 완성 영상의 **MP4 원본 파일 · 자막(.srt) · 업로드 문구(AI 기본법 고지 + 해시태그)**를
 *      한곳에서 내려받고 복사하는 업로드용 보관함이다.
 *   2) [선택 · 부가 기능] 학교 홈페이지 게시판·배너에 무거운 MP4를 직접 올리지 않고
 *      공개 링크(`/shorts/[id]`) 또는 `<iframe>` 코드로 바로 삽입하고 싶을 때 사용하는
 *      즉시/예약 링크 발행 · 임베드 복사 · 게시 내리기 패널을 하단 접이식 영역으로 제공한다.
 * - URL 쿼리 파라미터 (북마크·새로고침·공유 동기화):
 *   - `asset`: 보관함 필터(`all` | `approved` | `review`, 기본 `all`)
 *   - `q`: 콘텐츠명·학과·요청번호 통합 검색어 (250ms 디바운스 + `lastPushedQuery` 에코 방어)
 *   - `apage`: 보관함 페이지 번호
 *   - `status`: 링크 발행 이력 상태 필터(`PUBLISHED` | `SCHEDULED` | `CANCELED` | `FAILED`, 기본 전체)
 *   - `page` / `size`: 링크 발행 이력 페이지 번호 및 보기 개수(10 | 20 | 50)
 * - 역할별 동작:
 *   - ADMIN(입학홍보처 관리자): 전체 완성 영상 MP4·SRT·업로드 문구 다운로드 + 선택적 홈페이지 삽입 링크 발행·예약·취소·내리기.
 *   - REVIEWER(검수자, `reviewVideo` 정책 활성 시): 완성 영상 보관함 열람 + 자막(.srt)·업로드 문구 복사 + 정책상 `downloadMp4` 허용 시 MP4 다운로드 + 링크 현황 열람 전용.
 *   - REQUESTER 등 비권한자: 즉시 접근 차단 안내 카드를 표시한다.
 */
import {
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Search,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { StatusBadge } from "@/components/requests/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Select } from "@/components/ui/select";
import { VideoThumbnail } from "@/components/ui/video-thumbnail";
import {
  buildPublicShareUrl,
  PORTAL_META,
  resolveMediaUrl,
  resolveRequestThumbnailUrl,
} from "@/lib/config";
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
import {
  buildIframeEmbedHtml,
  buildUploadCaptionText,
  downloadSubtitleSrt,
  downloadVideoAsset,
} from "@/lib/utils/download";
import { hasRolePermission } from "@/lib/utils/permissions";
import {
  REQUEST_STATUS_META,
  type ContentRequestItem,
  type PublicationRecord,
} from "@/types/domain";

// ==========================================================================
// 1. 배포 링크 상태 메타데이터 · 상수 · KST 예약 시각 헬퍼
// ==========================================================================

/** 홈페이지 직접 삽입 링크 상태 코드별 한글 표시 라벨 및 상태 점(dot) 색상 */
const PUB_STATUS_META = {
  SCHEDULED: { label: "예약됨", dot: "#0F3D75" },
  PUBLISHED: { label: "링크 공개", dot: "#157347" },
  FAILED: { label: "실패", dot: "#C81E1E" },
  CANCELED: { label: "취소", dot: "#64748B" },
} as const;

/** 보관함에서 다운로드 가능한 요청 상태 집합 (생성 완료 이후 단계) */
const DOWNLOADABLE_STATUSES = new Set([
  "REVIEW_PENDING",
  "PUBLISH_PENDING",
  "PUBLISH_SCHEDULED",
  "PUBLISHED",
]);

/** 최종 승인 완료 상태 집합 */
const APPROVED_STATUSES = new Set([
  "PUBLISH_PENDING",
  "PUBLISH_SCHEDULED",
  "PUBLISHED",
]);

/** 보관함 한 페이지 표시 건수 */
const ASSET_PAGE_SIZE = 10;

/** 알 수 없는 상태 코드가 들어와도 화면이 깨지지 않도록 기본 메타를 반환한다. */
function getPubStatusMeta(status: PublicationRecord["status"]) {
  return PUB_STATUS_META[status] ?? { label: String(status ?? "확인 중"), dot: "#64748B" };
}

/**
 * 예약 발행 입력창의 초기 기본값(내일 오전 09:00, Asia/Seoul 기준 `YYYY-MM-DDTHH:mm`)을 생성한다.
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

type AssetFilterTab = "all" | "approved" | "review";

// ==========================================================================
// 2. 권한 판별 · 보관함 필터링 · 링크 발행 설정 (PublicationsPageInner)
// ==========================================================================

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

  // 역할 기반 접근 권한 판별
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

  // 완성 영상 전체(검수 대기 + 승인 완료 + 링크 공개) 최신순 정렬
  const finishedAssets = useMemo(
    () =>
      requests
        .filter((r) => DOWNLOADABLE_STATUSES.has(r.status))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [requests],
  );
  const approvedAssetsCount = useMemo(
    () => finishedAssets.filter((r) => APPROVED_STATUSES.has(r.status)).length,
    [finishedAssets],
  );
  const reviewPendingCount = useMemo(
    () => finishedAssets.filter((r) => r.status === "REVIEW_PENDING").length,
    [finishedAssets],
  );
  // 승인 완료 후 아직 링크 발행 전인 요청 목록 (선택 기능: 홈페이지 직접 삽입 대상)
  const pendingList = useMemo(
    () => requests.filter((r) => r.status === "PUBLISH_PENDING"),
    [requests],
  );
  const activePublishedCount = useMemo(
    () => publications.filter((p) => p.status === "PUBLISHED" || p.status === "SCHEDULED").length,
    [publications],
  );

  // URL 쿼리 파라미터 파싱
  const rawAssetTab = searchParams.get("asset");
  const assetFilter: AssetFilterTab =
    rawAssetTab === "approved" || rawAssetTab === "review" ? rawAssetTab : "all";

  const rawAssetPage = Number(searchParams.get("apage"));
  const assetPage = Number.isFinite(rawAssetPage) && rawAssetPage >= 1 ? Math.floor(rawAssetPage) : 1;

  const rawPubStatus = searchParams.get("status");
  const pubStatusFilter: "ALL" | PublicationRecord["status"] =
    rawPubStatus === "PUBLISHED" ||
    rawPubStatus === "SCHEDULED" ||
    rawPubStatus === "CANCELED" ||
    rawPubStatus === "FAILED"
      ? rawPubStatus
      : "ALL";

  const pageSize = ([10, 20, 50].includes(Number(searchParams.get("size")))
    ? Number(searchParams.get("size"))
    : 10) as 10 | 20 | 50;
  const rawPage = Number(searchParams.get("page"));
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  // 선택 기능(홈페이지 직접 삽입 링크) 접기/펼치기 상태:
  // 기본은 승인 대기 링크 대상이나 발행 이력이 있을 때만 자동으로 열리고, 둘 다 0건이면 깔끔하게 접혀 있음
  const [embedPanelOverride, setEmbedPanelOverride] = useState<boolean | null>(null);
  const embedPanelOpen =
    embedPanelOverride ??
    (pendingList.length > 0 || publications.length > 0 || pubStatusFilter !== "ALL");

  const [selectedReqId, setSelectedReqId] = useState<number | null>(pendingList[0]?.id ?? null);
  const [mode, setMode] = useState<"IMMEDIATE" | "SCHEDULED">("IMMEDIATE");
  const [scheduledAt, setScheduledAt] = useState(defaultFutureDateTimeLocal);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const publishingRef = useRef(false);

  const copyTimerRef = useRef<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [downloadingIds, setDownloadingIds] = useState<Set<number>>(() => new Set());
  const downloadingIdsRef = useRef<Set<number>>(new Set());
  const [srtBusyIds, setSrtBusyIds] = useState<Set<number>>(() => new Set());
  const srtBusyIdsRef = useRef<Set<number>>(new Set());

  const [pendingPublish, setPendingPublish] = useState<{
    id: number;
    title: string;
    dept: string;
    mode: "IMMEDIATE" | "SCHEDULED";
    scheduledAt: string;
  } | null>(null);
  const [pendingCancelPub, setPendingCancelPub] = useState<PublicationRecord | null>(null);
  const [pendingUnpublishPub, setPendingUnpublishPub] = useState<PublicationRecord | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  /** 복사 성공 상태 배지를 1.8초간 표시한다. */
  const markCopied = (key: string) => {
    setCopiedKey(key);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey((cur) => (cur === key ? null : cur));
      copyTimerRef.current = null;
    }, 1800);
  };

  // 예약 발행 허용 상한: 현재 KST 시각으로부터 5년 뒤 (윤년 2/29 보정)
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

  const scheduleValidationError = useMemo(() => {
    if (mode !== "SCHEDULED") return null;
    if (!scheduledAt) return "예약 일시를 선택해 주세요.";
    if (scheduledAt <= getNowKstDateTimeLocal()) {
      return "예약 일시는 현재 시각 이후로 선택해 주세요.";
    }
    if (scheduledAt > maxScheduleDateTime) {
      return "예약 발행은 현재로부터 최대 5년 이내로만 설정할 수 있습니다.";
    }
    return null;
  }, [mode, scheduledAt, maxScheduleDateTime]);
  const isScheduledInvalid = Boolean(scheduleValidationError);

  const immediateRadioRef = useRef<HTMLButtonElement>(null);
  const scheduledRadioRef = useRef<HTMLButtonElement>(null);

  // ==========================================================================
  // 3. URL 동기화 검색(250ms 디바운스) · 보관함/링크 이력 필터링 및 페이지네이션
  // ==========================================================================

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

  const updateParams = useCallback(
    (patch: Record<string, string | null>) => {
      const base =
        typeof window !== "undefined" ? window.location.search : searchParams.toString();
      const next = new URLSearchParams(base);
      for (const [k, v] of Object.entries(patch)) {
        if (!v || ((k === "page" || k === "apage") && v === "1") || (k === "asset" && v === "all")) {
          next.delete(k);
        } else {
          next.set(k, v);
        }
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
        updateParams({ q: trimmedInput || null, apage: "1", page: "1" });
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput, urlQuery, updateParams]);

  // 보관함 필터링 및 페이지네이션
  const filteredAssets = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return finishedAssets.filter((r) => {
      if (assetFilter === "approved" && !APPROVED_STATUSES.has(r.status)) return false;
      if (assetFilter === "review" && r.status !== "REVIEW_PENDING") return false;
      if (q) {
        const hay = `#${r.id} ${r.id} ${r.title} ${r.dept} ${r.requesterName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [finishedAssets, assetFilter, debouncedQuery]);

  const assetTotalPages = Math.max(1, Math.ceil(filteredAssets.length / ASSET_PAGE_SIZE));
  const safeAssetPage = Math.min(assetPage, assetTotalPages);
  const assetStart = (safeAssetPage - 1) * ASSET_PAGE_SIZE;
  const pageAssets = filteredAssets.slice(assetStart, assetStart + ASSET_PAGE_SIZE);

  // 링크 발행 이력 필터링 및 페이지네이션
  const filteredPubs = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return publications.filter((p) => {
      if (pubStatusFilter !== "ALL" && p.status !== pubStatusFilter) return false;
      if (q && !`#${p.requestId} ${p.requestTitle} ${p.dept}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [publications, debouncedQuery, pubStatusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredPubs.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const pagePubs = filteredPubs.slice(start, start + pageSize);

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
  // 4. 비권한 접근 가드 및 사용자 액션 핸들러 (MP4 · SRT · 문구 복사 · CSV · 링크 발행)
  // ==========================================================================

  if (!canViewPublications) {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-4 p-12 text-center">
        <h1 className="text-lg font-bold text-[#0F172A]">열람 권한이 없습니다</h1>
        <p className="text-sm text-[#475569]">
          완성 영상 보관함 및 배포 관리는 검수자 또는 입학홍보처 관리자 계정에서 이용할 수 있습니다.
        </p>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C] sm:h-10 sm:min-h-0"
        >
          홈으로 이동
        </Link>
      </div>
    );
  }

  /** 요청 ID 기준 최신 버전 MP4 원본 파일을 내려받는다. */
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
        durationSec: req?.durationSec ?? 30,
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

  /** 유튜브 Studio · 홈페이지 업로드용 표준 `.srt` 자막 파일을 즉시 내려받는다. */
  const handleDownloadSrt = async (item: ContentRequestItem) => {
    if (srtBusyIdsRef.current.has(item.id)) return;
    srtBusyIdsRef.current.add(item.id);
    setSrtBusyIds((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });
    try {
      let target = item;
      let latestVer = target.versions?.[target.versions.length - 1];
      if (!isMockMode && (!latestVer || !latestVer.cues || latestVer.cues.length === 0)) {
        const refreshed = await refreshRequest(item.id);
        if (refreshed) {
          target = refreshed;
          latestVer = refreshed.versions?.[refreshed.versions.length - 1];
        }
      }
      const res = downloadSubtitleSrt({
        title: target.title,
        version: target.currentVersion ?? latestVer?.version ?? 1,
        cues: latestVer?.cues,
      });
      showToast(`자막 파일 ‘${res.filename}’ (${res.cueCount}개 구간)을 내려받았습니다.`, {
        type: "success",
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "내려받을 자막이 없습니다.", {
        type: "warning",
      });
    } finally {
      srtBusyIdsRef.current.delete(item.id);
      setSrtBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  };

  /** 유튜브·인스타그램·공식 홈페이지에 바로 붙여넣을 제목·요약·AI 고지·해시태그 문구를 복사한다. */
  const handleCopyUploadCaption = async (item: ContentRequestItem) => {
    const latestVer = item.versions?.[item.versions.length - 1];
    const caption = buildUploadCaptionText({
      title: item.title,
      dept: item.dept,
      durationSec: item.durationSec,
      aspectRatio: item.aspectRatio,
      summary: item.purpose,
      cues: latestVer?.cues,
      aiNoticeText: policy.aiWatermarkText,
      portalPhone: PORTAL_META.phone,
      admissionsUrl: PORTAL_META.admissionUrl,
    });
    const ok = await copyToClipboard(caption);
    if (!ok) {
      showToast("클립보드 자동 복사에 실패했습니다. 브라우저 권한을 확인해 주세요.", {
        type: "warning",
      });
      return;
    }
    markCopied(`caption-${item.id}`);
    showToast("유튜브·SNS·홈페이지 업로드용 설명·AI 고지·해시태그를 복사했습니다.", {
      type: "success",
    });
  };

  /** 게시 완료된 삽입 링크 URL 복사 */
  const copyUrl = async (id: number, url: string) => {
    const ok = await copyToClipboard(url);
    if (!ok) {
      showToast("자동 복사에 실패했습니다. URL을 직접 복사해 주세요.", { type: "warning" });
      return;
    }
    markCopied(`url-${id}`);
    showToast("홈페이지 삽입용 URL을 복사했습니다.", { type: "success" });
  };

  /** 학교 홈페이지 게시판·배너용 `<iframe>` 임베드 코드 복사 */
  const copyEmbedCode = async (pub: PublicationRecord) => {
    const baseUrl =
      pub.externalUrl ||
      (typeof window !== "undefined"
        ? `${window.location.origin}/shorts/${pub.requestId}`
        : buildPublicShareUrl(pub.requestId));
    const req = requests.find((r) => r.id === pub.requestId);
    const html = buildIframeEmbedHtml(baseUrl, pub.requestTitle, req?.aspectRatio);
    const ok = await copyToClipboard(html);
    if (!ok) {
      showToast("임베드 코드 자동 복사에 실패했습니다.", { type: "warning" });
      return;
    }
    markCopied(`embed-${pub.id}`);
    showToast("홈페이지 삽입용 <iframe> 코드를 복사했습니다.", { type: "success" });
  };

  /** 보관함 목록 CSV 내보내기 */
  const handleAssetCsvExport = () => {
    if (filteredAssets.length === 0) return;
    downloadCsv(
      "cnsu_completed_videos.csv",
      ["요청ID", "콘텐츠명", "학과/부서", "상태", "길이(초)", "화질", "화면비율", "버전", "최종수정일"],
      filteredAssets.map((r) => [
        r.id,
        r.title,
        r.dept,
        REQUEST_STATUS_META[r.status]?.label ?? r.status,
        r.durationSec,
        r.resolution ?? "720p",
        r.aspectRatio ?? "16:9",
        `v${r.currentVersion}`,
        r.updatedAt,
      ]),
    );
    showToast("완성 영상 보관함 CSV를 내려받았습니다.", { type: "success" });
  };

  /** 링크 발행 이력 CSV 내보내기 */
  const handlePubCsvExport = () => {
    if (filteredPubs.length === 0) return;
    downloadCsv(
      "cnsu_embed_publications.csv",
      ["ID", "콘텐츠명", "학과/부서", "채널", "상태", "발행일시", "삽입 URL"],
      filteredPubs.map((p) => [
        p.id,
        p.requestTitle,
        p.dept,
        p.channel === "HOMEPAGE" ? "홈페이지 삽입 링크" : p.channel,
        getPubStatusMeta(p.status).label,
        p.publishedAt ?? p.scheduledAt ?? "-",
        p.externalUrl ?? "-",
      ]),
    );
    showToast("링크 발행 이력 CSV를 내려받았습니다.", { type: "success" });
  };

  /** 확인 모달 승인 시 확정된 스냅샷으로 즉시/예약 링크 발행 API 실행 */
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
        setPublishError(res.error ?? "링크 발행을 처리할 수 없습니다.");
      }
    } finally {
      publishingRef.current = false;
      setPublishing(false);
    }
  };

  const resetSearch = () => {
    setSearchInput("");
    setDebouncedQuery("");
    setLastPushedQuery(urlQuery !== "" ? "" : null);
    updateParams({ q: null, apage: "1", page: "1" });
  };

  const handleModeKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (
      e.key === "ArrowRight" ||
      e.key === "ArrowDown" ||
      e.key === "ArrowLeft" ||
      e.key === "ArrowUp"
    ) {
      e.preventDefault();
      const next = mode === "IMMEDIATE" ? "SCHEDULED" : "IMMEDIATE";
      setMode(next);
      setPublishError(null);
      (next === "IMMEDIATE" ? immediateRadioRef : scheduledRadioRef).current?.focus();
    }
  };

  // ==========================================================================
  // 5. 화면 렌더링 (주 영역: 업로드용 완성 영상 보관함 / 보조 영역: 홈페이지 직접 삽입 링크)
  // ==========================================================================

  return (
    <div className="space-y-7">
      {/* 상단 페이지 타이틀 및 실무 중심 안내 */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
              {isAdmin ? "영상 보관 · 배포" : "완성 영상 보관함"}
            </h1>
            <InfoTip
              label={isAdmin ? "영상 보관 · 배포 안내" : "완성 영상 보관함 안내"}
              text={
                isAdmin
                  ? "유튜브·인스타그램·대학 공식 홈페이지에 바로 올릴 MP4 영상, 자막(.srt), 업로드 설명 문구를 내려받을 수 있습니다. 필요하면 하단에서 홈페이지 직접 삽입 링크(iframe)도 발행할 수 있습니다."
                  : "완성된 영상의 자막(.srt)과 업로드 문구를 복사하거나, 관리자 설정에서 허용된 경우 MP4 파일을 내려받을 수 있습니다."
              }
            />
          </div>
          <p className="text-sm text-[#475569]">
            유튜브·SNS·충남도립대 공식 홈페이지에 올릴 완성 MP4·자막(.srt)·업로드 문구를 내려받는 곳입니다.
          </p>
        </div>
        <button
          type="button"
          disabled={filteredAssets.length === 0}
          onClick={handleAssetCsvExport}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#0F172A] hover:bg-[#EEF2F6] disabled:opacity-45 sm:h-10 sm:min-h-0 ${
            filteredAssets.length === 0 ? "cursor-not-allowed" : "cursor-pointer"
          }`}
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          목록 CSV 저장
        </button>
      </div>

      {/* 실서버 초기 동기화 실패 시 재시도 안내 배너 */}
      {!isMockMode && (domainErrors.publications || domainErrors.requests) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-[#92400E]"
        >
          <span>영상 보관함 데이터를 불러오지 못했습니다. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.</span>
          <button
            type="button"
            onClick={() => void refreshServerData(true)}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-[#92400E] hover:bg-amber-100/60 sm:h-9 sm:min-h-0"
          >
            다시 불러오기
          </button>
        </div>
      )}

      {/* 최초 하이드레이션 스켈레톤 */}
      {!isMockMode && domainHydrating && finishedAssets.length === 0 && publications.length === 0 ? (
        <div role="status" aria-busy="true" className="space-y-6">
          <span className="sr-only">완성 영상 보관함을 불러오는 중입니다.</span>
          <div className="h-72 animate-pulse rounded-2xl bg-white/80" />
          <div className="h-24 animate-pulse rounded-2xl bg-white/80" />
        </div>
      ) : (
        <>
          {/* ================================================================
              SECTION 1 (주 업무): 유튜브 · SNS · 공식 홈페이지 업로드용 완성 영상 보관함
             ================================================================ */}
          <section className="surface-panel p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b hairline pb-4">
              <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="완성 영상 상태 필터">
                {(
                  [
                    { key: "all" as const, label: "전체 완성", count: finishedAssets.length },
                    { key: "approved" as const, label: "승인 완료", count: approvedAssetsCount },
                    { key: "review" as const, label: "검수 대기", count: reviewPendingCount },
                  ] as const
                ).map((tab) => {
                  const active = assetFilter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => updateParams({ asset: tab.key, apage: "1" })}
                      className={`tnum inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition sm:h-9 sm:min-h-0 ${
                        active
                          ? "bg-[#0F3D75] text-white shadow-xs"
                          : "border hairline-strong bg-white text-[#334155] hover:bg-[#F8FAFC]"
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[0.6875rem] ${
                          active ? "bg-white/20 text-white" : "bg-[#EEF2F6] text-[#475569]"
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-64">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#475569]"
                />
                <label htmlFor="asset-search" className="sr-only">
                  완성 영상 검색
                </label>
                <input
                  id="asset-search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="제목 · 학과 · #번호 검색"
                  className="h-11 w-full rounded-lg border hairline-strong bg-white pr-11 pl-9 text-sm focus:border-[#0F3D75] sm:h-9 sm:pr-8"
                />
                {searchInput && (
                  <button
                    type="button"
                    aria-label="검색어 지우기"
                    onClick={resetSearch}
                    className="absolute top-1/2 right-0 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[#475569] hover:bg-[#EEF2F6] hover:text-[#0F172A] sm:right-1 sm:h-7 sm:w-7"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {!canDownloadMp4 && (
              <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50/75 px-4 py-3 text-xs leading-relaxed text-[#0F3D75]">
                현재 계정에는 <strong>MP4 원본 다운로드</strong> 권한이 꺼져 있습니다. 자막(.srt) 내려받기와 업로드 문구 복사는 바로 이용할 수 있으며, MP4 파일이 필요하면 입학홍보처 관리자에게 권한 허용을 요청해 주세요.
              </div>
            )}

            {pageAssets.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 py-12 text-center text-sm text-[#475569]">
                {debouncedQuery ? (
                  <>
                    <p>검색어 ‘{debouncedQuery}’에 맞는 완성 영상이 없습니다.</p>
                    <button
                      type="button"
                      onClick={resetSearch}
                      className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border hairline-strong bg-white px-4 text-xs font-semibold text-[#0F3D75] hover:bg-[#F8FAFC] sm:h-9 sm:min-h-0"
                    >
                      검색어 지우기
                    </button>
                  </>
                ) : assetFilter === "approved" && reviewPendingCount > 0 ? (
                  <>
                    <p>아직 최종 승인된 영상이 없습니다.</p>
                    <p className="text-xs text-[#64748B]">
                      검수 대기 중인 영상 {reviewPendingCount}편은 검수실에서 확인 후 승인하거나, 지금 바로 미리 내려받을 수 있습니다.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateParams({ asset: "review", apage: "1" })}
                        className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-[#0F3D75]/25 bg-[#0F3D75]/[0.05] px-4 text-xs font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/10 sm:h-9 sm:min-h-0"
                      >
                        {`검수 대기 ${reviewPendingCount}편 보기`}
                      </button>
                      <Link
                        href="/requests?status=REVIEW_PENDING"
                        className="inline-flex min-h-11 items-center rounded-lg bg-[#0F3D75] px-4 text-xs font-semibold text-white hover:bg-[#0A2E5C] sm:h-9 sm:min-h-0"
                      >
                        검수하러 가기 →
                      </Link>
                    </div>
                  </>
                ) : (
                  <>
                    <p>아직 다운로드할 수 있는 완성 영상이 없습니다.</p>
                    <Link
                      href="/requests"
                      className="inline-flex min-h-11 items-center rounded-lg border hairline-strong bg-white px-4 text-xs font-semibold text-[#0F3D75] hover:bg-[#F8FAFC] sm:h-9 sm:min-h-0"
                    >
                      제작 현황 보기 →
                    </Link>
                  </>
                )}
              </div>
            ) : (
              <div className="divide-y divide-hairline">
                {pageAssets.map((r, idx) => {
                  const latestVer = r.versions?.[r.versions.length - 1];
                  const isVertical = (r.aspectRatio ?? "16:9") === "9:16";
                  const isReviewPending = r.status === "REVIEW_PENDING";
                  const captionCopied = copiedKey === `caption-${r.id}`;
                  const isDownloading = downloadingIds.has(r.id);
                  const isSrtBusy = srtBusyIds.has(r.id);
                  const cueCount = latestVer?.cues?.length ?? 0;

                  return (
                    <article
                      key={r.id}
                      className="flex flex-col gap-4 py-4 first:pt-4 last:pb-1 md:flex-row md:items-center md:justify-between"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center">
                        <Link
                          href={`/requests/${r.id}/review`}
                          className="w-full shrink-0 overflow-hidden rounded-xl sm:w-44"
                          aria-label={`${r.title} 검수실에서 재생`}
                        >
                          <VideoThumbnail
                            seed={r.id}
                            baseColor={r.thumbColor}
                            imageUrl={resolveRequestThumbnailUrl(r)}
                            durationSec={r.durationSec}
                            aspectRatio={r.aspectRatio}
                            priority={idx < 4}
                            compact
                          />
                        </Link>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge status={r.status} />
                            {isReviewPending && (
                              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-[#92400E] ring-1 ring-amber-200">
                                검수 전 · 미리 받기
                              </span>
                            )}
                            {r.currentVersion > 1 && (
                              <span className="tnum rounded-full bg-[#EEF2F6] px-2 py-0.5 text-[0.6875rem] font-semibold text-[#334155]">
                                {r.currentVersion}차본
                              </span>
                            )}
                          </div>
                          <Link
                            href={`/requests/${r.id}/review`}
                            className="line-clamp-2 block break-words text-[0.9375rem] font-bold text-[#0F172A] hover:text-[#0F3D75] hover:underline"
                          >
                            #{r.id} {r.title}
                          </Link>
                          <div className="tnum flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#475569]">
                            <span>{r.dept}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatDurationTimecode(r.durationSec)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{r.resolution}</span>
                            <span aria-hidden="true">·</span>
                            <span>{isVertical ? "세로 9:16 (쇼츠·릴스)" : "가로 16:9 (유튜브·홈페이지)"}</span>
                          </div>
                        </div>
                      </div>

                      {/* 업로드용 핵심 액션 3종 + 검수실 이동 (모바일 360px 2열 정돈 그리드 / 데스크톱 1행) */}
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center md:shrink-0 md:justify-end">
                        {canDownloadMp4 && (
                          <button
                            type="button"
                            disabled={isDownloading}
                            aria-label={`${r.title} MP4 다운로드`}
                            onClick={() => void handleDownloadByRequestId(r.id, r.title, r.dept)}
                            className="col-span-2 inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F3D75] px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-1 sm:h-9 sm:min-h-0"
                          >
                            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{isDownloading ? "준비 중…" : "MP4 다운로드"}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isSrtBusy || (isMockMode && cueCount === 0)}
                          aria-label={`${r.title} 자막 (.srt) 다운로드`}
                          onClick={() => void handleDownloadSrt(r)}
                          className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-45 sm:h-9 sm:min-h-0"
                        >
                          <FileText className="h-3.5 w-3.5 shrink-0 text-[#475569]" aria-hidden="true" />
                          <span>{isSrtBusy ? "생성 중…" : "자막 (.srt)"}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`${r.title} 업로드 문구 복사`}
                          onClick={() => void handleCopyUploadCaption(r)}
                          className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#EEF2F6] sm:h-9 sm:min-h-0"
                        >
                          {captionCopied ? (
                            <>
                              <Check className="h-3.5 w-3.5 shrink-0 text-[#157347]" aria-hidden="true" />
                              <span className="text-[#157347]">문구 복사됨</span>
                            </>
                          ) : (
                            <>
                              <ClipboardCopy className="h-3.5 w-3.5 shrink-0 text-[#475569]" aria-hidden="true" />
                              <span>업로드 문구 복사</span>
                            </>
                          )}
                        </button>
                        <Link
                          href={`/requests/${r.id}/review`}
                          aria-label={`${r.title} ${isReviewPending ? "검수하기" : "상세 보기"}`}
                          className="col-span-2 inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg border border-hairline bg-[#F8FAFC] px-3 text-xs font-semibold text-[#334155] hover:bg-[#EEF2F6] hover:text-[#0F3D75] sm:col-span-1 sm:h-9 sm:min-h-0 sm:border-transparent sm:bg-transparent sm:px-2.5 sm:text-[#475569]"
                        >
                          {isReviewPending ? "검수하기 →" : "상세 보기"}
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* 보관함 페이지네이션 */}
            {assetTotalPages > 1 && (
              <nav
                aria-label="완성 영상 보관함 페이지 이동"
                className="tnum mt-4 flex flex-wrap items-center justify-center gap-1.5 border-t hairline pt-4 text-[0.8125rem]"
              >
                <button
                  type="button"
                  disabled={safeAssetPage <= 1}
                  onClick={() => updateParams({ apage: String(safeAssetPage - 1) })}
                  className="min-h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-3.5 font-medium hover:bg-[#F8FAFC] disabled:opacity-45 sm:h-9 sm:min-h-0"
                >
                  이전
                </button>
                {Array.from({ length: assetTotalPages }, (_, i) => i + 1).map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-label={`${p}페이지`}
                    aria-current={p === safeAssetPage ? "page" : undefined}
                    onClick={() => updateParams({ apage: String(p) })}
                    className={`min-h-11 min-w-11 cursor-pointer rounded-lg border px-3 font-semibold sm:h-9 sm:min-h-0 sm:min-w-9 ${
                      p === safeAssetPage
                        ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                        : "hairline-strong bg-white hover:bg-[#F8FAFC]"
                    }`}
                  >
                    {p}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={safeAssetPage >= assetTotalPages}
                  onClick={() => updateParams({ apage: String(safeAssetPage + 1) })}
                  className="min-h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-3.5 font-medium hover:bg-[#F8FAFC] disabled:opacity-45 sm:h-9 sm:min-h-0"
                >
                  다음
                </button>
              </nav>
            )}
          </section>

          {/* ================================================================
              SECTION 2 (선택 · 부가 기능): 학교 홈페이지 직접 삽입 (링크 / iframe)
             ================================================================ */}
          <section className="surface-panel overflow-hidden">
            <button
              type="button"
              aria-expanded={embedPanelOpen}
              aria-controls="homepage-embed-panel"
              onClick={() => setEmbedPanelOverride(!embedPanelOpen)}
              className="flex w-full cursor-pointer flex-col items-stretch gap-3 px-5 py-4 text-left transition hover:bg-[#F8FAFC] sm:flex-row sm:items-center sm:justify-between sm:px-6"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Globe className="h-4 w-4 shrink-0 text-[#0F3D75]" aria-hidden="true" />
                  <h2 className="text-base font-bold text-[#0F172A]">
                    학교 홈페이지 직접 삽입 (선택 · 링크 / iframe)
                  </h2>
                  <span className="shrink-0 rounded-full bg-[#EEF2F6] px-2 py-0.5 text-[0.6875rem] font-semibold text-[#475569]">
                    선택 기능
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[#475569]">
                  MP4를 직접 올리는 대신 충남도립대 홈페이지 게시판·배너에 링크나 iframe 코드로 바로 꽂고 싶을 때만 사용하세요.
                </p>
              </div>
              <div className="flex shrink-0 items-center justify-between gap-2 text-xs sm:justify-end">
                <span className="tnum whitespace-nowrap rounded-full bg-[#F1F5F9] px-2.5 py-1 font-semibold text-[#334155]">
                  발행 대기 {pendingList.length} · 활성 {activePublishedCount}
                </span>
                <span className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-lg border hairline-strong bg-white px-3 font-semibold text-[#0F3D75] sm:h-8 sm:min-h-0">
                  <span>{embedPanelOpen ? "접기" : "열기"}</span>
                  {embedPanelOpen ? (
                    <ChevronUp className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  )}
                </span>
              </div>
            </button>

            {embedPanelOpen && (
              <div id="homepage-embed-panel" className="space-y-6 border-t hairline p-5 sm:p-6">
                {/* 관리자: 링크 발행 패널 / 검수자: 열람 전용 안내 */}
                {isAdmin ? (
                  <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
                    <div className="flex flex-col rounded-xl border hairline bg-[#F8FAFC]/70 p-4 lg:col-span-7">
                      <h3 className="mb-3 text-sm font-bold text-[#0F172A]">
                        링크 발행 대기 (승인 완료 {pendingList.length}건)
                      </h3>
                      {pendingList.length === 0 ? (
                        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center text-xs text-[#475569]">
                          <p>승인 완료된 영상 중 새로 링크를 발행할 항목이 없습니다.</p>
                          <p className="text-[#64748B]">
                            유튜브·홈페이지에 MP4를 직접 올리실 경우 별도 링크 발행 없이 위 보관함에서 바로 내려받으시면 됩니다.
                          </p>
                        </div>
                      ) : (
                        <div className="divide-y divide-hairline text-sm">
                          {pendingList.map((r) => {
                            const selected = r.id === activeTargetId;
                            const radioId = `pub-target-${r.id}`;
                            return (
                              <div
                                key={r.id}
                                className={`flex flex-col gap-2 rounded-lg px-3 py-2.5 transition sm:flex-row sm:items-center sm:justify-between ${
                                  selected ? "bg-[#0F3D75]/[0.07]" : "hover:bg-white"
                                }`}
                              >
                                <label
                                  htmlFor={radioId}
                                  className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 sm:items-center"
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
                                    <div className="line-clamp-1 font-semibold text-[#0F172A]">
                                      {r.title}
                                    </div>
                                    <div className="tnum text-xs text-[#475569]">
                                      {r.dept} · {formatDurationTimecode(r.durationSec)} · {r.currentVersion}차본
                                    </div>
                                  </div>
                                </label>
                                <Link
                                  href={`/requests/${r.id}/review`}
                                  className="inline-flex min-h-11 shrink-0 items-center justify-end px-2 text-xs font-semibold text-[#0F3D75] hover:underline sm:min-h-8"
                                >
                                  검수실 보기
                                </Link>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="space-y-4 rounded-xl border hairline bg-white p-4 text-sm lg:col-span-5">
                      <h3 className="text-sm font-bold text-[#0F172A]">삽입 링크 발행 설정</h3>

                      {activeTarget ? (
                        <div className="space-y-2 rounded-lg border border-[#0F3D75]/20 bg-[#0F3D75]/[0.04] p-3 text-xs">
                          <div className="flex items-center justify-between gap-2 font-semibold text-[#0F3D75]">
                            <span>선택된 영상</span>
                            <span className="tnum rounded bg-white px-1.5 py-0.5 ring-1 ring-[#0F3D75]/15">
                              {activeTarget.currentVersion}차본 · {(activeTarget.aspectRatio ?? "16:9") === "9:16" ? "세로형" : "가로형"}
                            </span>
                          </div>
                          <div className="line-clamp-1 font-semibold text-[#0F172A]">
                            {activeTarget.title}
                          </div>
                          <div className="truncate rounded-md bg-white/90 px-2.5 py-1.5 text-[#334155] ring-1 ring-slate-900/10">
                            <span>발행 예정 URL: </span>
                            <span className={plannedExternalUrl.startsWith("http") ? "font-mono" : ""}>
                              {plannedExternalUrl}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-lg bg-[#F8FAFC] px-3 py-2.5 text-xs text-[#475569]">
                          승인 완료된 영상이 생기면 이곳에서 홈페이지 삽입용 링크나 예약 발행을 등록할 수 있습니다.
                        </div>
                      )}

                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-[#334155]">발행 시점</div>
                        <div
                          role="radiogroup"
                          aria-label="링크 발행 방식 선택"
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
                            className={`min-h-11 cursor-pointer rounded-md text-xs font-semibold transition sm:h-9 sm:min-h-0 ${
                              mode === "IMMEDIATE"
                                ? "bg-white text-[#0F172A] shadow-xs"
                                : "text-[#475569] hover:text-[#0F172A]"
                            }`}
                          >
                            즉시 링크 발행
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
                            className={`min-h-11 cursor-pointer rounded-md text-xs font-semibold transition sm:h-9 sm:min-h-0 ${
                              mode === "SCHEDULED"
                                ? "bg-white text-[#0F172A] shadow-xs"
                                : "text-[#475569] hover:text-[#0F172A]"
                            }`}
                          >
                            예약 발행
                          </button>
                        </div>
                        {mode === "SCHEDULED" && (
                          <div className="space-y-1.5">
                            <label htmlFor="pub-scheduled-at" className="sr-only">
                              예약 발행 일시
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
                              className={`tnum h-10 w-full rounded-lg border px-3 text-xs focus:border-[#0F3D75] ${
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
                          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#991B1B]"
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
                              setPublishError("예약 일시는 현재 시각 이후로 선택해 주세요.");
                              return;
                            }
                            if (scheduledAt > maxScheduleDateTime) {
                              setPublishError("예약 발행은 현재로부터 최대 5년 이내로만 설정할 수 있습니다.");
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
                        className="min-h-11 w-full cursor-pointer rounded-lg border border-[#0F3D75] bg-white text-xs font-semibold text-[#0F3D75] hover:bg-[#0F3D75] hover:text-white disabled:cursor-not-allowed disabled:opacity-45 sm:h-10 sm:min-h-0"
                      >
                        {publishing
                          ? "처리 중…"
                          : mode === "IMMEDIATE"
                            ? "홈페이지 삽입 링크 발행"
                            : "링크 예약 발행 등록"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs leading-relaxed text-[#0F3D75]">
                    검수자 권한으로 <strong>홈페이지 삽입 링크 현황을 열람</strong> 중입니다. 발행된 링크·임베드 코드 복사가 가능하며, 신규 링크 발행과 비활성화는 입학홍보처 관리자가 처리합니다.
                  </div>
                )}

                {/* 링크 · 임베드 발행 이력 */}
                <div className="space-y-3 border-t hairline pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="tnum text-sm font-bold text-[#0F172A]">
                        삽입 링크 발행 이력 ({filteredPubs.length})
                      </h3>
                      <Select
                        aria-label="링크 발행 상태 필터"
                        value={pubStatusFilter}
                        onChange={(e) => {
                          const next = e.target.value;
                          updateParams({ status: next === "ALL" ? null : next, page: "1" });
                        }}
                        wrapperClassName="w-36"
                      >
                        <option value="ALL">전체 상태</option>
                        <option value="PUBLISHED">링크 공개</option>
                        <option value="SCHEDULED">예약됨</option>
                        <option value="CANCELED">취소</option>
                        <option value="FAILED">실패</option>
                      </Select>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Select
                        aria-label="발행 이력 보기 개수"
                        value={pageSize}
                        onChange={(e) => updateParams({ size: e.target.value, page: "1" })}
                        wrapperClassName="w-32"
                      >
                        <option value={10}>10개씩 보기</option>
                        <option value={20}>20개씩 보기</option>
                        <option value={50}>50개씩 보기</option>
                      </Select>
                      <button
                        type="button"
                        disabled={filteredPubs.length === 0}
                        onClick={handlePubCsvExport}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-45 sm:h-9 sm:min-h-0"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        이력 CSV
                      </button>
                    </div>
                  </div>

                  {/* 모바일·태블릿 카드 뷰 */}
                  <div className="space-y-2.5 lg:hidden">
                    {pagePubs.length === 0 ? (
                      <div className="rounded-xl border hairline bg-[#F8FAFC] p-6 text-center text-xs text-[#475569]">
                        {debouncedQuery || pubStatusFilter !== "ALL"
                          ? "조건에 맞는 링크 발행 이력이 없습니다."
                          : "발행된 홈페이지 삽입 링크가 없습니다."}
                      </div>
                    ) : (
                      pagePubs.map((p) => {
                        const st = getPubStatusMeta(p.status);
                        return (
                          <div key={p.id} className="space-y-2.5 rounded-xl border hairline bg-[#F8FAFC]/60 p-3.5 text-sm">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="break-words font-bold text-[#111827]">{p.requestTitle}</div>
                                <div className="truncate text-xs text-[#475569]">
                                  {`${p.dept} · ${p.publishedAt ?? p.scheduledAt ?? "-"}`}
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
                              {p.status === "PUBLISHED" && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void copyEmbedCode(p)}
                                    className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md border border-[#0F3D75]/25 bg-[#E8EFF8] px-3 font-semibold text-[#0F3D75]"
                                  >
                                    <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    {copiedKey === `embed-${p.id}` ? "코드 복사됨" : "임베드 코드"}
                                  </button>
                                  {p.externalUrl && (
                                    <button
                                      type="button"
                                      onClick={() => void copyUrl(p.id, p.externalUrl!)}
                                      className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md border hairline-strong bg-white px-3 font-semibold"
                                    >
                                      {copiedKey === `url-${p.id}` ? "복사됨" : "URL 복사"}
                                    </button>
                                  )}
                                  <Link
                                    href={`/shorts/${p.requestId}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex min-h-11 items-center gap-1 rounded-md border hairline-strong bg-white px-3 font-semibold text-[#334155]"
                                  >
                                    <span>미리보기</span>
                                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                  </Link>
                                </>
                              )}
                              {isAdmin && p.status === "SCHEDULED" && (
                                <button
                                  type="button"
                                  onClick={() => setPendingCancelPub(p)}
                                  className="inline-flex min-h-11 cursor-pointer items-center px-2.5 font-semibold text-[#C81E1E]"
                                >
                                  예약 취소
                                </button>
                              )}
                              {isAdmin && p.status === "PUBLISHED" && (
                                <button
                                  type="button"
                                  onClick={() => setPendingUnpublishPub(p)}
                                  className="inline-flex min-h-11 cursor-pointer items-center px-2.5 font-semibold text-[#C81E1E]"
                                >
                                  링크 내리기
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* 데스크톱 테이블 뷰 */}
                  <div className="hidden overflow-x-auto rounded-xl border hairline lg:block">
                    <table className="w-full border-collapse text-left text-sm">
                      <caption className="sr-only">홈페이지 삽입 링크 발행 이력</caption>
                      <thead>
                        <tr className="border-b hairline bg-[#F8FAFC] text-[0.8125rem] text-[#475569]">
                          <th scope="col" className="w-[40%] px-4 py-3 font-medium">콘텐츠명</th>
                          <th scope="col" className="w-[16%] whitespace-nowrap px-3.5 py-3 font-medium">발행 일시</th>
                          <th scope="col" className="w-[12%] whitespace-nowrap px-3.5 py-3 font-medium">상태</th>
                          <th scope="col" className="sticky-action-col min-w-[18rem] whitespace-nowrap bg-[#F8FAFC] px-4 py-3 text-right font-medium">
                            임베드 · 링크 · 관리
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {pagePubs.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="p-8 text-center text-xs text-[#475569]">
                              {debouncedQuery || pubStatusFilter !== "ALL"
                                ? "조건에 맞는 링크 발행 이력이 없습니다."
                                : "발행된 홈페이지 삽입 링크가 없습니다."}
                            </td>
                          </tr>
                        ) : (
                          pagePubs.map((p) => {
                            const st = getPubStatusMeta(p.status);
                            return (
                              <tr key={p.id} className="group hover:bg-[#F8FAFC]">
                                <td className="max-w-[26rem] px-4 py-3">
                                  <Link
                                    href={`/requests/${p.requestId}/review`}
                                    className="line-clamp-1 font-semibold text-[#0F172A] hover:text-[#0F3D75] hover:underline"
                                  >
                                    {p.requestTitle}
                                  </Link>
                                  <div className="truncate text-xs text-[#475569]">{p.dept}</div>
                                </td>
                                <td className="tnum whitespace-nowrap px-3.5 py-3 text-xs text-[#475569]">
                                  {p.publishedAt ?? p.scheduledAt ?? "-"}
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-3 text-xs">
                                  <span className="inline-flex items-center gap-1.5 font-medium">
                                    <span
                                      aria-hidden="true"
                                      className="h-2 w-2 shrink-0 rounded-full"
                                      style={{ backgroundColor: st.dot }}
                                    />
                                    {st.label}
                                  </span>
                                </td>
                                <td className="sticky-action-col whitespace-nowrap bg-white px-4 py-3 text-right text-xs group-hover:bg-[#F8FAFC]">
                                  <div className="inline-flex items-center gap-1.5">
                                    {p.status === "PUBLISHED" && (
                                      <>
                                        <button
                                          type="button"
                                          aria-label={`${p.requestTitle} iframe 임베드 코드 복사`}
                                          onClick={() => void copyEmbedCode(p)}
                                          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-[#0F3D75]/25 bg-[#E8EFF8] px-2.5 font-semibold text-[#0F3D75] hover:bg-[#DCE7F5]"
                                        >
                                          {copiedKey === `embed-${p.id}` ? (
                                            <>
                                              <Check className="h-3.5 w-3.5 text-[#157347]" aria-hidden="true" />
                                              <span className="text-[#157347]">복사됨</span>
                                            </>
                                          ) : (
                                            <>
                                              <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                                              <span>임베드 코드</span>
                                            </>
                                          )}
                                        </button>
                                        {p.externalUrl && (
                                          <button
                                            type="button"
                                            aria-label={`${p.requestTitle} 삽입 URL 복사`}
                                            onClick={() => void copyUrl(p.id, p.externalUrl!)}
                                            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border hairline-strong bg-white px-2.5 font-medium text-[#0F172A] hover:bg-[#EEF2F6]"
                                          >
                                            {copiedKey === `url-${p.id}` ? (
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
                                        <Link
                                          href={`/shorts/${p.requestId}`}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          aria-label={`${p.requestTitle} 삽입 페이지 미리보기 (새 창)`}
                                          className="inline-flex h-8 items-center gap-1 rounded-lg border hairline-strong bg-white px-2.5 font-medium text-[#334155] hover:bg-[#EEF2F6]"
                                        >
                                          <span>미리보기</span>
                                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                        </Link>
                                      </>
                                    )}
                                    {isAdmin && p.status === "SCHEDULED" && (
                                      <button
                                        type="button"
                                        onClick={() => setPendingCancelPub(p)}
                                        className="ml-1 inline-flex h-8 cursor-pointer items-center rounded-lg border border-red-200 bg-red-50/60 px-2.5 font-medium text-[#C81E1E] hover:bg-red-100/70"
                                      >
                                        예약 취소
                                      </button>
                                    )}
                                    {isAdmin && p.status === "PUBLISHED" && (
                                      <button
                                        type="button"
                                        onClick={() => setPendingUnpublishPub(p)}
                                        className="ml-1 inline-flex h-8 cursor-pointer items-center rounded-lg border border-red-200 bg-red-50/60 px-2.5 font-medium text-[#C81E1E] hover:bg-red-100/70"
                                      >
                                        링크 내리기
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

                  {totalPages > 1 && (
                    <nav
                      aria-label="링크 발행 이력 페이지 이동"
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
                </div>
              </div>
            )}
          </section>
        </>
      )}

      {/* 안전 확인 모달 3종 */}
      <ConfirmDialog
        open={Boolean(pendingPublish)}
        onClose={() => {
          if (!publishingRef.current) setPendingPublish(null);
        }}
        title={
          pendingPublish?.mode === "IMMEDIATE"
            ? "홈페이지 삽입용 공개 링크를 활성화할까요?"
            : "링크 예약 발행을 등록할까요?"
        }
        message={
          pendingPublish
            ? [
                `• 대상 영상: ${pendingPublish.title} (${pendingPublish.dept})`,
                pendingPublish.mode === "IMMEDIATE"
                  ? `• 활성화 범위: 학교 홈페이지 게시판·배너에 iframe 또는 링크(/shorts/${pendingPublish.id})로 삽입할 수 있는 공개 주소가 열립니다.`
                  : `• 예약 일시: ${pendingPublish.scheduledAt.replace("T", " ")} (KST)에 자동 활성화됩니다.`,
                "• 참고: MP4 파일을 유튜브·공식 홈페이지에 직접 올리실 경우 링크 발행 없이 위 보관함에서 바로 내려받으셔도 됩니다.",
                "• 안내: 발행 후에도 언제든 '링크 내리기'로 외부 접근을 즉시 차단할 수 있습니다.",
              ].join("\n")
            : ""
        }
        confirmLabel={pendingPublish?.mode === "IMMEDIATE" ? "삽입 링크 발행" : "예약 등록"}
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
        returnFocusSelector="#asset-search"
        title="링크 예약 발행을 취소하시겠습니까?"
        message={`‘${pendingCancelPub?.requestTitle ?? ""}’의 예약 발행(${pendingCancelPub?.scheduledAt ?? ""})을 취소하고 승인 완료 상태로 되돌립니다.`}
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
        returnFocusSelector="#asset-search"
        title="홈페이지 삽입 링크를 비활성화하시겠습니까?"
        message={`‘${pendingUnpublishPub?.requestTitle ?? ""}’의 외부 삽입 링크(/shorts/${pendingUnpublishPub?.requestId ?? ""}) 접근을 즉시 차단하고 승인 완료 상태로 되돌립니다.`}
        confirmLabel="링크 내리기"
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
// 6. 페이지 엔트리 (Suspense 래퍼)
// ==========================================================================

export default function PublicationsPage() {
  return (
    <Suspense
      fallback={
        <div role="status" aria-busy="true" className="space-y-4">
          <span className="sr-only">영상 보관 · 배포 화면을 불러오는 중입니다.</span>
          <div className="h-10 w-48 animate-pulse rounded-lg bg-white/80" />
          <div className="h-80 animate-pulse rounded-xl bg-white/80" />
        </div>
      }
    >
      <PublicationsPageInner />
    </Suspense>
  );
}
