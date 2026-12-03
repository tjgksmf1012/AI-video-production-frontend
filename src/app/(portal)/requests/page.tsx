"use client";

import { Copy, Download, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { getSmartRequestRoute } from "@/components/layout/command-palette";
import { StatusBadge } from "@/components/requests/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { VideoThumbnail } from "@/components/ui/video-thumbnail";
import { canDeleteRequest, canEditRequest, useAppStore } from "@/lib/mock-store";
import { downloadCsv } from "@/lib/utils/csv";
import {
  formatDurationTimecode,
  formatKrwApprox,
  formatUsd,
  subtractDays,
  usdToKrwRounded,
} from "@/lib/utils/date";
import {
  CNSU_DEPARTMENTS,
  REQUEST_STATUS_META,
  TTS_VOICES,
  type AutoTrigger,
  type RequestStatus,
  type VideoDurationSec,
} from "@/types/domain";

const ALL_STATUSES = Object.keys(REQUEST_STATUS_META) as RequestStatus[];

function RequestsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    currentUser,
    requests,
    schedules,
    triggers,
    duplicateRequest,
    deleteRequestsBulk,
    cancelRequest,
    toggleTrigger,
    addTrigger,
    updateTrigger,
    deleteTrigger,
    showToast,
  } = useAppStore();

  const activeTab =
    searchParams.get("tab") === "triggers" && currentUser?.role === "ADMIN" ? "triggers" : "list";
  const rawStatus = searchParams.get("status");
  const statusFilter: RequestStatus | "ALL" =
    rawStatus && (ALL_STATUSES as string[]).includes(rawStatus)
      ? (rawStatus as RequestStatus)
      : "ALL";
  const rawDept = searchParams.get("dept");
  const deptFilter =
    rawDept && (CNSU_DEPARTMENTS as readonly string[]).includes(rawDept) ? rawDept : "ALL";
  const urlQuery = searchParams.get("q") || "";
  const rawSort = searchParams.get("sort");
  const sortBy: "latest" | "date" | "cost" =
    rawSort === "date" || rawSort === "cost" ? rawSort : "latest";
  const pageSize = ([10, 20, 50].includes(Number(searchParams.get("size")))
    ? Number(searchParams.get("size"))
    : 10) as 10 | 20 | 50;
  const page = Math.max(1, Number(searchParams.get("page")) || 1);

  // 250ms 디바운스 로컬 검색 입력 (한글 IME 조합 안정성)
  const [searchInput, setSearchInput] = useState(urlQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(urlQuery);

  const updateParams = useCallback(
    (patch: Record<string, string | null>) => {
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

  // Trigger Add / Edit / Delete modal states
  const [triggerModalOpen, setTriggerModalOpen] = useState(false);
  const [editingTriggerId, setEditingTriggerId] = useState<number | null>(null);
  const [trigName, setTrigName] = useState("");
  const [trigScheduleId, setTrigScheduleId] = useState<number>(schedules[0]?.id ?? 1);
  const [trigOffsetText, setTrigOffsetText] = useState<string>("7");
  const [trigDur, setTrigDur] = useState<VideoDurationSec>(20);
  const [trigVoice, setTrigVoice] = useState<string>("ko_female_bright");
  const [trigError, setTrigError] = useState<string | null>(null);
  const [pendingDeleteTrigger, setPendingDeleteTrigger] = useState<AutoTrigger | null>(null);

  const parsedTrigOffset = Number(trigOffsetText);
  const isTrigOffsetInvalid =
    trigOffsetText.trim() === "" ||
    !Number.isFinite(parsedTrigOffset) ||
    !Number.isInteger(parsedTrigOffset) ||
    parsedTrigOffset < 0 ||
    parsedTrigOffset > 90;

  const filtered = useMemo(() => {
    let rows =
      currentUser?.role === "REQUESTER"
        ? requests.filter((r) => r.requesterId === currentUser.id)
        : [...requests];

    if (statusFilter !== "ALL") {
      rows = rows.filter((r) => r.status === statusFilter);
    }
    if (deptFilter !== "ALL") {
      rows = rows.filter((r) => r.dept === deptFilter);
    }
    if (debouncedQuery.trim()) {
      const q = debouncedQuery.trim().toLowerCase();
      rows = rows.filter((r) =>
        `${r.title} ${r.dept} ${r.requesterName}`.toLowerCase().includes(q),
      );
    }

    if (sortBy === "cost") rows.sort((a, b) => b.totalCostUsd - a.totalCostUsd);
    else if (sortBy === "date")
      rows.sort((a, b) => a.desiredPublishDate.localeCompare(b.desiredPublishDate));
    else rows.sort((a, b) => b.id - a.id);

    return rows;
  }, [requests, currentUser, statusFilter, deptFilter, debouncedQuery, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const pageItems = filtered.slice(start, start + pageSize);

  // 필터·검색·페이지가 변경되면 선택 상태가 자동으로 무효화되는 범위 키 패턴
  const selectionScopeKey = `${statusFilter}|${deptFilter}|${debouncedQuery.trim()}|${safePage}|${pageSize}`;
  const [selectionState, setSelectionState] = useState<{
    scopeKey: string;
    ids: number[];
  }>({ scopeKey: selectionScopeKey, ids: [] });
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);

  const selectedIds = useMemo(() => {
    if (selectionState.scopeKey !== selectionScopeKey) return new Set<number>();
    const validIds = new Set(pageItems.filter((r) => canDeleteRequest(r, currentUser)).map((r) => r.id));
    return new Set(selectionState.ids.filter((id) => validIds.has(id)));
  }, [selectionState, selectionScopeKey, pageItems, currentUser]);

  const setSelectedIdsForScope = (next: Set<number>) => {
    setSelectionState({ scopeKey: selectionScopeKey, ids: Array.from(next) });
  };

  const selectedItems = useMemo(
    () => pageItems.filter((r) => selectedIds.has(r.id)),
    [pageItems, selectedIds],
  );

  const canSelectAny = currentUser?.role !== "REVIEWER";
  const deletableOnPage = pageItems.filter((r) => canDeleteRequest(r, currentUser));
  const allDeletableSelected =
    deletableOnPage.length > 0 && deletableOnPage.every((r) => selectedIds.has(r.id));

  const hasFilters =
    statusFilter !== "ALL" || deptFilter !== "ALL" || debouncedQuery.trim() !== "";

  const handleResetFilters = () => {
    setSearchInput("");
    setDebouncedQuery("");
    updateParams({ status: null, dept: null, q: null, page: "1" });
  };

  const handleDuplicate = async (id: number) => {
    const cloned = await duplicateRequest(id);
    if (cloned) {
      router.push(`/requests/${cloned.id}/edit`);
    }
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
        REQUEST_STATUS_META[r.status].label,
        r.durationSec,
        `v${r.currentVersion}`,
        usdToKrwRounded(r.totalCostUsd),
        r.totalCostUsd.toFixed(2),
        r.desiredPublishDate,
        r.createdAt,
      ]),
    );
    showToast(`요청 목록 ${filtered.length}건을 CSV로 저장했어요.`, { type: "success" });
  };

  const openNewTriggerModal = () => {
    setEditingTriggerId(null);
    setTrigName("");
    setTrigScheduleId(schedules[0]?.id ?? 1);
    setTrigOffsetText("7");
    setTrigDur(20);
    setTrigVoice("ko_female_bright");
    setTrigError(null);
    setTriggerModalOpen(true);
  };

  const openEditTriggerModal = (t: AutoTrigger) => {
    setEditingTriggerId(t.id);
    setTrigName(t.name);
    setTrigScheduleId(t.scheduleId);
    setTrigOffsetText(String(t.offsetDays));
    setTrigDur(t.durationSec);
    setTrigVoice(t.ttsVoice);
    setTrigError(null);
    setTriggerModalOpen(true);
  };

  const handleSaveTrigger = async (e: FormEvent) => {
    e.preventDefault();
    if (!trigName.trim()) {
      setTrigError("규칙명을 입력해 주세요.");
      return;
    }
    if (isTrigOffsetInvalid) {
      setTrigError(null);
      document.getElementById("trig-offset")?.focus();
      return;
    }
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
      setTriggerModalOpen(false);
    }
  };

  const selectedSchedule = schedules.find((s) => s.id === trigScheduleId);

  const getActionLabel = (r: (typeof pageItems)[number]) => {
    if (canEditRequest(r, currentUser)) {
      return r.status === "PROPOSAL_READY" ? "시안" : "수정";
    }
    if (
      r.status === "REVIEW_PENDING" &&
      (currentUser?.role === "REVIEWER" || currentUser?.role === "ADMIN")
    ) {
      return "검수";
    }
    return "보기";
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
              type="button"
              role="tab"
              aria-selected={activeTab === "list"}
              onClick={() => updateParams({ tab: "list", page: null })}
              className={`cursor-pointer whitespace-nowrap pb-1 ${
                activeTab === "list"
                  ? "border-b-2 border-[#0F3D75] font-semibold text-[#0F3D75]"
                  : "text-[#475569] hover:text-[#0F172A]"
              }`}
            >
              요청 목록 ({filtered.length})
            </button>
            {currentUser?.role === "ADMIN" && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "triggers"}
                onClick={() => updateParams({ tab: "triggers", page: null })}
                className={`cursor-pointer whitespace-nowrap pb-1 ${
                  activeTab === "triggers"
                    ? "border-b-2 border-[#0F3D75] font-semibold text-[#0F3D75]"
                    : "text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                자동 생성 규칙 ({triggers.length})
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
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border hairline-strong bg-white px-3.5 text-sm font-semibold text-[#111827] hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Download className="h-4 w-4" />
              목록 CSV
            </button>
          )}
          {activeTab === "triggers" && (
            <button
              type="button"
              onClick={openNewTriggerModal}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F3D75] px-4 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
            >
              <Plus className="h-4 w-4" />
              규칙 추가
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: REQUESTS LIST */}
      {activeTab === "list" && (
        <div className="space-y-4">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-full sm:w-60">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
                <label htmlFor="req-search" className="sr-only">
                  제목, 학과, 요청자 검색
                </label>
                <input
                  id="req-search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="제목 · 학과 · 요청자 검색"
                  className="h-10 w-full rounded-lg border hairline-strong bg-white pr-8 pl-9 text-sm outline-none focus:border-[#0F3D75]"
                />
                {searchInput && (
                  <button
                    type="button"
                    aria-label="검색어 지우기"
                    onClick={() => {
                      setSearchInput("");
                      setDebouncedQuery("");
                      updateParams({ q: null, page: "1" });
                    }}
                    className="absolute top-1/2 right-2 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[#6B7280] hover:bg-[#EEF2F6] hover:text-[#111827]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <Select
                aria-label="학과 필터"
                value={deptFilter}
                onChange={(e) => updateParams({ dept: e.target.value, page: "1" })}
                wrapperClassName="w-40"
              >
                <option value="ALL">전체 학과</option>
                {CNSU_DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </Select>

              <Select
                aria-label="상태 필터"
                value={statusFilter}
                onChange={(e) => updateParams({ status: e.target.value, page: "1" })}
                wrapperClassName="w-36"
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
                value={sortBy}
                onChange={(e) => updateParams({ sort: e.target.value, page: "1" })}
                wrapperClassName="w-36"
              >
                <option value="latest">최신순</option>
                <option value="date">배포 예정일순</option>
                <option value="cost">비용 높은순</option>
              </Select>
            </div>

            <div className="flex items-center gap-3">
              <span className="tnum whitespace-nowrap text-[13px] text-[#4B5563]">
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

          {/* Active Filter Chips */}
          {hasFilters && (
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              {deptFilter !== "ALL" && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 py-1 font-medium">
                  <span>학과: {deptFilter}</span>
                  <button
                    type="button"
                    aria-label="학과 필터 해제"
                    onClick={() => updateParams({ dept: null, page: "1" })}
                    className="cursor-pointer text-[#6B7280] hover:text-[#111827]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              )}
              {statusFilter !== "ALL" && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 py-1 font-medium">
                  <span>상태: {REQUEST_STATUS_META[statusFilter].label}</span>
                  <button
                    type="button"
                    aria-label="상태 필터 해제"
                    onClick={() => updateParams({ status: null, page: "1" })}
                    className="cursor-pointer text-[#6B7280] hover:text-[#111827]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              )}
              {debouncedQuery.trim() && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 py-1 font-medium">
                  <span>검색: {debouncedQuery}</span>
                  <button
                    type="button"
                    aria-label="검색 필터 해제"
                    onClick={() => {
                      setSearchInput("");
                      setDebouncedQuery("");
                      updateParams({ q: null, page: "1" });
                    }}
                    className="cursor-pointer text-[#6B7280] hover:text-[#111827]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              )}
              <button
                type="button"
                onClick={handleResetFilters}
                className="ml-1 cursor-pointer font-semibold text-[#0F3D75] hover:underline"
              >
                전체 초기화
              </button>
            </div>
          )}

          {/* Bulk Action Bar (Desktop & Mobile) */}
          {canSelectAny && selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0F3D75] px-5 py-3 text-sm text-white shadow-sm">
              <span className="tnum font-semibold">{selectedIds.size}건 선택됨</span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setBulkDeleteConfirm(true)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-white/15 px-3.5 py-1.5 text-[13px] font-semibold hover:bg-white/25"
                >
                  <Trash2 className="h-4 w-4" />
                  선택 삭제
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIdsForScope(new Set())}
                  className="cursor-pointer px-2.5 py-1.5 text-[13px] opacity-85 hover:opacity-100"
                >
                  해제
                </button>
              </div>
            </div>
          )}

          {/* Mobile Responsive Card List (< md) */}
          <div className="space-y-3 md:hidden">
            {canSelectAny && deletableOnPage.length > 0 && (
              <label className="surface-inset flex cursor-pointer items-center justify-between px-4 py-2.5 text-xs font-semibold text-[#4B5563]">
                <span className="flex items-center gap-2">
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
              <div className="surface-panel p-10 text-center text-sm text-[#4B5563]">
                조건에 맞는 요청이 없어요.
              </div>
            ) : (
              pageItems.map((r) => {
                const deletable = canDeleteRequest(r, currentUser);
                return (
                  <div key={r.id} className="surface-panel space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-start gap-2.5">
                        {canSelectAny && (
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
                            className="mt-1 h-4 w-4 shrink-0 accent-[#0F3D75] disabled:cursor-not-allowed disabled:opacity-35"
                          />
                        )}
                        <Link
                          href={getSmartRequestRoute(r, currentUser?.role)}
                          className="flex min-w-0 items-center gap-3"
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
                            <div className="line-clamp-2 text-sm font-bold text-[#111827]">
                              {r.title}
                            </div>
                            <div className="mt-0.5 text-xs text-[#4B5563]">
                              {r.dept} · {r.requesterName}
                            </div>
                          </div>
                        </Link>
                      </div>
                      <StatusBadge status={r.status} />
                    </div>

                    <div className="tnum flex flex-wrap items-center justify-between gap-2 border-t hairline pt-2.5 text-xs text-[#4B5563]">
                      <span>
                        {formatDurationTimecode(r.durationSec)} · {r.aspectRatio ?? "16:9"} · v
                        {r.currentVersion} ·{" "}
                        {r.status === "DRAFT" || r.status === "CANCELED" || r.totalCostUsd <= 0 ? (
                          <span className="text-[#94A3B8]">미산정</span>
                        ) : (
                          <>
                            <strong className="text-[#111827]">
                              {formatKrwApprox(r.totalCostUsd)}
                            </strong>{" "}
                            <span className="text-[#6B7280]">({formatUsd(r.totalCostUsd)})</span>
                          </>
                        )}
                      </span>
                      <div className="flex items-center gap-3">
                        <Link
                          href={getSmartRequestRoute(r, currentUser?.role)}
                          className="font-semibold text-[#0F3D75]"
                        >
                          {getActionLabel(r)}
                        </Link>
                        {currentUser?.role !== "REVIEWER" && (
                          <button
                            type="button"
                            onClick={() => handleDuplicate(r.id)}
                            className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#4B5563] hover:text-[#111827]"
                          >
                            <Copy className="h-3 w-3" />
                            복제
                          </button>
                        )}
                        {r.status === "QUEUED" && currentUser?.role !== "REVIEWER" && (
                          <button
                            type="button"
                            onClick={() => cancelRequest(r.id)}
                            className="cursor-pointer font-semibold text-[#C81E1E]"
                          >
                            취소
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Data Table (>= md, 반화면 768px 열 절단 없이 반응형 우선순위 적용) */}
          <div className="surface-panel hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b hairline bg-[#F8FAFC] text-[13px] text-[#475569]">
                  {canSelectAny && (
                    <th className="w-11 px-4 py-3.5">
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
                    </th>
                  )}
                  <th className="px-4 py-3.5 font-medium">제목</th>
                  <th className="px-4 py-3.5 font-medium whitespace-nowrap">학과 · 요청자</th>
                  <th className="hidden px-4 py-3.5 font-medium whitespace-nowrap lg:table-cell">
                    길이 · 비율
                  </th>
                  <th className="px-4 py-3.5 font-medium whitespace-nowrap">상태</th>
                  <th className="hidden px-4 py-3.5 text-right font-medium whitespace-nowrap lg:table-cell">
                    추정 비용
                  </th>
                  <th className="hidden px-4 py-3.5 text-right font-medium whitespace-nowrap xl:table-cell">
                    희망 배포일
                  </th>
                  <th className="sticky-action-col bg-[#F8FAFC] px-4 py-3.5 text-right font-medium whitespace-nowrap">
                    작업
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {pageItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canSelectAny ? 8 : 7}
                      className="p-12 text-center text-sm text-[#475569]"
                    >
                      조건에 맞는 요청이 없어요.
                    </td>
                  </tr>
                ) : (
                  pageItems.map((r) => {
                    const deletable = canDeleteRequest(r, currentUser);
                    const costPending =
                      r.status === "DRAFT" || r.status === "CANCELED" || r.totalCostUsd <= 0;
                    return (
                      <tr key={r.id} className="group transition hover:bg-[#F8FAFC]">
                        {canSelectAny && (
                          <td className="px-4 py-3.5">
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
                          </td>
                        )}
                        <td className="px-4 py-3.5">
                          <Link
                            href={getSmartRequestRoute(r, currentUser?.role)}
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
                              <span className="line-clamp-1 hover:underline">{r.title}</span>
                              <div className="tnum mt-0.5 text-xs font-normal text-[#64748B] lg:hidden">
                                {formatDurationTimecode(r.durationSec)} · {r.aspectRatio ?? "16:9"}{" "}
                                · v{r.currentVersion}
                              </div>
                            </div>
                          </Link>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-[13px] text-[#475569]">
                          {r.dept} · {r.requesterName}
                        </td>
                        <td className="tnum hidden whitespace-nowrap px-4 py-3.5 text-[13px] text-[#475569] lg:table-cell">
                          {formatDurationTimecode(r.durationSec)} · {r.aspectRatio ?? "16:9"} · v
                          {r.currentVersion}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <StatusBadge status={r.status} />
                        </td>
                        <td className="tnum hidden whitespace-nowrap px-4 py-3.5 text-right lg:table-cell">
                          {costPending ? (
                            <span
                              title="영상 생성 전 (비용 미발생)"
                              className="text-xs font-medium text-[#94A3B8]"
                            >
                              —
                            </span>
                          ) : (
                            <>
                              <div className="font-semibold text-[#0F172A]">
                                {formatKrwApprox(r.totalCostUsd)}
                              </div>
                              <div className="text-[11px] text-[#64748B]">
                                {formatUsd(r.totalCostUsd)}
                              </div>
                            </>
                          )}
                        </td>
                        <td className="tnum hidden whitespace-nowrap px-4 py-3.5 text-right text-[13px] text-[#475569] xl:table-cell">
                          {r.desiredPublishDate}
                        </td>
                        <td className="sticky-action-col whitespace-nowrap bg-white px-4 py-3.5 text-right text-[13px] group-hover:bg-[#F8FAFC]">
                          <div className="inline-flex items-center gap-3">
                            <Link
                              href={getSmartRequestRoute(r, currentUser?.role)}
                              className="font-semibold text-[#0F3D75] hover:underline"
                            >
                              {getActionLabel(r)}
                            </Link>
                            {currentUser?.role !== "REVIEWER" && (
                              <button
                                type="button"
                                onClick={() => handleDuplicate(r.id)}
                                title="이 요청을 복사해 새 초안으로 열기"
                                className="inline-flex cursor-pointer items-center gap-1 font-medium text-[#475569] hover:text-[#0F172A] hover:underline"
                              >
                                <Copy className="h-3.5 w-3.5" />
                                복제
                              </button>
                            )}
                            {r.status === "QUEUED" && currentUser?.role !== "REVIEWER" && (
                              <button
                                type="button"
                                onClick={() => cancelRequest(r.id)}
                                className="cursor-pointer font-medium text-[#C81E1E] hover:underline"
                              >
                                취소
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
            <div className="tnum flex items-center justify-center gap-1.5 pt-2 text-[13px]">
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
                className="h-9 cursor-pointer rounded-lg border hairline-strong bg-white px-3.5 font-medium hover:bg-[#F8FAFC] disabled:opacity-40"
              >
                다음
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: AUTO TRIGGERS (ADMIN ONLY) */}
      {activeTab === "triggers" && currentUser?.role === "ADMIN" && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-sm text-[#4B5563]">
            <span>입시 일정 기준 D-n일에 요청을 자동 생성합니다.</span>
            <InfoTip text="입시 일정은 설정 → 입시 일정 탭에서 관리합니다. 활성화된 규칙만 실행됩니다." />
          </div>

          <div className="surface-panel overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b hairline bg-[#F8FAFC] text-[13px] text-[#4B5563]">
                  <th className="px-4 py-3.5 font-semibold">규칙명</th>
                  <th className="px-4 py-3.5 font-semibold whitespace-nowrap">기준 일정</th>
                  <th className="px-4 py-3.5 font-semibold whitespace-nowrap">실행 예정일</th>
                  <th className="px-4 py-3.5 font-semibold whitespace-nowrap">길이</th>
                  <th className="px-4 py-3.5 font-semibold whitespace-nowrap">활성</th>
                  <th className="px-4 py-3.5 text-right font-semibold whitespace-nowrap">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {triggers.map((t) => {
                  const sc = schedules.find((s) => s.id === t.scheduleId);
                  const runDate = sc ? subtractDays(sc.baseDate, t.offsetDays) : "-";
                  return (
                    <tr key={t.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3.5 font-semibold text-[#111827]">{t.name}</td>
                      <td className="tnum whitespace-nowrap px-4 py-3.5 text-[13px] text-[#4B5563]">
                        {sc?.name ?? "-"} (D-{t.offsetDays})
                      </td>
                      <td className="tnum whitespace-nowrap px-4 py-3.5 font-semibold text-[#0F3D75]">
                        {runDate}
                      </td>
                      <td className="tnum whitespace-nowrap px-4 py-3.5 text-[13px] text-[#4B5563]">
                        {t.durationSec}초
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => toggleTrigger(t.id)}
                          aria-pressed={t.active}
                          className={`cursor-pointer rounded-full px-3 py-1 text-xs font-bold ${
                            t.active
                              ? "bg-[#157347]/12 text-[#157347]"
                              : "bg-slate-200 text-[#4B5563]"
                          }`}
                        >
                          {t.active ? "ON" : "OFF"}
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right text-[13px]">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => openEditTriggerModal(t)}
                            className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#0F3D75] hover:underline"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            수정
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteTrigger(t)}
                            className="cursor-pointer font-semibold text-[#C81E1E] hover:underline"
                          >
                            삭제
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Auto-Trigger Modal */}
      <Modal
        open={triggerModalOpen}
        onClose={() => setTriggerModalOpen(false)}
        title={editingTriggerId ? "자동 생성 규칙 수정" : "자동 생성 규칙 추가"}
      >
        <form onSubmit={handleSaveTrigger} noValidate className="space-y-4 text-sm">
          <div>
            <label
              htmlFor="trig-name"
              className="mb-1.5 block text-[13px] font-medium text-[#475569]"
            >
              규칙명
            </label>
            <input
              id="trig-name"
              required
              value={trigName}
              onChange={(e) => {
                setTrigName(e.target.value);
                if (trigError) setTrigError(null);
              }}
              placeholder="예: 정시 D-7 모집 안내"
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 outline-none focus:border-[#0F3D75]"
            />
          </div>

          {/* 기준 입시일정을 단독 풀폭으로 배치해 날짜(2026-12-10) 말줄임 방지 */}
          <div>
            <label
              htmlFor="trig-schedule"
              className="mb-1.5 block text-[13px] font-medium text-[#475569]"
            >
              기준 입시일정
            </label>
            <Select
              id="trig-schedule"
              wrapperClassName="w-full"
              value={trigScheduleId}
              onChange={(e) => setTrigScheduleId(Number(e.target.value))}
            >
              {schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.baseDate})
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="trig-offset"
                  className="mb-1.5 block text-[13px] font-medium text-[#475569]"
                >
                  D-일수 (0~90일)
                </label>
                <input
                  id="trig-offset"
                  type="number"
                  min={0}
                  max={90}
                  step={1}
                  value={trigOffsetText}
                  aria-invalid={isTrigOffsetInvalid}
                  onChange={(e) => {
                    setTrigOffsetText(e.target.value);
                    if (trigError) setTrigError(null);
                  }}
                  className={`tnum h-10 w-full rounded-lg border px-3 outline-none focus:border-[#0F3D75] ${
                    isTrigOffsetInvalid ? "border-[#C81E1E] bg-red-50/40" : "hairline-strong bg-white"
                  }`}
                />
              </div>
              {selectedSchedule && (
                <div className="flex flex-col justify-end sm:col-span-2">
                  <div className="tnum flex h-10 items-center justify-between rounded-lg bg-[#EEF2F6] px-3.5 text-[13px] text-[#0F172A]">
                    <span className="text-[#475569]">실행 예정일</span>
                    <strong className="text-[#0F3D75]">
                      {isTrigOffsetInvalid
                        ? "범위 확인 필요"
                        : subtractDays(selectedSchedule.baseDate, parsedTrigOffset)}
                    </strong>
                  </div>
                </div>
              )}
            </div>
            {isTrigOffsetInvalid && (
              <p role="alert" className="text-xs font-medium text-[#C81E1E]">
                D-일수는 0~90 사이의 정수로 입력해 주세요. (음수나 90일 초과는 설정할 수 없습니다)
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="trig-dur"
                className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]"
              >
                길이
              </label>
              <Select
                id="trig-dur"
                wrapperClassName="w-full"
                value={trigDur}
                onChange={(e) => setTrigDur(Number(e.target.value) as VideoDurationSec)}
              >
                <option value={15}>15초</option>
                <option value={20}>20초</option>
                <option value={30}>30초</option>
              </Select>
            </div>
            <div>
              <label
                htmlFor="trig-voice"
                className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]"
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
              role="alert"
              className="rounded-lg bg-red-50 px-3.5 py-2 text-[13px] font-medium text-[#C81E1E]"
            >
              {trigError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTriggerModalOpen(false)}
              className="h-10 cursor-pointer rounded-lg border hairline-strong px-4 font-semibold hover:bg-[#F8FAFC]"
            >
              취소
            </button>
            <button
              type="submit"
              className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C]"
            >
              저장
            </button>
          </div>
        </form>
      </Modal>

      {/* Bulk Delete Confirm Dialog (Lists Selected Titles) */}
      <ConfirmDialog
        open={bulkDeleteConfirm}
        onClose={() => setBulkDeleteConfirm(false)}
        title={`선택한 요청 ${selectedIds.size}건을 삭제할까요?`}
        message={
          <div className="space-y-3">
            <p>삭제된 요청은 목록에서 제거됩니다. 삭제 직후 하단 알림에서 되돌릴 수 있습니다.</p>
            {selectedItems.length > 0 && (
              <ul className="surface-inset max-h-36 space-y-1 overflow-y-auto px-3.5 py-2.5 text-xs text-[#111827]">
                {selectedItems.slice(0, 5).map((item) => (
                  <li key={item.id} className="truncate font-medium">
                    · [{item.dept}] {item.title}
                  </li>
                ))}
                {selectedItems.length > 5 && (
                  <li className="text-[#4B5563]">외 {selectedItems.length - 5}건</li>
                )}
              </ul>
            )}
          </div>
        }
        confirmLabel="삭제"
        danger
        onConfirm={async () => {
          await deleteRequestsBulk(Array.from(selectedIds));
          setSelectedIdsForScope(new Set());
          setBulkDeleteConfirm(false);
        }}
      />

      {/* Delete Trigger Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(pendingDeleteTrigger)}
        onClose={() => setPendingDeleteTrigger(null)}
        title="자동 생성 규칙을 삭제할까요?"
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
        <div className="space-y-4">
          <div className="h-10 w-64 animate-pulse rounded-lg bg-white/80" />
          <div className="h-96 animate-pulse rounded-xl bg-white/80" />
        </div>
      }
    >
      <RequestsPageInner />
    </Suspense>
  );
}
