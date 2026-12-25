"use client";

/**
 * S07 완성 영상 보관함 화면(`/publications`).
 *
 * - 유튜브 쇼츠 · 인스타그램 릴스 · 충남도립대학교 공식 홈페이지에 직접 업로드할
 *   완성 영상의 **MP4 원본 파일 · 자막(.srt) · 업로드 문구(AI 기본법 고지 + 해시태그)**를
 *   한곳에서 내려받고 복사하는 업로드 전용 보관함이다.
 * - 역할별 동작:
 *   - ADMIN(관리자): 전체 완성 영상 MP4·SRT·업로드 문구 다운로드.
 *   - REVIEWER(검수자, `reviewVideo` 정책 활성 시): 완성 영상 보관함 열람 + 자막(.srt)·업로드 문구 복사 + 정책상 `downloadMp4` 허용 시 MP4 다운로드.
 *   - REQUESTER 등 비권한자: 접근 차단 안내 카드를 표시한다.
 */
import {
  Check,
  ClipboardCopy,
  Download,
  FileText,
  Search,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { StatusBadge } from "@/components/requests/status-badge";
import { InfoTip } from "@/components/ui/info-tip";
import { VideoThumbnail } from "@/components/ui/video-thumbnail";
import {
  PORTAL_META,
  resolveMediaUrl,
  resolveRequestThumbnailUrl,
} from "@/lib/config";
import {
  canViewRequest,
  useAppActions,
  useAuthPolicy,
  useRequestsStore,
  useToast,
} from "@/lib/mock-store";
import { copyToClipboard } from "@/lib/utils/clipboard";
import { downloadCsv } from "@/lib/utils/csv";
import { formatDurationTimecode } from "@/lib/utils/date";
import {
  buildUploadCaptionText,
  downloadSubtitleSrt,
  downloadVideoAsset,
} from "@/lib/utils/download";
import { hasRolePermission } from "@/lib/utils/permissions";
import {
  REQUEST_STATUS_META,
  type ContentRequestItem,
} from "@/types/domain";

const DOWNLOADABLE_STATUSES = new Set([
  "REVIEW_PENDING",
  "PUBLISH_PENDING",
  "PUBLISH_SCHEDULED",
  "PUBLISHED",
]);

const APPROVED_STATUSES = new Set([
  "PUBLISH_PENDING",
  "PUBLISH_SCHEDULED",
  "PUBLISHED",
]);

const ASSET_PAGE_SIZE = 10;

type AssetFilterTab = "all" | "approved" | "review";

function PublicationsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentUser, isMockMode, policy } = useAuthPolicy();
  const { requests, domainHydrating, domainErrors } = useRequestsStore();
  const {
    refreshServerData,
    refreshRequest,
    resolveVideoDownloadUrl,
  } = useAppActions();
  const { showToast } = useToast();

  const currentUserId = currentUser?.id;
  const currentUserRole = currentUser?.role;
  const canReviewVideo = hasRolePermission(currentUserRole, "reviewVideo", policy);
  // v5.0: 일반 작성자(REQUESTER)도 본인이 만든 승인·검수 완료 영상을 보관함에서 확인하고 승인본 MP4를 직접 다운로드 가능
  const canViewArchive = Boolean(currentUser);
  const canDownloadMp4Global = hasRolePermission(currentUserRole, "downloadMp4", policy);
  const canDownloadAsset = (r: { requesterId?: number; status: string }) =>
    canDownloadMp4Global ||
    (Boolean(currentUserId && r.requesterId === currentUserId) && APPROVED_STATUSES.has(r.status));

  useEffect(() => {
    if (isMockMode || !canViewArchive || !currentUserId) return;
    void refreshServerData();
  }, [isMockMode, currentUserId, canViewArchive, refreshServerData]);

  const finishedAssets = useMemo(
    () =>
      requests
        .filter((r) => DOWNLOADABLE_STATUSES.has(r.status) && canViewRequest(r, currentUser, policy))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [requests, currentUser, policy],
  );
  const approvedAssetsCount = useMemo(
    () => finishedAssets.filter((r) => APPROVED_STATUSES.has(r.status)).length,
    [finishedAssets],
  );
  const reviewPendingCount = useMemo(
    () => finishedAssets.filter((r) => r.status === "REVIEW_PENDING").length,
    [finishedAssets],
  );

  const rawAssetTab = searchParams.get("asset");
  const assetFilter: AssetFilterTab =
    rawAssetTab === "approved" || rawAssetTab === "review" ? rawAssetTab : "all";

  const rawAssetPage = Number(searchParams.get("apage"));
  const assetPage = Number.isFinite(rawAssetPage) && rawAssetPage >= 1 ? Math.floor(rawAssetPage) : 1;

  const copyTimerRef = useRef<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [downloadingIds, setDownloadingIds] = useState<Set<number>>(() => new Set());
  const downloadingIdsRef = useRef<Set<number>>(new Set());
  const [srtBusyIds, setSrtBusyIds] = useState<Set<number>>(() => new Set());
  const srtBusyIdsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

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
        if (!v || (k === "apage" && v === "1") || (k === "asset" && v === "all")) {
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
        updateParams({ q: trimmedInput || null, apage: "1" });
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput, urlQuery, updateParams]);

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

  if (!canViewArchive) {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-4 p-12 text-center">
        <h1 className="text-lg font-bold text-[#0F172A]">열람 권한이 없습니다</h1>
        <p className="text-sm text-[#475569]">
          완성 영상 보관함은 검수자 또는 충남도립대학교 관리자 계정에서 이용할 수 있습니다.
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

  const resetSearch = () => {
    setSearchInput("");
    setDebouncedQuery("");
    setLastPushedQuery(urlQuery !== "" ? "" : null);
    updateParams({ q: null, apage: "1" });
  };

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">완성 영상 보관함</h1>
            <InfoTip
              label="완성 영상 보관함 안내"
              text="유튜브·인스타그램·충남도립대학교 공식 홈페이지에 직접 올릴 고화질 MP4 원본, 자막(.srt), 업로드 설명 문구를 한 번에 내려받고 복사할 수 있습니다."
            />
          </div>
          <p className="text-sm text-[#475569]">
            유튜브·SNS·충남도립대학교 공식 홈페이지 업로드용 완성 MP4·자막(.srt)·설명 문구 보관함입니다.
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

      {!isMockMode && domainErrors.requests && (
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

      {!isMockMode && domainHydrating && finishedAssets.length === 0 ? (
        <div role="status" aria-busy="true" className="space-y-6">
          <span className="sr-only">완성 영상 보관함을 불러오는 중입니다.</span>
          <div className="h-72 animate-pulse rounded-2xl bg-white/80" />
        </div>
      ) : (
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

          {!canDownloadMp4Global && (
            <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50/75 px-4 py-3 text-xs leading-relaxed text-[#0F3D75]">
              미승인 영상은 검수 승인 후 내려받을 수 있습니다. <strong>승인 완료된 본인 제작 영상</strong>은 바로 MP4 다운로드와 자막(.srt)·업로드 문구 복사가 가능합니다.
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
                    {canReviewVideo || canDownloadMp4Global
                      ? `검수 대기 중인 영상 ${reviewPendingCount}편은 검수실에서 확인 후 승인하거나, 지금 바로 미리 내려받을 수 있습니다.`
                      : `검수 대기 중인 영상 ${reviewPendingCount}편은 검수실 승인 후 MP4 다운로드가 활성화됩니다.`}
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
                      {canReviewVideo ? "검수하러 가기 →" : "검수 대기 현황 보기 →"}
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
                const latestVer =
                  r.versions?.find((v) => v.version === r.currentVersion) ??
                  r.versions?.[r.versions.length - 1];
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
                              {canDownloadAsset(r) ? "검수 전 · 미리 받기" : "검수 대기 중"}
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
                          <span>{r.resolution ?? "720p"}</span>
                          <span aria-hidden="true">·</span>
                          <span>{isVertical ? "세로 9:16 (쇼츠·릴스)" : "가로 16:9 (유튜브·홈페이지)"}</span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center md:shrink-0 md:justify-end">
                      {canDownloadAsset(r) && (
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
                        aria-label={`${r.title} ${isReviewPending && canReviewVideo ? "검수하기" : "상세 보기"}`}
                        className="col-span-2 inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg border border-hairline bg-[#F8FAFC] px-3 text-xs font-semibold text-[#334155] hover:bg-[#EEF2F6] hover:text-[#0F3D75] sm:col-span-1 sm:h-9 sm:min-h-0 sm:border-transparent sm:bg-transparent sm:px-2.5 sm:text-[#475569]"
                      >
                        {isReviewPending && canReviewVideo ? "검수하기 →" : isReviewPending ? "영상 확인 →" : "상세 보기"}
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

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
      )}
    </div>
  );
}

export default function PublicationsPage() {
  return (
    <Suspense
      fallback={
        <div role="status" aria-busy="true" className="space-y-4">
          <span className="sr-only">완성 영상 보관함 화면을 불러오는 중입니다.</span>
          <div className="h-10 w-48 animate-pulse rounded-lg bg-white/80" />
          <div className="h-80 animate-pulse rounded-xl bg-white/80" />
        </div>
      }
    >
      <PublicationsPageInner />
    </Suspense>
  );
}
