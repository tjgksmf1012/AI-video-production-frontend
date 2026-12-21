"use client";

import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Copy,
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { getSmartRequestRoute } from "@/components/layout/command-palette";
import { StatusBadge } from "@/components/requests/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { VideoThumbnail } from "@/components/ui/video-thumbnail";
import { canDeleteRequest, canEditRequest, canViewRequest, useAppStore } from "@/lib/mock-store";
import { downloadCsv } from "@/lib/utils/csv";
import {
  formatDurationTimecode,
  formatKrwApprox,
  formatUsd,
  getTodayKstStr,
  subtractDays,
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
  TTS_VOICES,
  type AutoTrigger,
  type RequestStatus,
  type VideoDurationSec,
} from "@/types/domain";

const ALL_STATUSES = Object.keys(REQUEST_STATUS_META) as RequestStatus[];
const TRIGGER_TOPIC_PRESETS = [
  "원서접수 일정 안내",
  "학과·실습실 소개",
  "면접 장소·전형 안내",
  "캠퍼스·기숙사 이용방법",
] as const;

function RequestsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    currentUser,
    isMockMode,
    requests,
    schedules,
    triggers,
    policy,
    refreshServerData,
    deleteRequestsBulk,
    cancelRequest,
    toggleTrigger,
    addTrigger,
    updateTrigger,
    deleteTrigger,
    showToast,
  } = useAppStore();

  const currentUserId = currentUser?.id;
  const mustChangePw = currentUser?.mustChangePassword;
  useEffect(() => {
    if (isMockMode || !currentUserId || mustChangePw) return;
    void refreshServerData();
  }, [isMockMode, currentUserId, mustChangePw, refreshServerData]);

  const activeTab =
    searchParams.get("tab") === "triggers" && currentUser?.role === "ADMIN" ? "triggers" : "list";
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

  const listTabRef = useRef<HTMLButtonElement>(null);
  const triggersTabRef = useRef<HTMLButtonElement>(null);

  // 250ms 디바운스 로컬 검색 입력 + 외부 GNB 내비게이션(urlQuery 변경) 동기화
  // 자신이 디바운스로 반영한 URL 변경은 입력칸(끝 공백·추가 입력)을 덮어쓰지 않음 (v2.24)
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
  const [togglingTriggerIds, setTogglingTriggerIds] = useState<Set<number>>(() => new Set());
  const cancelingIdsRef = useRef<Set<number>>(new Set());
  const togglingTriggerIdsRef = useRef<Set<number>>(new Set());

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

  const handleToggleTrigger = async (id: number) => {
    if (togglingTriggerIdsRef.current.has(id)) return;
    togglingTriggerIdsRef.current.add(id);
    setTogglingTriggerIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    try {
      await toggleTrigger(id);
    } finally {
      togglingTriggerIdsRef.current.delete(id);
      setTogglingTriggerIds((prev) => {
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

  // Trigger Add / Edit / Delete modal states
  const [triggerModalOpen, setTriggerModalOpen] = useState(false);
  const [editingTriggerId, setEditingTriggerId] = useState<number | null>(null);
  const [trigName, setTrigName] = useState("");
  const [trigScheduleId, setTrigScheduleId] = useState<number>(schedules[0]?.id ?? 0);
  const [trigOffsetText, setTrigOffsetText] = useState<string>("7");
  const [trigDur, setTrigDur] = useState<VideoDurationSec>(20);
  const [trigVoice, setTrigVoice] = useState<string>("ko_female_bright");
  const [trigError, setTrigError] = useState<string | null>(null);
  const [trigSubmitting, setTrigSubmitting] = useState(false);
  const trigSubmittingRef = useRef(false);
  const [pendingDeleteTrigger, setPendingDeleteTrigger] = useState<AutoTrigger | null>(null);

  const trimmedOffset = trigOffsetText.trim();
  const parsedTrigOffset = /^\d+$/.test(trimmedOffset) ? Number(trimmedOffset) : Number.NaN;
  const isTrigOffsetInvalid =
    !Number.isInteger(parsedTrigOffset) || parsedTrigOffset < 0 || parsedTrigOffset > 90;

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

  const groupCounts = useMemo(() => {
    let drafting = 0;
    let production = 0;
    for (const r of baseScopedRows) {
      if (classifyRequestGroup(r.status) === "drafting") drafting++;
      else production++;
    }
    return { all: baseScopedRows.length, drafting, production };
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

  const sortSelectValue =
    sortBy === "latest"
      ? "latest"
      : `${sortBy}:${sortDir}`;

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

  const openNewTriggerModal = () => {
    if (schedules.length === 0) {
      showToast("먼저 '시스템 설정 > 입시 일정'에서 기준 입시 일정을 등록해 주세요.", {
        type: "warning",
      });
      return;
    }
    const today = getTodayKstStr();
    const upcomingForD7 = schedules.find((s) => {
      const runDate = subtractDays(s.baseDate, 7);
      return runDate !== "-" && runDate >= today;
    });
    const upcomingAny = schedules.find((s) => s.baseDate >= today);
    const defaultSched = upcomingForD7 ?? upcomingAny ?? schedules[0];
    setEditingTriggerId(null);
    setTrigName("");
    setTrigScheduleId(defaultSched.id);
    setTrigOffsetText(upcomingForD7 ? "7" : upcomingAny ? "0" : "7");
    setTrigDur(20);
    setTrigVoice("ko_female_bright");
    setTrigError(null);
    setTriggerModalOpen(true);
  };

  const openEditTriggerModal = (t: AutoTrigger) => {
    setEditingTriggerId(t.id);
    setTrigName(t.name);
    const hasSchedule = schedules.some((s) => s.id === t.scheduleId);
    const today = getTodayKstStr();
    const fallbackSched = schedules.find((s) => s.baseDate >= today) ?? schedules[0];
    setTrigScheduleId(hasSchedule ? t.scheduleId : (fallbackSched?.id ?? 0));
    setTrigOffsetText(String(t.offsetDays));
    setTrigDur(t.durationSec);
    setTrigVoice(t.ttsVoice);
    setTrigError(
      hasSchedule
        ? null
        : "기존에 연결된 입시 일정이 삭제되었습니다. 새 기준 입시 일정을 확인해 주세요.",
    );
    setTriggerModalOpen(true);
  };

  const handleSaveTrigger = async (e: FormEvent) => {
    e.preventDefault();
    if (trigSubmittingRef.current || trigSubmitting) return;
    if (!trigName.trim()) {
      setTrigError("일정 알림명을 입력해 주세요.");
      document.getElementById("trig-name")?.focus();
      return;
    }
    if (!schedules.some((s) => s.id === trigScheduleId)) {
      setTrigError("기준 입시 일정을 선택해 주세요.");
      document.getElementById("trig-schedule")?.focus();
      return;
    }
    if (isTrigOffsetInvalid) {
      setTrigError(null);
      document.getElementById("trig-offset")?.focus();
      return;
    }
    if (isComputedRunDatePast) {
      setTrigError("예정 생성일이 오늘 이전입니다. 기준 입시일정 또는 며칠 전 값을 조정해 주세요.");
      document.getElementById("trig-offset")?.focus();
      return;
    }
    trigSubmittingRef.current = true;
    setTrigSubmitting(true);
    try {
      const payload = {
        name: trigName.trim(),
        scheduleId: trigScheduleId,
        offsetDays: parsedTrigOffset,
        durationSec: trigDur,
        ttsVoice: trigVoice,
        active: editingTriggerId
          ? (triggers.find((x) => x.id === editingTriggerId)?.active ?? true)
          : true,
      };
      const ok = editingTriggerId
        ? await updateTrigger(editingTriggerId, payload)
        : await addTrigger(payload);
      if (ok) {
        setTrigError(null);
        setTriggerModalOpen(false);
      }
    } finally {
      trigSubmittingRef.current = false;
      setTrigSubmitting(false);
    }
  };

  const selectedSchedule = schedules.find((s) => s.id === trigScheduleId);
  const computedTriggerRunDate =
    selectedSchedule && !isTrigOffsetInvalid
      ? subtractDays(selectedSchedule.baseDate, parsedTrigOffset)
      : null;
  const isComputedRunDatePast =
    Boolean(computedTriggerRunDate) &&
    computedTriggerRunDate !== "-" &&
    computedTriggerRunDate! < getTodayKstStr();

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (currentUser?.role !== "ADMIN") return;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "Home" || e.key === "End") {
      e.preventDefault();
      const nextTab =
        e.key === "Home"
          ? "list"
          : e.key === "End"
            ? "triggers"
            : activeTab === "list"
              ? "triggers"
              : "list";
      updateParams({ tab: nextTab, page: null });
      (nextTab === "list" ? listTabRef : triggersTabRef).current?.focus();
    }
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
    if (r.status === "QUEUED" || r.status === "GENERATING" || r.status === "FAILED") {
      return "진행 보기";
    }
    return "결과 보기";
  };

  return (
    <div className="space-y-6">
      {/* Header & KWCAG Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b hairline pb-4">
        <div className="flex flex-wrap items-center gap-5 sm:gap-6">
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">제작 현황</h1>
          <div
            role="tablist"
            aria-label="제작 현황 보기 전환"
            className="flex items-center gap-4 text-sm font-medium"
          >
            <button
              ref={listTabRef}
              id="tab-requests-list"
              type="button"
              role="tab"
              aria-selected={activeTab === "list"}
              aria-controls="panel-requests-list"
              tabIndex={activeTab === "list" ? 0 : -1}
              onKeyDown={handleTabKeyDown}
              onClick={() => updateParams({ tab: "list", page: null })}
              className={`inline-flex min-h-[44px] cursor-pointer items-center whitespace-nowrap pb-1 sm:min-h-0 ${
                activeTab === "list"
                  ? "border-b-2 border-[#0F3D75] font-semibold text-[#0F3D75]"
                  : "text-[#475569] hover:text-[#0F172A]"
              }`}
            >
              요청 목록 ({filtered.length})
            </button>
            {currentUser?.role === "ADMIN" && (
              <button
                ref={triggersTabRef}
                id="tab-requests-triggers"
                type="button"
                role="tab"
                aria-selected={activeTab === "triggers"}
                aria-controls="panel-requests-triggers"
                tabIndex={activeTab === "triggers" ? 0 : -1}
                onKeyDown={handleTabKeyDown}
                onClick={() => updateParams({ tab: "triggers", page: null })}
                className={`inline-flex min-h-[44px] cursor-pointer items-center whitespace-nowrap pb-1 sm:min-h-0 ${
                  activeTab === "triggers"
                    ? "border-b-2 border-[#0F3D75] font-semibold text-[#0F3D75]"
                    : "text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                일정 알림 · 초안 예약 ({triggers.length})
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {activeTab === "list" && (
            <button
              type="button"
              onClick={handleCsvExport}
              disabled={filtered.length === 0}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border hairline-strong bg-white px-3.5 text-sm font-semibold text-[#111827] hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-45 sm:h-10 sm:min-h-0"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              엑셀(CSV) 내려받기
            </button>
          )}
          {activeTab === "triggers" && (
            <button
              id="add-trigger-btn"
              type="button"
              onClick={openNewTriggerModal}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F3D75] px-4 text-sm font-semibold text-white hover:bg-[#0A2E5C] sm:h-10 sm:min-h-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              일정 알림 추가
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: REQUESTS LIST */}
      {activeTab === "list" && (
        <div
          id="panel-requests-list"
          role="tabpanel"
          aria-labelledby="tab-requests-list"
          className="space-y-4"
        >
          {/* Quick Stage Group Tabs (검수자는 검수대기·배포대기·배포완료 1클릭 칩 제공) */}
          <div
            role="group"
            aria-label="작업 성격별 빠른 분류"
            className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border hairline bg-[#F8FAFC] p-1.5"
          >
            <div className="flex min-w-0 max-w-full flex-1 flex-wrap items-center gap-1.5">
              {currentUser?.role === "REVIEWER" ? (
                (
                  [
                    {
                      key: "REVIEW_PENDING",
                      label: "검수 대기",
                      count: baseScopedRows.filter((r) => r.status === "REVIEW_PENDING").length,
                      active: statusFilter === "REVIEW_PENDING",
                      onClick: () => updateParams({ group: null, status: "REVIEW_PENDING", page: "1" }),
                    },
                    {
                      key: "PUBLISH_PENDING",
                      label: "배포 대기",
                      count: baseScopedRows.filter(
                        (r) => r.status === "PUBLISH_PENDING" || r.status === "PUBLISH_SCHEDULED",
                      ).length,
                      active:
                        groupTab === "publish_wait" ||
                        statusFilter === "PUBLISH_PENDING" ||
                        statusFilter === "PUBLISH_SCHEDULED",
                      onClick: () => updateParams({ group: "publish_wait", status: null, page: "1" }),
                    },
                    {
                      key: "PUBLISHED",
                      label: "배포 완료",
                      count: baseScopedRows.filter((r) => r.status === "PUBLISHED").length,
                      active: statusFilter === "PUBLISHED",
                      onClick: () => updateParams({ group: null, status: "PUBLISHED", page: "1" }),
                    },
                    {
                      key: "ALL",
                      label: "전체",
                      count: groupCounts.all,
                      active: statusFilter === "ALL" && groupTab === "all",
                      onClick: () => updateParams({ group: null, status: null, page: "1" }),
                    },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    aria-pressed={chip.active}
                    onClick={chip.onClick}
                    className={`tnum inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[0.8125rem] font-semibold transition sm:h-9 sm:min-h-0 ${
                      chip.active
                        ? "bg-[#0F3D75] text-white shadow-2xs"
                        : "bg-transparent text-[#334155] hover:bg-white hover:text-[#0F172A]"
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-xs font-bold ${
                        chip.active ? "bg-white/20 text-white" : "bg-slate-200/80 text-[#475569]"
                      }`}
                    >
                      {chip.count}
                    </span>
                  </button>
                ))
              ) : (
                (
                  [
                    {
                      id: "all" as const,
                      label: "전체",
                      count: groupCounts.all,
                      desc: "모든 요청 보기",
                    },
                    {
                      id: "drafting" as const,
                      label: "작성 · 임시저장 · 시안",
                      count: groupCounts.drafting,
                      desc: "편집 스튜디오 화면으로 열림",
                    },
                    {
                      id: "production" as const,
                      label: "제작 · 검수 · 배포",
                      count: groupCounts.production,
                      desc: "진행 현황 · 검수실 화면으로 열림",
                    },
                  ] as const
                ).map((g) => {
                  const active =
                    g.id === "all"
                      ? groupTab === "all" && statusFilter === "ALL"
                      : groupTab === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      aria-pressed={active}
                      title={g.desc}
                      onClick={() =>
                        updateParams({
                          group: g.id === "all" ? null : g.id,
                          status: null,
                          page: "1",
                        })
                      }
                      className={`tnum inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[0.8125rem] font-semibold transition sm:h-9 sm:min-h-0 ${
                        active
                          ? "bg-[#0F3D75] text-white shadow-2xs"
                          : "bg-transparent text-[#334155] hover:bg-white hover:text-[#0F172A]"
                      }`}
                    >
                      <span>{g.label}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-xs font-bold ${
                          active ? "bg-white/20 text-white" : "bg-slate-200/80 text-[#475569]"
                        }`}
                      >
                        {g.count}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
            <span className="hidden px-2 text-xs text-[#475569] xl:inline">
              {groupTab === "drafting"
                ? "임시저장·시안·반려 항목을 누르면 제작 스튜디오로 이동합니다."
                : groupTab === "generating"
                  ? "제작 대기열 및 영상 생성이 진행 중인 항목입니다."
                  : groupTab === "publish_wait"
                    ? "승인 완료 후 홈페이지 배포 또는 예약을 기다리는 항목입니다."
                    : groupTab === "production"
                      ? "제작 중·검수·배포 항목을 누르면 진행 추적·검수실로 이동합니다."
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
                    onChange={(e) => updateParams({ status: e.target.value, page: "1" })}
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
                    ? `전체 ${filtered.length}건 중 ${start + 1}–${Math.min(start + pageSize, filtered.length)}`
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

          {/* Active Filter Chips (분류 칩 포함) */}
          {hasFilters && (
            <div className="flex flex-wrap items-center gap-2 text-[0.8125rem]">
              {groupTab !== "all" && (
                <span className="inline-flex items-center gap-1 rounded-lg border hairline-strong bg-white py-0.5 pr-1 pl-3 font-medium">
                  <span>
                    분류:{" "}
                    {groupTab === "drafting"
                      ? "작성 · 임시저장 · 시안"
                      : groupTab === "generating"
                        ? "만드는 중 · 대기열"
                        : groupTab === "publish_wait"
                          ? "배포 대기 · 예약"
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
                  <th scope="col" className="sticky-action-col whitespace-nowrap bg-[#F8FAFC] px-4 py-3.5 text-right font-medium">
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
                                {r.status === "DRAFT" && (
                                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-bold text-[#475569] ring-1 ring-slate-200">
                                    임시저장
                                  </span>
                                )}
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
      )}

      {/* TAB 2: AUTO TRIGGERS (ADMIN ONLY) */}
      {activeTab === "triggers" && currentUser?.role === "ADMIN" && (
        <div
          id="panel-requests-triggers"
          role="tabpanel"
          aria-labelledby="tab-requests-triggers"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border hairline bg-[#F8FAFC] px-4 py-3 text-sm text-[#475569]">
            <div className="flex items-center gap-2">
              <span>
                입시 일정 기준일 D-n 전에 담당자에게 알림을 보내고 홍보영상 임시저장 초안을 자동 준비합니다.
              </span>
              <InfoTip
                label="일정 알림 · 초안 예약 안내"
                text="기준 입시 일정은 ‘시스템 설정 > 입시 일정’에서 관리합니다. 상세 대본·등장인물·장면 구성은 생성된 초안을 ‘새 영상 만들기’ 스튜디오에서 편집하며, 영상 생성 완료 알림은 제작 완료 시 별도로 발송됩니다."
              />
            </div>
            <Link
              href="/requests/new"
              className="shrink-0 text-xs font-semibold text-[#0F3D75] hover:underline"
            >
              상세 대본·장면 구성은 ‘새 영상 만들기’에서 설정 →
            </Link>
          </div>

          {/* Mobile Cards (< md) — 375px 가로 넘침 0건 */}
          <div className="space-y-3 md:hidden">
            {triggers.length === 0 ? (
              <div className="surface-panel p-10 text-center text-sm text-[#475569]">
                등록된 일정 알림 · 초안 예약이 없습니다.
              </div>
            ) : (
              triggers.map((t) => {
                const sc = schedules.find((s) => s.id === t.scheduleId);
                const runDate = sc ? subtractDays(sc.baseDate, t.offsetDays) : "-";
                return (
                  <div key={t.id} className="surface-panel space-y-2.5 p-4 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-[#111827]">{t.name}</div>
                        <div className="tnum mt-0.5 text-xs text-[#475569]">
                          {sc?.name ?? "-"} · {t.offsetDays}일 전 · {t.durationSec}초
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={togglingTriggerIds.has(t.id)}
                        aria-label={`${t.name} 규칙 활성화 토글 (현재 ${t.active ? "ON" : "OFF"})`}
                        aria-pressed={t.active}
                        onClick={() => void handleToggleTrigger(t.id)}
                        className={`min-h-[44px] min-w-[44px] shrink-0 cursor-pointer rounded-full px-3 py-1 text-xs font-bold disabled:opacity-45 sm:min-h-[32px] sm:min-w-0 ${
                          t.active
                            ? "bg-[#E7F5EE] text-[#065F46]"
                            : "bg-slate-200 text-[#334155]"
                        }`}
                      >
                        {t.active ? "ON" : "OFF"}
                      </button>
                    </div>
                    <div className="flex items-center justify-between border-t hairline pt-2.5 text-xs">
                      <span className="tnum text-[#475569]">
                        실행 예정일 <strong className="text-[#0F3D75]">{runDate}</strong>
                      </span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          aria-label={`${t.name} 규칙 수정`}
                          onClick={() => openEditTriggerModal(t)}
                          className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 font-semibold text-[#0F3D75] sm:min-h-[32px]"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          수정
                        </button>
                        <button
                          type="button"
                          aria-label={`${t.name} 규칙 삭제`}
                          onClick={() => setPendingDeleteTrigger(t)}
                          className="inline-flex min-h-[44px] cursor-pointer items-center font-semibold text-[#C81E1E] sm:min-h-[32px]"
                        >
                          삭제
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Table (>= md) */}
          <div className="surface-panel hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">일정 알림 · 초안 예약 목록</caption>
              <thead>
                <tr className="border-b hairline bg-[#F8FAFC] text-[0.8125rem] text-[#475569]">
                  <th scope="col" className="px-4 py-3.5 font-semibold">
                    규칙명
                  </th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3.5 font-semibold">
                    기준 일정
                  </th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3.5 font-semibold">
                    실행 예정일
                  </th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3.5 font-semibold">
                    길이
                  </th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3.5 font-semibold">
                    활성
                  </th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3.5 text-right font-semibold">
                    관리
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {triggers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-12 text-center text-sm text-[#475569]">
                      등록된 일정 알림 · 초안 예약이 없습니다.
                    </td>
                  </tr>
                ) : (
                  triggers.map((t) => {
                    const sc = schedules.find((s) => s.id === t.scheduleId);
                    const runDate = sc ? subtractDays(sc.baseDate, t.offsetDays) : "-";
                    return (
                      <tr key={t.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3.5 font-semibold text-[#111827]">{t.name}</td>
                        <td className="tnum whitespace-nowrap px-4 py-3.5 text-[0.8125rem] text-[#475569]">
                          {sc?.name ?? "-"} ({t.offsetDays}일 전)
                        </td>
                        <td className="tnum whitespace-nowrap px-4 py-3.5 font-semibold text-[#0F3D75]">
                          {runDate}
                        </td>
                        <td className="tnum whitespace-nowrap px-4 py-3.5 text-[0.8125rem] text-[#475569]">
                          {t.durationSec}초
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <button
                            type="button"
                            disabled={togglingTriggerIds.has(t.id)}
                            aria-label={`${t.name} 규칙 활성화 토글 (현재 ${t.active ? "ON" : "OFF"})`}
                            onClick={() => void handleToggleTrigger(t.id)}
                            aria-pressed={t.active}
                            className={`cursor-pointer rounded-full px-3 py-1 text-xs font-bold disabled:opacity-45 ${
                              t.active
                                ? "bg-[#E7F5EE] text-[#065F46]"
                                : "bg-slate-200 text-[#334155]"
                            }`}
                          >
                            {t.active ? "ON" : "OFF"}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right text-[0.8125rem]">
                          <div className="inline-flex items-center gap-2.5">
                            <button
                              type="button"
                              aria-label={`${t.name} 규칙 수정`}
                              onClick={() => openEditTriggerModal(t)}
                              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/8 hover:underline"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              수정
                            </button>
                            <button
                              type="button"
                              aria-label={`${t.name} 규칙 삭제`}
                              onClick={() => setPendingDeleteTrigger(t)}
                              className="inline-flex h-8 cursor-pointer items-center rounded-md px-2 font-semibold text-[#C81E1E] hover:bg-red-50 hover:underline"
                            >
                              삭제
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Auto-Trigger Modal */}
      <Modal
        open={triggerModalOpen}
        preventClose={trigSubmitting}
        onClose={() => {
          if (trigSubmittingRef.current) return;
          setTrigError(null);
          setTriggerModalOpen(false);
        }}
        returnFocusSelector="#add-trigger-btn"
        title={editingTriggerId ? "입시 일정 알림 · 초안 예약 수정" : "입시 일정 알림 · 초안 예약 추가"}
      >
        <form onSubmit={handleSaveTrigger} noValidate className="space-y-4 text-sm">
          <div>
            <label
              htmlFor="trig-name"
              className="mb-1.5 block text-[0.8125rem] font-medium text-[#334155]"
            >
              일정 알림 · 초안 예약명 (포함 주제) <span className="text-[#C81E1E]">*</span>
            </label>
            <input
              id="trig-name"
              required
              aria-required="true"
              maxLength={120}
              aria-invalid={Boolean(trigError && !trigName.trim())}
              aria-describedby={trigError ? "trig-form-error trig-name-hint" : "trig-name-hint"}
              value={trigName}
              onChange={(e) => {
                setTrigName(e.target.value);
                if (trigError) setTrigError(null);
              }}
              placeholder="예: 2027 정시 원서접수 7일 전 · 면접 장소·전형 안내"
              className={`h-10 w-full rounded-lg border px-3.5 focus:border-[#0F3D75] ${
                trigError && !trigName.trim()
                  ? "border-[#C81E1E] bg-red-50/40"
                  : "hairline-strong bg-white"
              }`}
            />
            <p id="trig-name-hint" className="mt-1 text-xs text-[#475569]">
              필수 입력 — 아래 빠른 주제 칩을 눌러 자동으로 채울 수도 있습니다.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[#64748B]">포함 주제 빠른 입력:</span>
              {TRIGGER_TOPIC_PRESETS.map((topic) => (
                <button
                  key={topic}
                  type="button"
                  onClick={() => {
                    const schedPrefix = selectedSchedule ? `${selectedSchedule.name} · ` : "";
                    setTrigName(`${schedPrefix}${topic}`.slice(0, 120));
                    if (trigError) setTrigError(null);
                  }}
                  className="cursor-pointer rounded-full border hairline-strong bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-medium text-[#334155] hover:border-[#0F3D75] hover:text-[#0F3D75]"
                >
                  + {topic}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="trig-schedule"
              className="mb-1.5 block text-[0.8125rem] font-medium text-[#334155]"
            >
              기준 입시일정
            </label>
            <Select
              id="trig-schedule"
              wrapperClassName="w-full"
              value={trigScheduleId}
              aria-invalid={Boolean(trigError && !schedules.some((s) => s.id === trigScheduleId))}
              aria-describedby={trigError ? "trig-form-error" : undefined}
              onChange={(e) => {
                setTrigScheduleId(Number(e.target.value));
                if (trigError) setTrigError(null);
              }}
            >
              {schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.baseDate})
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="trig-offset"
                  className="mb-1.5 block whitespace-nowrap text-[0.8125rem] font-medium text-[#334155]"
                >
                  기준일 D-n (0~90일)
                </label>
                <input
                  id="trig-offset"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={trigOffsetText}
                  aria-invalid={isTrigOffsetInvalid}
                  aria-describedby={isTrigOffsetInvalid ? "trig-offset-error" : undefined}
                  onChange={(e) => {
                    setTrigOffsetText(e.target.value);
                    if (trigError) setTrigError(null);
                  }}
                  className={`tnum h-10 w-full rounded-lg border px-3 focus:border-[#0F3D75] ${
                    isTrigOffsetInvalid ? "border-[#C81E1E] bg-red-50/40" : "hairline-strong bg-white"
                  }`}
                />
              </div>
              {selectedSchedule && (
                <div className="flex flex-col justify-end sm:col-span-2">
                  <div className="tnum flex h-10 items-center justify-between rounded-lg bg-[#EEF2F6] px-3.5 text-[0.8125rem] text-[#0F172A]">
                    <span className="text-[#475569]">실행 예정일</span>
                    <strong className={isComputedRunDatePast ? "text-[#92400E]" : "text-[#0F3D75]"}>
                      {isTrigOffsetInvalid ? "범위 확인 필요" : computedTriggerRunDate}
                    </strong>
                  </div>
                </div>
              )}
            </div>
            {isTrigOffsetInvalid && (
              <p
                id="trig-offset-error"
                role="alert"
                className="text-xs font-medium text-[#991B1B]"
              >
                0~90 사이의 정수만 입력해 주세요. (음수·소수·90일 초과는 설정할 수 없습니다)
              </p>
            )}
            {isComputedRunDatePast && (
              <p
                role="status"
                className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-[#92400E]"
              >
                계산된 실행 예정일({computedTriggerRunDate})은 이미 지난 날짜이므로 올해는 자동
                생성되지 않습니다. 일수 또는 기준 일정을 확인해 주세요.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="trig-dur"
                className="mb-1.5 block text-[0.8125rem] font-semibold text-[#334155]"
              >
                길이
              </label>
              <Select
                id="trig-dur"
                wrapperClassName="w-full"
                value={trigDur}
                onChange={(e) => setTrigDur(Number(e.target.value) as VideoDurationSec)}
              >
                <option value={10}>10초</option>
                <option value={15}>15초</option>
                <option value={20}>20초</option>
                <option value={25}>25초</option>
                <option value={30}>30초</option>
              </Select>
            </div>
            <div>
              <label
                htmlFor="trig-voice"
                className="mb-1.5 block text-[0.8125rem] font-semibold text-[#334155]"
              >
                목소리
              </label>
              <Select
                id="trig-voice"
                wrapperClassName="w-full"
                value={trigVoice}
                onChange={(e) => setTrigVoice(e.target.value)}
              >
                {TTS_VOICES.map((v) => (
                  <option key={v.code} value={v.code}>
                    {v.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {trigError && (
            <div
              id="trig-form-error"
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-[0.8125rem] font-medium text-[#991B1B]"
            >
              {trigError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={trigSubmitting}
              onClick={() => {
                if (trigSubmittingRef.current) return;
                setTrigError(null);
                setTriggerModalOpen(false);
              }}
              className="h-10 cursor-pointer rounded-lg border hairline-strong px-4 font-semibold hover:bg-[#F8FAFC] disabled:opacity-45"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={trigSubmitting || isTrigOffsetInvalid || isComputedRunDatePast}
              title={
                isComputedRunDatePast
                  ? "이미 지난 실행 예정일로는 규칙을 등록할 수 없습니다."
                  : undefined
              }
              className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {trigSubmitting ? "저장 중…" : "저장"}
            </button>
          </div>
        </form>
      </Modal>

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

      {/* Delete Trigger Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(pendingDeleteTrigger)}
        onClose={() => setPendingDeleteTrigger(null)}
        returnFocusSelector="#add-trigger-btn"
        title="자동 생성 규칙을 삭제하시겠습니까?"
        message={`‘${pendingDeleteTrigger?.name ?? ""}’ 규칙을 삭제하면 예정일에 홍보영상이 자동 생성되지 않습니다.`}
        confirmLabel="규칙 삭제"
        danger
        onConfirm={async () => {
          if (pendingDeleteTrigger) await deleteTrigger(pendingDeleteTrigger.id);
          setPendingDeleteTrigger(null);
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
