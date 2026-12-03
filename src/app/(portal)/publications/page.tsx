"use client";

import { Check, Copy, Download, ExternalLink, Globe, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Select } from "@/components/ui/select";
import { VideoThumbnail } from "@/components/ui/video-thumbnail";
import { buildPublicShareUrl, getNextPublicationId } from "@/lib/config";
import { useAppStore } from "@/lib/mock-store";
import { copyToClipboard } from "@/lib/utils/clipboard";
import { downloadCsv } from "@/lib/utils/csv";
import { formatDurationTimecode, getNowKstDateTimeLocal } from "@/lib/utils/date";
import { downloadVideoAsset } from "@/lib/utils/download";
import type { PublicationRecord } from "@/types/domain";

const PUB_STATUS_META = {
  SCHEDULED: { label: "예약됨", dot: "#0F3D75" },
  PUBLISHED: { label: "배포 완료", dot: "#157347" },
  FAILED: { label: "실패", dot: "#C81E1E" },
  CANCELED: { label: "취소", dot: "#9CA3AF" },
} as const;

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

function PublicationsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    currentUser,
    isMockMode,
    requests,
    publications,
    publishRequest,
    cancelPublication,
    resolveVideoDownloadUrl,
    showToast,
  } = useAppStore();

  const pendingList = useMemo(
    () => requests.filter((r) => r.status === "PUBLISH_PENDING"),
    [requests],
  );

  const [selectedReqId, setSelectedReqId] = useState<number | null>(pendingList[0]?.id ?? null);
  const [mode, setMode] = useState<"IMMEDIATE" | "SCHEDULED">("IMMEDIATE");
  const [scheduledAt, setScheduledAt] = useState(defaultFutureDateTimeLocal);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [pendingCancelPub, setPendingCancelPub] = useState<PublicationRecord | null>(null);

  // URL-synced history state with 250ms debounced search
  const urlQuery = searchParams.get("q") || "";
  const [searchInput, setSearchInput] = useState(urlQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(urlQuery);

  const pageSize = ([10, 20, 50].includes(Number(searchParams.get("size")))
    ? Number(searchParams.get("size"))
    : 10) as 10 | 20 | 50;
  const page = Math.max(1, Number(searchParams.get("page")) || 1);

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
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", nextUrl);
      } else {
        router.replace(nextUrl, { scroll: false });
      }
    },
    [router, searchParams],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput);
      if (searchInput !== urlQuery) {
        updateParams({ q: searchInput.trim() ? searchInput : null, page: "1" });
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput, urlQuery, updateParams]);

  const filteredPubs = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return publications;
    return publications.filter((p) => `${p.requestTitle} ${p.dept}`.toLowerCase().includes(q));
  }, [publications, debouncedQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredPubs.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const pagePubs = filteredPubs.slice(start, start + pageSize);

  const activeTargetId =
    selectedReqId && pendingList.some((r) => r.id === selectedReqId)
      ? selectedReqId
      : (pendingList[0]?.id ?? null);
  const activeTarget = pendingList.find((r) => r.id === activeTargetId) ?? null;
  const plannedExternalUrl = buildPublicShareUrl(getNextPublicationId(publications));

  if (currentUser?.role !== "ADMIN") {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-4 p-12 text-center">
        <div className="text-lg font-bold text-[#111827]">관리자 전용 화면입니다</div>
        <p className="text-sm text-[#4B5563]">
          홈페이지 배포 및 예약 관리는 입학홍보처 관리자 계정에서만 이용할 수 있습니다.
        </p>
        <Link
          href="/"
          className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white"
        >
          홈으로 이동
        </Link>
      </div>
    );
  }

  const copyUrl = async (id: number, url: string) => {
    const ok = await copyToClipboard(url);
    if (!ok) {
      showToast("자동 복사에 실패했습니다. URL을 직접 복사해 주세요.", { type: "warning" });
      return;
    }
    setCopiedId(id);
    showToast("게시용 URL을 복사했어요.", { type: "success" });
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
  };

  const handleDownloadByRequestId = async (
    requestId: number,
    fallbackTitle: string,
    fallbackDept: string,
  ) => {
    const key = String(requestId);
    if (downloadingKey === key) return;
    setDownloadingKey(key);
    try {
      const req = requests.find((r) => r.id === requestId);
      const latestVer = req?.versions[req.versions.length - 1];
      const version = req?.currentVersion ?? 1;
      let resolvedUrl = latestVer?.videoUrl ?? null;
      if (!isMockMode && !resolvedUrl) {
        const linkRes = await resolveVideoDownloadUrl(requestId, version);
        if (!linkRes.ok) {
          showToast(linkRes.error, { type: "error" });
          return;
        }
        resolvedUrl = linkRes.downloadUrl;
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
      showToast(`‘${res.filename}’ (${res.format}) 다운로드를 시작했어요.`, { type: "success" });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "영상 다운로드에 실패했습니다.", {
        type: "error",
      });
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleCsvExport = () => {
    downloadCsv(
      "cnsu_publications.csv",
      ["ID", "콘텐츠명", "학과/부서", "채널", "상태", "배포일시", "URL"],
      filteredPubs.map((p) => [
        p.id,
        p.requestTitle,
        p.dept,
        p.channel,
        PUB_STATUS_META[p.status].label,
        p.publishedAt ?? p.scheduledAt ?? "-",
        p.externalUrl ?? "-",
      ]),
    );
    showToast("배포 이력 CSV를 다운로드했어요.", { type: "success" });
  };

  const handlePublish = async () => {
    if (!activeTargetId || publishing) return;
    setPublishError(null);
    setPublishing(true);
    try {
      const res = await publishRequest(
        activeTargetId,
        mode,
        mode === "SCHEDULED" ? scheduledAt.replace("T", " ") : null,
      );
      if (!res.ok) {
        setPublishError(res.error ?? "배포를 처리할 수 없습니다.");
      }
    } finally {
      setPublishing(false);
    }
  };

  const resetSearch = () => {
    setSearchInput("");
    setDebouncedQuery("");
    updateParams({ q: null, page: "1" });
  };

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-[#111827]">배포 관리</h1>
          <InfoTip text="검수 승인된 영상을 홈페이지 게시용 URL로 발행하거나 영상 파일로 내려받습니다. YouTube·Instagram 자동 업로드는 2차 연동 예정입니다." />
        </div>
        <button
          type="button"
          onClick={handleCsvExport}
          className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#111827] hover:bg-[#EEF2F6]"
        >
          <Download className="h-4 w-4" />
          이력 CSV
        </button>
      </div>

      {/* Pending Publications + Execution Panel */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="surface-panel p-6 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between text-base">
            <span className="font-bold text-[#111827]">배포 대기 ({pendingList.length})</span>
          </div>
          {pendingList.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#4B5563]">
              승인되어 배포 대기 중인 영상이 없어요.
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
                        <div className="tnum mt-0.5 text-[13px] text-[#4B5563]">
                          {r.dept} · {formatDurationTimecode(r.durationSec)} · v{r.currentVersion}
                        </div>
                      </div>
                    </label>
                    <div className="flex shrink-0 items-center justify-end gap-2.5 pl-7 sm:pl-0">
                      <Link
                        href={`/requests/${r.id}/review`}
                        className="text-xs font-semibold text-[#4B5563] hover:text-[#0F3D75] hover:underline"
                      >
                        보기
                      </Link>
                      <button
                        type="button"
                        disabled={downloadingKey === String(r.id)}
                        onClick={() => handleDownloadByRequestId(r.id, r.title, r.dept)}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-[13px] font-semibold hover:bg-[#EEF2F6] disabled:opacity-50"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {downloadingKey === String(r.id) ? "준비 중" : "MP4"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Publish Action Box (Single Primary CTA Hierarchy) */}
        <div className="surface-panel space-y-5 p-6 text-sm lg:col-span-5">
          <div className="text-base font-bold text-[#0F172A]">배포 설정</div>

          {/* Selected Publish Target Confirmation Card (오배포 방지) */}
          {activeTarget ? (
            <div className="space-y-2.5 rounded-xl border border-[#0F3D75]/20 bg-[#0F3D75]/[0.04] p-3.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#0F3D75]">
                <span>선택된 배포 대상</span>
                <span className="tnum rounded bg-white px-1.5 py-0.5 text-[#0F3D75] ring-1 ring-[#0F3D75]/15">
                  v{activeTarget.currentVersion} · {activeTarget.aspectRatio ?? "16:9"}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-16 shrink-0 overflow-hidden rounded-md">
                  <VideoThumbnail
                    seed={activeTarget.id}
                    baseColor={activeTarget.thumbColor}
                    imageUrl={activeTarget.thumbImageUrl}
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
              <div className="truncate rounded-md bg-white/80 px-2.5 py-1.5 font-mono text-[11px] text-[#475569] ring-1 ring-slate-900/5">
                예정 URL: {plannedExternalUrl}
              </div>
            </div>
          ) : (
            <div className="surface-inset px-3.5 py-3 text-xs text-[#64748B]">
              좌측 배포 대기 목록에서 게시할 영상을 선택해 주세요.
            </div>
          )}

          <div className="space-y-2">
            <div className="text-[13px] font-semibold text-[#4B5563]">채널</div>
            <div className="flex items-center justify-between gap-2 rounded-lg border hairline-strong bg-[#F8FAFC] px-3.5 py-2.5">
              <span className="flex items-center gap-2 font-semibold text-[#111827]">
                <Globe className="h-4 w-4 text-[#0F3D75]" />
                <span>대학 홈페이지 (URL 발행)</span>
              </span>
              <span className="shrink-0 rounded-full bg-[#E7F5EE] px-2.5 py-0.5 text-[11px] font-bold text-[#157347]">
                기본 연동 · 활성
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1 rounded-lg border hairline px-3.5 py-2.5 text-[#6B7280]">
              <span>YouTube · Instagram</span>
              <span className="text-xs">2차 연동 예정 (MP4 저장 후 업로드)</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-[13px] font-semibold text-[#4B5563]">배포 방식</div>
            {/* Segmented Control (keeps solid #0F3D75 exclusively for final action button) */}
            <div
              role="radiogroup"
              aria-label="배포 방식 선택"
              className="grid grid-cols-2 rounded-lg bg-[#EEF2F6] p-1"
            >
              <button
                type="button"
                role="radio"
                aria-checked={mode === "IMMEDIATE"}
                onClick={() => {
                  setMode("IMMEDIATE");
                  setPublishError(null);
                }}
                className={`h-9 cursor-pointer rounded-md text-sm font-semibold transition ${
                  mode === "IMMEDIATE"
                    ? "bg-white text-[#111827] shadow-xs"
                    : "text-[#4B5563] hover:text-[#111827]"
                }`}
              >
                즉시 배포
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={mode === "SCHEDULED"}
                onClick={() => {
                  setMode("SCHEDULED");
                  setPublishError(null);
                }}
                className={`h-9 cursor-pointer rounded-md text-sm font-semibold transition ${
                  mode === "SCHEDULED"
                    ? "bg-white text-[#111827] shadow-xs"
                    : "text-[#4B5563] hover:text-[#111827]"
                }`}
              >
                예약 배포
              </button>
            </div>
            {mode === "SCHEDULED" && (
              <div>
                <label htmlFor="pub-scheduled-at" className="sr-only">
                  예약 배포 일시
                </label>
                <input
                  id="pub-scheduled-at"
                  type="datetime-local"
                  min={getNowKstDateTimeLocal()}
                  value={scheduledAt}
                  onChange={(e) => {
                    setScheduledAt(e.target.value);
                    setPublishError(null);
                  }}
                  className="tnum h-10 w-full rounded-lg border hairline-strong px-3.5 outline-none focus:border-[#0F3D75]"
                />
              </div>
            )}
          </div>

          {publishError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-[13px] font-medium text-[#C81E1E]"
            >
              {publishError}
            </div>
          )}

          <button
            type="button"
            disabled={!activeTargetId || publishing}
            onClick={handlePublish}
            className="h-11 w-full cursor-pointer rounded-lg bg-[#0F3D75] font-semibold text-white shadow-xs hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {publishing
              ? "처리 중…"
              : mode === "IMMEDIATE"
                ? "URL 발행 · 즉시 배포"
                : "예약 배포 등록"}
          </button>
        </div>
      </div>

      {/* Publication History */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-bold tracking-tight text-[#111827]">배포 이력</h2>
            <div className="relative w-56">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
              <label htmlFor="pub-search" className="sr-only">
                배포 이력 검색
              </label>
              <input
                id="pub-search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="콘텐츠·학과 검색"
                className="h-10 w-full rounded-lg border hairline-strong bg-white pr-8 pl-9 text-sm outline-none focus:border-[#0F3D75]"
              />
              {searchInput && (
                <button
                  type="button"
                  aria-label="검색어 지우기"
                  onClick={resetSearch}
                  className="absolute top-1/2 right-2 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[#6B7280] hover:bg-[#EEF2F6] hover:text-[#111827]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="tnum whitespace-nowrap text-[13px] text-[#4B5563]">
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

        {/* Mobile Cards (< md) */}
        <div className="space-y-3 md:hidden">
          {pagePubs.length === 0 ? (
            <div className="surface-panel space-y-2 p-10 text-center text-sm text-[#4B5563]">
              <div>검색어에 일치하는 배포 이력이 없습니다.</div>
              {debouncedQuery && (
                <button
                  type="button"
                  onClick={resetSearch}
                  className="cursor-pointer font-semibold text-[#0F3D75] hover:underline"
                >
                  검색 초기화
                </button>
              )}
            </div>
          ) : (
            pagePubs.map((p) => {
              const st = PUB_STATUS_META[p.status];
              return (
                <div key={p.id} className="surface-panel space-y-2.5 p-4 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-[#111827]">{p.requestTitle}</div>
                      <div className="text-xs text-[#4B5563]">
                        {p.dept} · 홈페이지 · {p.publishedAt ?? p.scheduledAt ?? "-"}
                      </div>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: st.dot }} />
                      {st.label}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2 border-t hairline pt-2.5 text-xs">
                    <Link
                      href={`/requests/${p.requestId}/review`}
                      className="rounded-md border hairline-strong px-2.5 py-1 font-semibold text-[#4B5563]"
                    >
                      영상 보기
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleDownloadByRequestId(p.requestId, p.requestTitle, p.dept)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border hairline-strong px-2.5 py-1 font-semibold"
                    >
                      <Download className="h-3.5 w-3.5" />
                      MP4
                    </button>
                    {p.externalUrl && (
                      <button
                        type="button"
                        onClick={() => copyUrl(p.id, p.externalUrl!)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border hairline-strong px-2.5 py-1 font-semibold"
                      >
                        {copiedId === p.id ? "복사됨" : "URL"}
                      </button>
                    )}
                    {p.status === "SCHEDULED" && (
                      <button
                        type="button"
                        onClick={() => setPendingCancelPub(p)}
                        className="cursor-pointer px-1 font-semibold text-[#C81E1E]"
                      >
                        예약 취소
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table (>= md) with Sticky Right Action Column */}
        <div className="surface-panel hidden overflow-x-auto md:block">
          <table className="w-full min-w-[740px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b hairline bg-[#F8FAFC] text-[13px] text-[#475569]">
                <th className="px-4 py-3.5 font-medium">콘텐츠명</th>
                <th className="px-4 py-3.5 font-medium whitespace-nowrap">채널</th>
                <th className="px-4 py-3.5 font-medium whitespace-nowrap">일시</th>
                <th className="px-4 py-3.5 font-medium whitespace-nowrap">상태</th>
                <th className="sticky-action-col bg-[#F8FAFC] px-4 py-3.5 text-right font-medium whitespace-nowrap">
                  파일 · 링크 · 작업
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {pagePubs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-12 text-center text-sm text-[#475569]">
                    <div>검색어에 일치하는 배포 이력이 없습니다.</div>
                    {debouncedQuery && (
                      <button
                        type="button"
                        onClick={resetSearch}
                        className="mt-2 cursor-pointer font-semibold text-[#0F3D75] hover:underline"
                      >
                        검색 초기화
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                pagePubs.map((p) => {
                  const st = PUB_STATUS_META[p.status];
                  return (
                    <tr key={p.id} className="group hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3.5">
                        <Link
                          href={`/requests/${p.requestId}/review`}
                          className="inline-flex items-center gap-1.5 font-semibold text-[#0F172A] hover:text-[#0F3D75]"
                        >
                          <span className="hover:underline">{p.requestTitle}</span>
                          <ExternalLink className="h-3.5 w-3.5 opacity-0 transition group-hover:opacity-70" />
                        </Link>
                        <div className="text-xs text-[#64748B]">{p.dept}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-[13px] text-[#475569]">
                        홈페이지
                      </td>
                      <td className="tnum whitespace-nowrap px-4 py-3.5 text-[13px] text-[#475569]">
                        {p.publishedAt ?? p.scheduledAt ?? "-"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-[13px]">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: st.dot }} />
                          {st.label}
                        </span>
                      </td>
                      <td className="sticky-action-col whitespace-nowrap bg-white px-4 py-3.5 text-right text-[13px] group-hover:bg-[#F8FAFC]">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={downloadingKey === String(p.requestId)}
                            onClick={() =>
                              handleDownloadByRequestId(p.requestId, p.requestTitle, p.dept)
                            }
                            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border hairline-strong bg-white px-2.5 font-medium text-[#0F172A] hover:bg-[#EEF2F6] disabled:opacity-50"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>MP4</span>
                          </button>
                          {p.externalUrl && (
                            <button
                              type="button"
                              onClick={() => copyUrl(p.id, p.externalUrl!)}
                              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border hairline-strong bg-white px-2.5 font-medium text-[#0F172A] hover:bg-[#EEF2F6]"
                            >
                              {copiedId === p.id ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-[#157347]" />
                                  <span className="text-[#157347]">복사됨</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" />
                                  <span>URL</span>
                                </>
                              )}
                            </button>
                          )}
                          {p.status === "SCHEDULED" && (
                            <button
                              type="button"
                              onClick={() => setPendingCancelPub(p)}
                              className="cursor-pointer px-1 font-medium text-[#C81E1E] hover:underline"
                            >
                              예약 취소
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

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="tnum flex items-center justify-center gap-1.5 pt-1 text-[13px]">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => updateParams({ page: String(safePage - 1) })}
              className="h-9 cursor-pointer rounded-lg border hairline-strong bg-white px-3.5 font-medium hover:bg-[#F8FAFC] disabled:opacity-40"
            >
              이전
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => updateParams({ page: String(p) })}
                className={`h-9 min-w-9 cursor-pointer rounded-lg border px-3 font-semibold ${
                  p === safePage
                    ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                    : "hairline-strong bg-white hover:bg-[#F8FAFC]"
                }`}
              >
                {p}
              </button>
            ))}
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => updateParams({ page: String(safePage + 1) })}
              className="h-9 cursor-pointer rounded-lg border hairline-strong bg-white px-3.5 font-medium hover:bg-[#F8FAFC] disabled:opacity-40"
            >
              다음
            </button>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(pendingCancelPub)}
        onClose={() => setPendingCancelPub(null)}
        title="예약 배포를 취소할까요?"
        message={`‘${pendingCancelPub?.requestTitle ?? ""}’의 예약 배포(${pendingCancelPub?.scheduledAt ?? ""})를 취소하고 배포 대기 상태로 되돌립니다.`}
        confirmLabel="예약 취소"
        danger
        onConfirm={async () => {
          if (pendingCancelPub) await cancelPublication(pendingCancelPub.id);
          setPendingCancelPub(null);
        }}
      />
    </div>
  );
}

export default function PublicationsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-lg bg-white/80" />
          <div className="h-80 animate-pulse rounded-xl bg-white/80" />
        </div>
      }
    >
      <PublicationsPageInner />
    </Suspense>
  );
}
