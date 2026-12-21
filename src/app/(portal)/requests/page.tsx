"use client";

import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarClock,
  Copy,
  Download,
  Search,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getSmartRequestRoute } from "@/components/layout/command-palette";
import { StatusBadge } from "@/components/requests/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Select } from "@/components/ui/select";
import { VideoThumbnail } from "@/components/ui/video-thumbnail";
import { canDeleteRequest, canEditRequest, canViewRequest, useAppStore } from "@/lib/mock-store";
import { downloadCsv } from "@/lib/utils/csv";
import {
  formatDurationTimecode,
  formatKrwApprox,
  formatUsd,
  usdToKrwRounded,
} from "@/lib/utils/date";
import {
  classifyRequestGroup,
  defaultSortDirectionFor,
  hasRolePermission,
  sortRequestItems,
  type RequestGroupTab,
  type RequestSortKey,
  type SortDirection,
} from "@/lib/utils/permissions";
import {
  CNSU_DEPARTMENTS,
  REQUEST_STATUS_META,
  type RequestStatus,
} from "@/types/domain";

const ALL_STATUSES = Object.keys(REQUEST_STATUS_META) as RequestStatus[];

function RequestsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    currentUser,
    isMockMode,
    requests,
    triggers,
    policy,
    refreshServerData,
    deleteRequestsBulk,
    cancelRequest,
    showToast,
  } = useAppStore();

  const currentUserId = currentUser?.id;
  const mustChangePw = currentUser?.mustChangePassword;
  useEffect(() => {
    if (isMockMode || !currentUserId || mustChangePw) return;
    void refreshServerData();
  }, [isMockMode, currentUserId, mustChangePw, refreshServerData]);

  // 구 ?tab=triggers 북마크/링크는 시스템 설정 > 입시 일정·예약 탭으로 일관되게 이동 (v2.33 IA 통합)
  const rawTab = searchParams.get("tab");
  useEffect(() => {
    if (rawTab !== "triggers") return;
    if (currentUser?.role === "ADMIN") {
      router.replace("/admin/settings?tab=schedules");
    } else if (currentUser) {
      router.replace("/requests");
    }
  }, [rawTab, currentUser, router]);

  const rawGroup = searchParams.get("group");
  const groupTab: RequestGroupTab | "generating" | "publish_wait" =
    rawGroup === "drafting" ||
    rawGroup === "production" ||
    rawGroup === "generating" ||
    rawGroup === "publish_wait"
      ? rawGroup
      : "all";
  const rawStatus = searchParams.get("status");
  const statusFilter: RequestStatus | "ALL" =
    rawStatus && (ALL_STATUSES as string[]).includes(rawStatus)
      ? (rawStatus as RequestStatus)
      : "ALL";

  const allVisibleDepts = useMemo(() => {
    const set = new Set<string>(CNSU_DEPARTMENTS);
    for (const r of requests) {
      if (canViewRequest(r, currentUser, policy) && r.dept) {
        set.add(r.dept);
      }
    }
    return Array.from(set);
  }, [requests, currentUser, policy]);

  const visibleDeptOptions = useMemo(() => {
    const depts = Array.from(
      new Set(
        requests
          .filter((r) => canViewRequest(r, currentUser, policy))
          .map((r) => r.dept)
          .filter(Boolean),
      ),
    ).sort((a, b) => a.localeCompare(b, "ko"));
    if (currentUser?.role === "REQUESTER") {
      return depts.length <= 1 ? [] : depts;
    }
    return allVisibleDepts;
  }, [requests, currentUser, policy, allVisibleDepts]);

  const rawDept = searchParams.get("dept");
  const deptFilter = rawDept && visibleDeptOptions.includes(rawDept) ? rawDept : "ALL";
  const urlQuery = searchParams.get("q") || "";
  const rawSort = searchParams.get("sort");
  const sortBy: RequestSortKey =
    rawSort === "date" || rawSort === "cost" || rawSort === "title" || rawSort === "status"
      ? rawSort
      : "latest";
  const rawDir = searchParams.get("dir");
  const sortDir: SortDirection =
    rawDir === "asc" || rawDir === "desc" ? rawDir : defaultSortDirectionFor(sortBy);
  const pageSize = ([10, 20, 50].includes(Number(searchParams.get("size")))
    ? Number(searchParams.get("size"))
    : 10) as 10 | 20 | 50;
  const parsedPage = Number(searchParams.get("page"));
  const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? Math.floor(parsedPage) : 1;

  // 250ms 디바운스 로컬 검색 입력 + 외부 GNB 내비게이션(urlQuery 변경) 동기화
  const [prevUrlQuery, setPrevUrlQuery] = useState(urlQuery);
  const [lastCommittedUrlQuery, setLastCommittedUrlQuery] = useState(urlQuery);
  const [searchInput, setSearchInput] = useState(urlQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(urlQuery);

  if (prevUrlQuery !== urlQuery) {
    setPrevUrlQuery(urlQuery);
    setDebouncedQuery(urlQuery);
    if (urlQuery !== lastCommittedUrlQuery) {
      setLastCommittedUrlQuery(urlQuery);
      setSearchInput(urlQuery);
    }
  }

  // 선택 상태: 페이지·필터·정렬·페이지크기 변경 시 완전 초기화
  const selectionScopeKey = `${groupTab}|${statusFilter}|${deptFilter}|${debouncedQuery.trim()}|${sortBy}|${sortDir}|${page}|${pageSize}`;
  const [selectionState, setSelectionState] = useState<{
    scopeKey: string;
    ids: number[];
  }>({ scopeKey: selectionScopeKey, ids: [] });
  const [bulkDeleteTargets, setBulkDeleteTargets] = useState<typeof requests | null>(null);
  const [cancelingIds, setCancelingIds] = useState<Set<number>>(() => new Set());
  const cancelingIdsRef = useRef<Set<number>>(new Set());

  const handleCancelQueued = async (id: number) => {
    if (cancelingIdsRef.current.has(id)) return;
    cancelingIdsRef.current.add(id);
    setCancelingIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    try {
      await cancelRequest(id);
    } finally {
      cancelingIdsRef.current.delete(id);
      setCancelingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const updateParams = useCallback(
    (patch: Record<string, string | null>) => {
      setSelectionState({ scopeKey: "", ids: [] });
      const base =
        typeof window !== "undefined" ? window.location.search : searchParams.toString();
      const next = new URLSearchParams(base);
      for (const [k, v] of Object.entries(patch)) {
        if (!v || v === "ALL" || (k === "page" && v === "1") || (k === "tab" && v === "list")) {
          next.delete(k);
        } else {
          next.set(k, v);
        }
      }
      const qs = next.toString();
      const nextUrl = qs ? `/requests?${qs}` : "/requests";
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
        setLastCommittedUrlQuery(trimmedInput);
        updateParams({ q: trimmedInput || null, page: "1" });
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput, urlQuery, updateParams]);

  const baseScopedRows = useMemo(() => {
    let rows = requests.filter((r) => canViewRequest(r, currentUser, policy));
    if (deptFilter !== "ALL") {
      rows = rows.filter((r) => r.dept === deptFilter);
    }
    if (debouncedQuery.trim()) {
      const q = debouncedQuery.trim().toLowerCase();
      rows = rows.filter((r) =>
        `#${r.id} ${r.id} ${r.title} ${r.dept} ${r.requesterName}`.toLowerCase().includes(q),
      );
    }
    return rows;
  }, [requests, currentUser, policy, deptFilter, debouncedQuery]);

  const stageCounts = useMemo(() => {
    let drafting = 0;
    let generating = 0;
    let reviewPending = 0;
    let publishWait = 0;
    let published = 0;
    for (const r of baseScopedRows) {
      if (classifyRequestGroup(r.status) === "drafting") drafting++;
      if (r.status === "QUEUED" || r.status === "GENERATING") generating++;
      if (r.status === "REVIEW_PENDING") reviewPending++;
      if (r.status === "PUBLISH_PENDING" || r.status === "PUBLISH_SCHEDULED") publishWait++;
      if (r.status === "PUBLISHED") published++;
    }
    return {
      all: baseScopedRows.length,
      drafting,
      generating,
      reviewPending,
      publishWait,
      published,
    };
  }, [baseScopedRows]);

  const filtered = useMemo(() => {
    let rows = baseScopedRows;
    if (groupTab === "generating") {
      rows = rows.filter((r) => r.status === "QUEUED" || r.status === "GENERATING");
    } else if (groupTab === "publish_wait") {
      rows = rows.filter((r) => r.status === "PUBLISH_PENDING" || r.status === "PUBLISH_SCHEDULED");
    } else if (groupTab !== "all") {
      rows = rows.filter((r) => classifyRequestGroup(r.status) === groupTab);
    }
    if (statusFilter !== "ALL") {
      rows = rows.filter((r) => r.status === statusFilter);
    }
    return sortRequestItems(rows, sortBy, sortDir);
  }, [baseScopedRows, groupTab, statusFilter, sortBy, sortDir]);

  const toggleColumnSort = (col: RequestSortKey) => {
    if (sortBy === col) {
      const nextDir: SortDirection = sortDir === "asc" ? "desc" : "asc";
      updateParams({ sort: col, dir: nextDir, page: "1" });
    } else {
      const nextDir = defaultSortDirectionFor(col);
      updateParams({ sort: col, dir: nextDir, page: "1" });
    }
  };

  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const renderSortIcon = (col: RequestSortKey) => {
    if (sortBy !== col) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp className="h-3.5 w-3.5 text-[#0F3D75]" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-[#0F3D75]" aria-hidden="true" />
    );
  };

  const sortSelectValue = sortBy === "latest" ? "latest" : `${sortBy}:${sortDir}`;

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const pageItems = filtered.slice(start, start + pageSize);

  const effectiveScopeKey = `${groupTab}|${statusFilter}|${deptFilter}|${debouncedQuery.trim()}|${sortBy}|${sortDir}|${safePage}|${pageSize}`;
  const selectedIds = useMemo(() => {
    if (selectionState.scopeKey !== effectiveScopeKey) return new Set<number>();
    const validIds = new Set(
      pageItems.filter((r) => canDeleteRequest(r, currentUser, policy)).map((r) => r.id),
    );
    return new Set(selectionState.ids.filter((id) => validIds.has(id)));
  }, [selectionState, effectiveScopeKey, pageItems, currentUser, policy]);

  const setSelectedIdsForScope = (next: Set<number>) => {
    setSelectionState({ scopeKey: effectiveScopeKey, ids: Array.from(next) });
  };

  const selectedItems = useMemo(
    () => pageItems.filter((r) => selectedIds.has(r.id)),
    [pageItems, selectedIds],
  );

  const canCreateRequest = hasRolePermission(currentUser?.role, "createRequest", policy);
  const canReviewVideo = hasRolePermission(currentUser?.role, "reviewVideo", policy);
  const canSelectAny = canCreateRequest;
  const deletableOnPage = pageItems.filter((r) => canDeleteRequest(r, currentUser, policy));
  const allDeletableSelected =
    deletableOnPage.length > 0 && deletableOnPage.every((r) => selectedIds.has(r.id));

  const hasFilters =
    groupTab !== "all" ||
    statusFilter !== "ALL" ||
    deptFilter !== "ALL" ||
    debouncedQuery.trim() !== "";

  const handleResetFilters = () => {
    setSearchInput("");
    setDebouncedQuery("");
    setLastCommittedUrlQuery("");
    updateParams({ group: null, status: null, dept: null, q: null, page: "1" });
  };

  // 목록 복제도 새 요청 스튜디오(?duplicate=)로 진입해 이탈 시 유령 DRAFT 생성 방지
  const handleDuplicate = (id: number) => {
    router.push(`/requests/new?duplicate=${id}`);
  };

  const handleCsvExport = () => {
    downloadCsv(
      "cnsu_requests.csv",
      [
        "ID",
        "제목",
        "학과/부서",
        "요청자",
        "상태",
        "길이(초)",
        "버전",
        "추정 비용(원)",
        "비용(USD)",
        "희망 배포일",
        "등록일시",
      ],
      filtered.map((r) => [
        r.id,
        r.title,
        r.dept,
        r.requesterName,
        REQUEST_STATUS_META[r.status]?.label ?? r.status,
        r.durationSec,
        `v${r.currentVersion}`,
        usdToKrwRounded(r.totalCostUsd),
        (Number(r.totalCostUsd) || 0).toFixed(2),
        r.desiredPublishDate,
        r.createdAt,
      ]),
    );
    showToast(`요청 목록 ${filtered.length}건을 CSV로 저장했습니다.`, { type: "success" });
  };

  const getActionLabel = (r: (typeof pageItems)[number]) => {
    if (canEditRequest(r, currentUser, policy)) {
      if (r.status === "DRAFT") return "이어서 편집";
      if (r.status === "PROPOSAL_READY") return "시안 선택";
      return "수정·재제출";
    }
    if (r.status === "REVIEW_PENDING" && canReviewVideo) {
      return "검수하기";
    }
    const route = getSmartRequestRoute(r, currentUser?.role, policy, currentUser?.id);
    if (route.endsWith("/progress")) {
      if (r.status === "QUEUED" || r.status === "GENERATING" || r.status === "FAILED") {
        return "진행 보기";
      }
      return "진행 내역";
    }
    return "결과 보기";
  };

  const quickChips = useMemo(() => {
    const items: {
      key: string;
      label: string;
      count: number;
      active: boolean;
      highlightAmber?: boolean;
      desc: string;
      onClick: () => void;
    }[] = [
      {
        key: "ALL",
        label: "전체",
        count: stageCounts.all,
        active: groupTab === "all" && statusFilter === "ALL",
        desc: "전체 요청 보기",
        onClick: () => updateParams({ group: null, status: null, page: "1" }),
      },
      {
        key: "DRAFTING",
        label: "작성·수정 중",
        count: stageCounts.drafting,
        active: groupTab === "drafting" && statusFilter === "ALL",
        desc: "임시저장 · 시안 선택 · 반려 항목",
        onClick: () => updateParams({ group: "drafting", status: null, page: "1" }),
      },
      {
        key: "GENERATING",
        label: "만드는 중",
        count: stageCounts.generating,
        active: groupTab === "generating" && statusFilter === "ALL",
        desc: "제작 대기열 · AI 생성 진행 중",
        onClick: () => updateParams({ group: "generating", status: null, page: "1" }),
      },
      {
        key: "REVIEW_PENDING",
        label: "검수 대기",
        count: stageCounts.reviewPending,
        active: statusFilter === "REVIEW_PENDING" && groupTab === "all",
        highlightAmber: canReviewVideo && stageCounts.reviewPending > 0,
        desc: "검수 승인 · 부분 수정 대기 항목",
        onClick: () => updateParams({ group: null, status: "REVIEW_PENDING", page: "1" }),
      },
      {
        key: "PUBLISH_WAIT",
        label: "배포 대기",
        count: stageCounts.publishWait,
        active: groupTab === "publish_wait" && statusFilter === "ALL",
        desc: "승인 완료 · 홈페이지 배포/예약 대기",
        onClick: () => updateParams({ group: "publish_wait", status: null, page: "1" }),
      },
      {
        key: "PUBLISHED",
        label: "배포 완료",
        count: stageCounts.published,
        active: statusFilter === "PUBLISHED" && groupTab === "all",
        desc: "홈페이지 공개 배포 완료 항목",
        onClick: () => updateParams({ group: null, status: "PUBLISHED", page: "1" }),
      },
    ];
    return items;
  }, [stageCounts, groupTab, statusFilter, canReviewVideo, updateParams]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b hairline pb-4">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">제작 현황</h1>
          <span className="tnum text-sm font-medium text-[#475569]">
            {hasFilters
              ? `조건 일치 ${filtered.length}건 / 전체 ${stageCounts.all}건`
              : `전체 ${stageCounts.all}건`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentUser?.role === "ADMIN" && (
            <Link
              href="/admin/settings?tab=schedules"
              className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#334155] hover:bg-[#EEF2F6] hover:text-[#0F172A] sm:h-10 sm:min-h-0"
            >
              <CalendarClock className="h-4 w-4 text-[#0F3D75]" aria-hidden="true" />
              <span>일정 · 초안 예약 ({triggers.length})</span>
            </Link>
          )}
          <button
            type="button"
            onClick={handleCsvExport}
            disabled={filtered.length === 0}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border hairline-strong bg-white px-3.5 text-sm font-semibold text-[#111827] hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-45 sm:h-10 sm:min-h-0"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            엑셀(CSV) 내려받기
          </button>
        </div>
      </div>

      <div className="space-y-4">
        {/* Unified 1-Row Quick Stage Filter Chips (모든 역할·홈 KPI 1:1 매칭) */}
        <div
          role="group"
          aria-label="진행 단계별 빠른 분류"
          className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border hairline bg-[#F8FAFC] p-1.5"
        >
          <div className="flex min-w-0 max-w-full flex-1 flex-wrap items-center gap-1">
            {quickChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                aria-pressed={chip.active}
                title={chip.desc}
                onClick={chip.onClick}
                className={`tnum inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[0.8125rem] font-semibold transition sm:h-9 sm:min-h-0 ${
                  chip.active
                    ? "bg-[#0F3D75] text-white shadow-2xs"
                    : chip.highlightAmber
                      ? "bg-amber-50 text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100/80"
                      : "bg-transparent text-[#334155] hover:bg-white hover:text-[#0F172A]"
                }`}
              >
                <span>{chip.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-xs font-bold ${
                    chip.active
                      ? "bg-white/20 text-white"
                      : chip.highlightAmber
                        ? "bg-amber-200/80 text-amber-950"
                        : "bg-slate-200/80 text-[#475569]"
                  }`}
                >
                  {chip.count}
                </span>
              </button>
            ))}
          </div>
          <span className="hidden px-2 text-xs text-[#475569] 2xl:inline">
            {statusFilter === "REVIEW_PENDING"
              ? "검수 대기 항목을 눌러 영상 확인·자막 수정·승인을 진행할 수 있습니다."
              : groupTab === "drafting"
                ? "임시저장·시안·반려 항목을 누르면 제작 스튜디오로 이동합니다."
                : groupTab === "generating"
                  ? "제작 대기열 및 영상 생성이 진행 중인 항목입니다."
                  : groupTab === "publish_wait"
                    ? "승인 완료 후 홈페이지 배포 또는 예약을 기다리는 항목입니다."
                    : "표 제목·상태·비용·희망 배포일 헤더를 눌러 바로 정렬할 수 있습니다."}
          </span>
        </div>

        {/* Toolbar (모바일에서는 검색 + 필터 버튼 1줄로 압축해 첫 카드를 바로 노출) */}
        <div className="space-y-2.5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex w-full flex-1 flex-wrap items-center gap-2 md:w-auto">
              <div className="relative flex-1 sm:max-w-xs md:w-60 md:flex-none">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#475569]"
                />
                <label htmlFor="req-search" className="sr-only">
                  제목, 학과, 요청자 검색
                </label>
                <input
                  id="req-search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="제목 · 학과 · 요청자 검색"
                  className="h-11 w-full rounded-lg border hairline-strong bg-white pr-11 pl-9 text-sm focus:border-[#0F3D75] sm:h-10 sm:pr-8"
                />
                {searchInput && (
                  <button
                    type="button"
                    aria-label="검색어 지우기"
                    onClick={() => {
                      setSearchInput("");
                      setDebouncedQuery("");
                      setLastCommittedUrlQuery("");
                      updateParams({ q: null, page: "1" });
                    }}
                    className="absolute top-1/2 right-0 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[#475569] hover:bg-[#EEF2F6] hover:text-[#0F172A] sm:right-1.5 sm:h-7 sm:w-7"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Mobile Filter Toggle */}
              <button
                type="button"
                aria-expanded={mobileFiltersOpen}
                onClick={() => setMobileFiltersOpen((v) => !v)}
                className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#0F172A] md:hidden"
              >
                <span>필터 · 정렬</span>
                {hasFilters && (
                  <span className="h-2 w-2 rounded-full bg-[#0F3D75]" aria-hidden="true" />
                )}
              </button>

              {/* Desktop Inline Filters (and Mobile Expanded Filters) */}
              <div
                className={`${
                  mobileFiltersOpen ? "grid grid-cols-2" : "hidden"
                } w-full gap-2 md:flex md:w-auto md:flex-wrap md:items-center`}
              >
                {visibleDeptOptions.length > 0 && (
                  <Select
                    aria-label="학과 필터"
                    value={deptFilter}
                    onChange={(e) => updateParams({ dept: e.target.value, page: "1" })}
                    wrapperClassName="w-full md:w-40"
                  >
                    <option value="ALL">전체 학과</option>
                    {visibleDeptOptions.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </Select>
                )}

                <Select
                  aria-label="상태 필터"
                  value={statusFilter}
                  onChange={(e) => updateParams({ status: e.target.value, group: null, page: "1" })}
                  wrapperClassName="w-full md:w-36"
                >
                  <option value="ALL">전체 상태</option>
                  {ALL_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {REQUEST_STATUS_META[st].label}
                    </option>
                  ))}
                </Select>

                <Select
                  aria-label="정렬 기준"
                  value={sortSelectValue}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "latest") {
                      updateParams({ sort: null, dir: null, page: "1" });
                    } else {
                      const [nextSort, nextDir] = val.split(":");
                      updateParams({
                        sort: nextSort || null,
                        dir: nextDir || null,
                        page: "1",
                      });
                    }
                  }}
                  wrapperClassName="w-full md:w-40"
                >
                  <option value="latest">최신순</option>
                  <option value="date:asc">배포 예정일 빠른순</option>
                  <option value="date:desc">배포 예정일 늦은순</option>
                  <option value="cost:desc">비용 높은순</option>
                  <option value="cost:asc">비용 낮은순</option>
                  <option value="status:asc">상태 단계순</option>
                  <option value="status:desc">상태 역순</option>
                  <option value="title:asc">제목 가나다순</option>
                  <option value="title:desc">제목 역순</option>
                </Select>
              </div>
            </div>

            <div className="hidden items-center gap-3 md:flex">
              <span className="tnum whitespace-nowrap text-[0.8125rem] text-[#475569]">
                {filtered.length > 0
                  ? `표시 ${filtered.length}건 중 ${start + 1}–${Math.min(start + pageSize, filtered.length)}`
                  : "0건"}
              </span>
              <Select
                aria-label="페이지당 보기 개수"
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
        </div>

        {/* Active Filter Chips */}
        {hasFilters && (
          <div className="flex flex-wrap items-center gap-2 text-[0.8125rem]">
            {groupTab !== "all" && (
              <span className="inline-flex items-center gap-1 rounded-lg border hairline-strong bg-white py-0.5 pr-1 pl-3 font-medium">
                <span>
                  분류:{" "}
                  {groupTab === "drafting"
                    ? "작성·수정 중"
                    : groupTab === "generating"
                      ? "만드는 중"
                      : groupTab === "publish_wait"
                        ? "배포 대기"
                        : "제작 · 검수 · 배포"}
                </span>
                <button
                  type="button"
                  aria-label="분류 필터 해제"
                  onClick={() => updateParams({ group: null, page: "1" })}
                  className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded text-[#475569] hover:bg-[#EEF2F6] hover:text-[#0F172A] sm:h-6 sm:w-6"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </span>
            )}
            {deptFilter !== "ALL" && (
              <span className="inline-flex items-center gap-1 rounded-lg border hairline-strong bg-white py-0.5 pr-1 pl-3 font-medium">
                <span>학과: {deptFilter}</span>
                <button
                  type="button"
                  aria-label="학과 필터 해제"
                  onClick={() => updateParams({ dept: null, page: "1" })}
                  className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded text-[#475569] hover:bg-[#EEF2F6] hover:text-[#111827] sm:h-6 sm:w-6"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </span>
            )}
            {statusFilter !== "ALL" && (
              <span className="inline-flex items-center gap-1 rounded-lg border hairline-strong bg-white py-0.5 pr-1 pl-3 font-medium">
                <span>상태: {REQUEST_STATUS_META[statusFilter].label}</span>
                <button
                  type="button"
                  aria-label="상태 필터 해제"
                  onClick={() => updateParams({ status: null, page: "1" })}
                  className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded text-[#475569] hover:bg-[#EEF2F6] hover:text-[#111827] sm:h-6 sm:w-6"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </span>
            )}
            {debouncedQuery.trim() && (
              <span className="inline-flex items-center gap-1 rounded-lg border hairline-strong bg-white py-0.5 pr-1 pl-3 font-medium">
                <span>검색: {debouncedQuery}</span>
                <button
                  type="button"
                  aria-label="검색 필터 해제"
                  onClick={() => {
                    setSearchInput("");
                    setDebouncedQuery("");
                    setLastCommittedUrlQuery("");
                    updateParams({ q: null, page: "1" });
                  }}
                  className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded text-[#475569] hover:bg-[#EEF2F6] hover:text-[#111827] sm:h-6 sm:w-6"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </span>
            )}
            <button
              type="button"
              onClick={handleResetFilters}
              className="ml-1 inline-flex min-h-11 cursor-pointer items-center px-2 font-semibold text-[#0F3D75] hover:underline sm:min-h-0 sm:px-0"
            >
              전체 초기화
            </button>
          </div>
        )}

        {/* Bulk Action Bar */}
        {canSelectAny && selectedIds.size > 0 && (
          <div
            data-surface="dark"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0F3D75] px-5 py-3 text-sm text-white shadow-sm"
          >
            <span className="tnum font-semibold">{selectedIds.size}건 선택됨</span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setBulkDeleteTargets(selectedItems)}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-white/15 px-3.5 text-[0.8125rem] font-semibold hover:bg-white/25 sm:h-9 sm:min-h-0"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                선택 삭제
              </button>
              <button
                type="button"
                onClick={() => setSelectedIdsForScope(new Set())}
                className="min-h-11 cursor-pointer rounded-lg px-3 text-[0.8125rem] hover:bg-white/15 sm:h-9 sm:min-h-0 sm:px-2.5"
              >
                해제
              </button>
            </div>
          </div>
        )}

        {/* Mobile Responsive Card List (< md) */}
        <div className="space-y-3 md:hidden">
          {canSelectAny && deletableOnPage.length > 0 && (
            <label className="surface-inset flex min-h-[44px] cursor-pointer items-center justify-between px-4 py-2 text-xs font-semibold text-[#334155]">
              <span className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  aria-label="삭제 가능한 항목 전체 선택"
                  checked={allDeletableSelected}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedIdsForScope(new Set(deletableOnPage.map((r) => r.id)));
                    } else {
                      setSelectedIdsForScope(new Set());
                    }
                  }}
                  className="h-4 w-4 accent-[#0F3D75]"
                />
                삭제 가능 항목 전체 선택 ({deletableOnPage.length}건)
              </span>
              {selectedIds.size > 0 && (
                <span className="tnum text-[#0F3D75]">{selectedIds.size}건 선택</span>
              )}
            </label>
          )}

          {pageItems.length === 0 ? (
            <div className="surface-panel p-10 text-center text-sm text-[#475569]">
              조건에 맞는 요청이 없습니다.
            </div>
          ) : (
            pageItems.map((r) => {
              const deletable = canDeleteRequest(r, currentUser, policy);
              return (
                <div key={r.id} className="surface-panel space-y-2.5 p-3.5 sm:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {canSelectAny && (
                        <label className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center">
                          <input
                            type="checkbox"
                            aria-label={`${r.title} 선택`}
                            disabled={!deletable}
                            checked={selectedIds.has(r.id)}
                            onChange={(e) => {
                              const next = new Set(selectedIds);
                              if (e.target.checked) next.add(r.id);
                              else next.delete(r.id);
                              setSelectedIdsForScope(next);
                            }}
                            className="h-4 w-4 accent-[#0F3D75] disabled:cursor-not-allowed disabled:opacity-35"
                          />
                        </label>
                      )}
                      <span className="tnum text-xs font-semibold text-[#64748B]">#{r.id}</span>
                    </div>
                    <StatusBadge status={r.status} />
                  </div>

                  <Link
                    href={getSmartRequestRoute(r, currentUser?.role, policy, currentUser?.id)}
                    className="flex min-w-0 items-start gap-3"
                  >
                    <div className="w-16 shrink-0 overflow-hidden rounded">
                      <VideoThumbnail
                        seed={r.id}
                        baseColor={r.thumbColor}
                        imageUrl={r.thumbImageUrl}
                        durationSec={r.durationSec}
                        aspectRatio={r.aspectRatio}
                        compact
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 break-words text-sm font-bold leading-snug text-[#111827]">
                        {r.title}
                      </div>
                      <div className="mt-1 truncate text-xs text-[#475569]">
                        {r.dept} · {r.requesterName}
                      </div>
                    </div>
                  </Link>

                  <div className="tnum flex flex-wrap items-center justify-between gap-2 border-t hairline pt-2.5 text-xs text-[#475569]">
                    <span>
                      {formatDurationTimecode(r.durationSec)} · {r.aspectRatio ?? "16:9"} · v
                      {r.currentVersion} ·{" "}
                      {r.totalCostUsd <= 0 ? (
                        <span className="font-medium text-[#475569]">미산정</span>
                      ) : (
                        <>
                          <strong className="text-[#111827]">
                            {formatKrwApprox(r.totalCostUsd)}
                          </strong>{" "}
                          <span className="text-[#475569]">({formatUsd(r.totalCostUsd)})</span>
                        </>
                      )}
                    </span>
                    <div className="flex items-center gap-3">
                      <Link
                        href={getSmartRequestRoute(r, currentUser?.role, policy, currentUser?.id)}
                        aria-label={`${r.title} ${getActionLabel(r)}`}
                        className="inline-flex min-h-[44px] items-center font-semibold text-[#0F3D75] sm:min-h-[32px]"
                      >
                        {getActionLabel(r)}
                      </Link>
                      {canCreateRequest && (
                        <button
                          type="button"
                          aria-label={`${r.title} 복제`}
                          onClick={() => handleDuplicate(r.id)}
                          className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 font-semibold text-[#475569] hover:text-[#111827] sm:min-h-[32px]"
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          복제
                        </button>
                      )}
                      {r.status === "QUEUED" &&
                        canCreateRequest &&
                        (currentUser?.role === "ADMIN" || r.requesterId === currentUser?.id) && (
                          <button
                            type="button"
                            disabled={cancelingIds.has(r.id)}
                            aria-label={`${r.title} 대기 취소`}
                            onClick={() => void handleCancelQueued(r.id)}
                            className="inline-flex min-h-[44px] cursor-pointer items-center font-semibold text-[#C81E1E] disabled:opacity-45 sm:min-h-[32px]"
                          >
                            {cancelingIds.has(r.id) ? "취소 중…" : "취소"}
                          </button>
                        )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Data Table (>= md) */}
        <div className="surface-panel hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">영상 제작 요청 목록</caption>
            <thead>
              <tr className="border-b hairline bg-[#F8FAFC] text-[0.8125rem] text-[#475569]">
                {canSelectAny && (
                  <th scope="col" className="w-12 px-3 py-3">
                    <label className="inline-flex min-h-[28px] min-w-[28px] cursor-pointer items-center justify-center">
                      <input
                        type="checkbox"
                        aria-label="삭제 가능한 항목 전체 선택"
                        checked={allDeletableSelected}
                        disabled={deletableOnPage.length === 0}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIdsForScope(new Set(deletableOnPage.map((r) => r.id)));
                          } else {
                            setSelectedIdsForScope(new Set());
                          }
                        }}
                        className="h-4 w-4 accent-[#0F3D75]"
                      />
                    </label>
                  </th>
                )}
                <th
                  scope="col"
                  aria-sort={
                    sortBy === "title" ? (sortDir === "asc" ? "ascending" : "descending") : "none"
                  }
                  className="px-4 py-3 font-medium"
                >
                  <button
                    type="button"
                    onClick={() => toggleColumnSort("title")}
                    className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 hover:bg-[#E2E8F0]/60 hover:text-[#0F172A]"
                  >
                    <span>제목</span>
                    {renderSortIcon("title")}
                  </button>
                </th>
                <th scope="col" className="whitespace-nowrap px-4 py-3.5 font-medium">
                  학과 · 요청자
                </th>
                <th
                  scope="col"
                  aria-sort={
                    sortBy === "status" ? (sortDir === "asc" ? "ascending" : "descending") : "none"
                  }
                  className="whitespace-nowrap px-4 py-3 font-medium"
                >
                  <button
                    type="button"
                    onClick={() => toggleColumnSort("status")}
                    className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 hover:bg-[#E2E8F0]/60 hover:text-[#0F172A]"
                  >
                    <span>상태</span>
                    {renderSortIcon("status")}
                  </button>
                </th>
                <th
                  scope="col"
                  aria-sort={
                    sortBy === "cost" ? (sortDir === "asc" ? "ascending" : "descending") : "none"
                  }
                  className="hidden whitespace-nowrap px-4 py-3 text-right font-medium lg:table-cell"
                >
                  <button
                    type="button"
                    onClick={() => toggleColumnSort("cost")}
                    className="inline-flex cursor-pointer items-center justify-end gap-1 rounded px-1 py-0.5 hover:bg-[#E2E8F0]/60 hover:text-[#0F172A]"
                  >
                    <span>예상 비용</span>
                    {renderSortIcon("cost")}
                  </button>
                </th>
                <th
                  scope="col"
                  aria-sort={
                    sortBy === "date" ? (sortDir === "asc" ? "ascending" : "descending") : "none"
                  }
                  className="hidden whitespace-nowrap px-4 py-3 text-right font-medium xl:table-cell"
                >
                  <button
                    type="button"
                    onClick={() => toggleColumnSort("date")}
                    className="inline-flex cursor-pointer items-center justify-end gap-1 rounded px-1 py-0.5 hover:bg-[#E2E8F0]/60 hover:text-[#0F172A]"
                  >
                    <span>희망 배포일</span>
                    {renderSortIcon("date")}
                  </button>
                </th>
                <th
                  scope="col"
                  className="sticky-action-col whitespace-nowrap bg-[#F8FAFC] px-4 py-3.5 text-right font-medium"
                >
                  작업
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {pageItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={canSelectAny ? 7 : 6}
                    className="p-12 text-center text-sm text-[#475569]"
                  >
                    조건에 맞는 요청이 없습니다.
                  </td>
                </tr>
              ) : (
                pageItems.map((r) => {
                  const deletable = canDeleteRequest(r, currentUser, policy);
                  const costPending = r.totalCostUsd <= 0;
                  return (
                    <tr key={r.id} className="group transition hover:bg-[#F8FAFC]">
                      {canSelectAny && (
                        <td className="px-3 py-3">
                          <label className="inline-flex min-h-[28px] min-w-[28px] cursor-pointer items-center justify-center">
                            <input
                              type="checkbox"
                              aria-label={`${r.title} 선택`}
                              disabled={!deletable}
                              title={
                                deletable
                                  ? "선택"
                                  : "제작 중·배포 완료·권한 없는 요청은 삭제할 수 없습니다."
                              }
                              checked={selectedIds.has(r.id)}
                              onChange={(e) => {
                                const next = new Set(selectedIds);
                                if (e.target.checked) next.add(r.id);
                                else next.delete(r.id);
                                setSelectedIdsForScope(next);
                              }}
                              className="h-4 w-4 accent-[#0F3D75] disabled:cursor-not-allowed disabled:opacity-35"
                            />
                          </label>
                        </td>
                      )}
                      <td className="min-w-[280px] px-4 py-3.5">
                        <Link
                          href={getSmartRequestRoute(r, currentUser?.role, policy, currentUser?.id)}
                          className="inline-flex items-center gap-3 font-semibold text-[#0F172A] hover:text-[#0F3D75]"
                        >
                          <div className="w-16 shrink-0 overflow-hidden rounded">
                            <VideoThumbnail
                              seed={r.id}
                              baseColor={r.thumbColor}
                              imageUrl={r.thumbImageUrl}
                              durationSec={r.durationSec}
                              aspectRatio={r.aspectRatio}
                              compact
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-start gap-1.5">
                              <span className="tnum shrink-0 pt-0.5 text-xs font-bold text-[#64748B]">
                                #{r.id}
                              </span>
                              <span className="line-clamp-2 leading-snug hover:underline">
                                {r.title}
                              </span>
                            </div>
                            <div className="tnum mt-0.5 text-xs font-normal text-[#475569]">
                              {r.durationSec}초 · {r.aspectRatio === "9:16" ? "세로형" : "가로형"} ·{" "}
                              {r.currentVersion}차본
                            </div>
                          </div>
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-[0.8125rem] text-[#475569]">
                        {r.dept} · {r.requesterName}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="tnum hidden whitespace-nowrap px-4 py-3.5 text-right lg:table-cell">
                        {costPending ? (
                          <span
                            title="영상 생성 전 (비용 미발생)"
                            className="text-xs font-medium text-[#475569]"
                          >
                            <span aria-hidden="true">—</span>
                            <span className="sr-only">미산정</span>
                          </span>
                        ) : (
                          <div className="font-semibold text-[#0F172A]">
                            {formatKrwApprox(r.totalCostUsd)}
                          </div>
                        )}
                      </td>
                      <td className="tnum hidden whitespace-nowrap px-4 py-3.5 text-right text-[0.8125rem] text-[#475569] xl:table-cell">
                        {r.desiredPublishDate}
                      </td>
                      <td className="sticky-action-col whitespace-nowrap bg-white px-4 py-3.5 text-right text-[0.8125rem] group-hover:bg-[#F8FAFC]">
                        <div className="inline-flex items-center gap-2.5">
                          <Link
                            href={getSmartRequestRoute(r, currentUser?.role, policy, currentUser?.id)}
                            aria-label={`${r.title} ${getActionLabel(r)}`}
                            className="inline-flex h-8 items-center rounded-md px-2 font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/8 hover:underline"
                          >
                            {getActionLabel(r)}
                          </Link>
                          {canCreateRequest && (
                            <button
                              type="button"
                              aria-label={`${r.title} 복제`}
                              onClick={() => handleDuplicate(r.id)}
                              title="이 요청을 복사해 새 초안으로 열기"
                              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 font-medium text-[#475569] hover:bg-[#EEF2F6] hover:text-[#0F172A]"
                            >
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              복제
                            </button>
                          )}
                          {r.status === "QUEUED" &&
                            canCreateRequest &&
                            (currentUser?.role === "ADMIN" || r.requesterId === currentUser?.id) && (
                              <button
                                type="button"
                                disabled={cancelingIds.has(r.id)}
                                aria-label={`${r.title} 대기 취소`}
                                onClick={() => void handleCancelQueued(r.id)}
                                className="inline-flex h-8 cursor-pointer items-center rounded-md px-2 font-medium text-[#C81E1E] hover:bg-red-50 disabled:opacity-45"
                              >
                                {cancelingIds.has(r.id) ? "취소 중…" : "취소"}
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
          <nav
            aria-label="요청 목록 페이지 이동"
            className="tnum flex flex-wrap items-center justify-center gap-1.5 pt-2 text-[0.8125rem]"
          >
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => updateParams({ page: String(safePage - 1) })}
              className="min-h-11 cursor-pointer rounded-lg border hairline-strong bg-white px-3.5 font-medium hover:bg-[#F8FAFC] disabled:opacity-45 sm:h-9 sm:min-h-0"
            >
              이전
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
              <button
                key={p}
                type="button"
                aria-label={`${p}페이지`}
                aria-current={p === safePage ? "page" : undefined}
                onClick={() => updateParams({ page: String(p) })}
                className={`min-h-11 min-w-11 cursor-pointer rounded-lg border px-3 font-semibold sm:h-9 sm:min-h-0 sm:min-w-9 ${
                  p === safePage
                    ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                    : "hairline-strong bg-white text-[#111827] hover:bg-[#F8FAFC]"
                }`}
              >
                {p}
              </button>
            ))}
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

      {/* Bulk Delete Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(bulkDeleteTargets && bulkDeleteTargets.length > 0)}
        onClose={() => setBulkDeleteTargets(null)}
        returnFocusSelector="#req-search"
        title={`선택한 요청 ${bulkDeleteTargets?.length ?? 0}건을 삭제하시겠습니까?`}
        message={
          <div className="space-y-3">
            <p>
              {isMockMode
                ? "삭제된 요청은 목록에서 제거되며, 삭제 직후 상단 알림에서 '되돌리기'를 누를 수 있습니다."
                : "삭제된 요청은 복구할 수 없습니다. 삭제할 항목을 다시 한번 확인해 주세요."}
            </p>
            {bulkDeleteTargets && bulkDeleteTargets.length > 0 && (
              <ul className="surface-inset max-h-36 space-y-1 overflow-y-auto px-3.5 py-2.5 text-xs text-[#111827]">
                {bulkDeleteTargets.slice(0, 5).map((item) => (
                  <li key={item.id} className="truncate font-medium">
                    · [{item.dept}] {item.title}
                  </li>
                ))}
                {bulkDeleteTargets.length > 5 && (
                  <li className="text-[#475569]">외 {bulkDeleteTargets.length - 5}건</li>
                )}
              </ul>
            )}
          </div>
        }
        confirmLabel="삭제"
        danger
        onConfirm={async () => {
          const targets = bulkDeleteTargets ?? [];
          if (targets.length === 0) {
            setBulkDeleteTargets(null);
            return;
          }
          const ok = await deleteRequestsBulk(targets.map((item) => item.id));
          if (ok) {
            setSelectedIdsForScope(new Set());
            setBulkDeleteTargets(null);
          }
        }}
      />
    </div>
  );
}

export default function RequestsAndTriggersPage() {
  return (
    <Suspense
      fallback={
        <div role="status" aria-busy="true" className="space-y-4">
          <span className="sr-only">제작 현황 화면을 불러오는 중입니다.</span>
          <div className="h-10 w-64 animate-pulse rounded-lg bg-white/80" />
          <div className="h-96 animate-pulse rounded-xl bg-white/80" />
        </div>
      }
    >
      <RequestsPageInner />
    </Suspense>
  );
}
