"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState, type FormEvent } from "react";

import { getSmartRequestRoute } from "@/components/layout/command-palette";
import { StatusBadge } from "@/components/requests/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { VideoThumbnail } from "@/components/ui/video-thumbnail";
import { canDeleteRequest, canEditRequest, useAppStore } from "@/lib/mock-store";
import { formatDurationTimecode, formatUsd, subtractDays } from "@/lib/utils/date";
import {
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
    deleteRequestsBulk,
    cancelRequest,
    toggleTrigger,
    addTrigger,
    updateTrigger,
    deleteTrigger,
  } = useAppStore();

  const activeTab =
    searchParams.get("tab") === "triggers" && currentUser?.role === "ADMIN" ? "triggers" : "list";
  const statusFilter = (searchParams.get("status") as RequestStatus | "ALL") || "ALL";
  const query = searchParams.get("q") || "";
  const sortBy = (searchParams.get("sort") as "latest" | "date" | "cost") || "latest";
  const pageSize = ([10, 20, 50].includes(Number(searchParams.get("size")))
    ? Number(searchParams.get("size"))
    : 10) as 10 | 20 | 50;
  const page = Math.max(1, Number(searchParams.get("page")) || 1);

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);

  // Trigger Add / Edit / Delete modal states
  const [triggerModalOpen, setTriggerModalOpen] = useState(false);
  const [editingTriggerId, setEditingTriggerId] = useState<number | null>(null);
  const [trigName, setTrigName] = useState("");
  const [trigScheduleId, setTrigScheduleId] = useState<number>(schedules[0]?.id ?? 1);
  const [trigOffset, setTrigOffset] = useState<number>(7);
  const [trigDur, setTrigDur] = useState<VideoDurationSec>(20);
  const [trigVoice, setTrigVoice] = useState<string>("ko_female_bright");
  const [trigError, setTrigError] = useState<string | null>(null);
  const [pendingDeleteTrigger, setPendingDeleteTrigger] = useState<AutoTrigger | null>(null);

  const updateParams = (patch: Record<string, string | null>) => {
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
  };

  const filtered = useMemo(() => {
    let rows =
      currentUser?.role === "REQUESTER"
        ? requests.filter((r) => r.requesterId === currentUser.id)
        : [...requests];

    if (statusFilter !== "ALL") {
      rows = rows.filter((r) => r.status === statusFilter);
    }
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      rows = rows.filter((r) =>
        `${r.title} ${r.dept} ${r.requesterName}`.toLowerCase().includes(q),
      );
    }

    if (sortBy === "cost") rows.sort((a, b) => b.totalCostUsd - a.totalCostUsd);
    else if (sortBy === "date")
      rows.sort((a, b) => a.desiredPublishDate.localeCompare(b.desiredPublishDate));
    else rows.sort((a, b) => b.id - a.id);

    return rows;
  }, [requests, currentUser, statusFilter, query, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const pageItems = filtered.slice(start, start + pageSize);

  const canSelectAny = currentUser?.role !== "REVIEWER";
  const deletableOnPage = pageItems.filter((r) => canDeleteRequest(r, currentUser));
  const allDeletableSelected =
    deletableOnPage.length > 0 && deletableOnPage.every((r) => selectedIds.has(r.id));

  const hasFilters = statusFilter !== "ALL" || query.trim() !== "";

  const openNewTriggerModal = () => {
    setEditingTriggerId(null);
    setTrigName("");
    setTrigScheduleId(schedules[0]?.id ?? 1);
    setTrigOffset(7);
    setTrigDur(20);
    setTrigVoice("ko_female_bright");
    setTrigError(null);
    setTriggerModalOpen(true);
  };

  const openEditTriggerModal = (t: AutoTrigger) => {
    setEditingTriggerId(t.id);
    setTrigName(t.name);
    setTrigScheduleId(t.scheduleId);
    setTrigOffset(t.offsetDays);
    setTrigDur(t.durationSec);
    setTrigVoice(t.ttsVoice);
    setTrigError(null);
    setTriggerModalOpen(true);
  };

  const handleSaveTrigger = (e: FormEvent) => {
    e.preventDefault();
    if (!trigName.trim()) {
      setTrigError("규칙명을 입력해 주세요.");
      return;
    }
    if (!Number.isFinite(trigOffset) || trigOffset < 0 || trigOffset > 90) {
      setTrigError("D-일수는 0~90 사이의 숫자만 입력할 수 있습니다.");
      return;
    }
    const payload = {
      name: trigName.trim(),
      scheduleId: trigScheduleId,
      offsetDays: Math.floor(trigOffset),
      durationSec: trigDur,
      ttsVoice: trigVoice,
      active: editingTriggerId
        ? (triggers.find((x) => x.id === editingTriggerId)?.active ?? true)
        : true,
    };
    if (editingTriggerId) {
      updateTrigger(editingTriggerId, payload);
    } else {
      addTrigger(payload);
    }
    setTriggerModalOpen(false);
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
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b hairline pb-4">
        <div className="flex flex-wrap items-center gap-5 sm:gap-6">
          <h1 className="text-2xl font-bold tracking-tight">제작 현황</h1>
          <div className="flex items-center gap-4 text-sm font-semibold">
            <button
              type="button"
              onClick={() => updateParams({ tab: "list", page: null })}
              className={`cursor-pointer whitespace-nowrap pb-1 ${
                activeTab === "list"
                  ? "border-b-2 border-[#0F3D75] text-[#0F3D75]"
                  : "text-[#525965] hover:text-[#111418]"
              }`}
            >
              요청 목록 ({filtered.length})
            </button>
            {currentUser?.role === "ADMIN" && (
              <button
                type="button"
                onClick={() => updateParams({ tab: "triggers", page: null })}
                className={`cursor-pointer whitespace-nowrap pb-1 ${
                  activeTab === "triggers"
                    ? "border-b-2 border-[#0F3D75] text-[#0F3D75]"
                    : "text-[#525965] hover:text-[#111418]"
                }`}
              >
                자동 생성 규칙 ({triggers.length})
              </button>
            )}
          </div>
        </div>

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

      {/* TAB 1: REQUESTS LIST */}
      {activeTab === "list" && (
        <div className="space-y-4">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <div className="flex flex-wrap items-center gap-2.5">
              <label htmlFor="req-search" className="sr-only">
                제목, 학과, 요청자 검색
              </label>
              <input
                id="req-search"
                value={query}
                onChange={(e) => updateParams({ q: e.target.value, page: "1" })}
                placeholder="제목 · 학과 · 요청자 검색"
                className="h-10 w-full rounded-lg border hairline-strong bg-white px-3.5 text-sm outline-none focus:border-[#0F3D75] sm:w-60"
              />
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
              <span className="tnum whitespace-nowrap text-[13px] text-[#525965]">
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
              {statusFilter !== "ALL" && (
                <span className="rounded-lg border hairline-strong bg-white px-3 py-1 font-medium">
                  상태: {REQUEST_STATUS_META[statusFilter].label}
                </span>
              )}
              {query.trim() && (
                <span className="rounded-lg border hairline-strong bg-white px-3 py-1 font-medium">
                  검색: {query}
                </span>
              )}
              <button
                type="button"
                onClick={() => updateParams({ status: null, q: null, page: "1" })}
                className="ml-1 cursor-pointer font-semibold text-[#0F3D75] hover:underline"
              >
                초기화
              </button>
            </div>
          )}

          {/* Bulk Action Bar */}
          {canSelectAny && selectedIds.size > 0 && (
            <div className="flex items-center justify-between rounded-xl bg-[#0F3D75] px-5 py-3 text-sm text-white shadow-sm">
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
                  onClick={() => setSelectedIds(new Set())}
                  className="cursor-pointer px-2.5 py-1.5 text-[13px] opacity-85 hover:opacity-100"
                >
                  해제
                </button>
              </div>
            </div>
          )}

          {/* Mobile Responsive Card List (< md) */}
          <div className="space-y-3 md:hidden">
            {pageItems.length === 0 ? (
              <div className="surface-panel p-10 text-center text-sm text-[#525965]">
                조건에 맞는 요청이 없어요.
              </div>
            ) : (
              pageItems.map((r) => (
                <div key={r.id} className="surface-panel space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <Link
                      href={getSmartRequestRoute(r, currentUser?.role)}
                      className="flex min-w-0 items-center gap-3"
                    >
                      <div className="w-16 shrink-0 overflow-hidden rounded">
                        <VideoThumbnail
                          seed={r.id}
                          baseColor={r.thumbColor}
                          durationSec={r.durationSec}
                          compact
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="line-clamp-2 text-sm font-bold text-[#111418]">
                          {r.title}
                        </div>
                        <div className="mt-0.5 text-xs text-[#525965]">
                          {r.dept} · {r.requesterName}
                        </div>
                      </div>
                    </Link>
                    <StatusBadge status={r.status} />
                  </div>
                  <div className="tnum flex items-center justify-between border-t hairline pt-2.5 text-xs text-[#525965]">
                    <span>
                      {formatDurationTimecode(r.durationSec)} · v{r.currentVersion} ·{" "}
                      {formatUsd(r.totalCostUsd)}
                    </span>
                    <div className="flex items-center gap-3">
                      <Link
                        href={getSmartRequestRoute(r, currentUser?.role)}
                        className="font-semibold text-[#0F3D75]"
                      >
                        {getActionLabel(r)}
                      </Link>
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
              ))
            )}
          </div>

          {/* Desktop Data Table (>= md) */}
          <div className="surface-panel hidden overflow-x-auto md:block">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b hairline bg-[#FAF9F7] text-[13px] text-[#525965]">
                  {canSelectAny && (
                    <th className="w-11 px-4 py-3.5">
                      <input
                        type="checkbox"
                        aria-label="삭제 가능한 항목 전체 선택"
                        checked={allDeletableSelected}
                        disabled={deletableOnPage.length === 0}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds(new Set(deletableOnPage.map((r) => r.id)));
                          } else {
                            setSelectedIds(new Set());
                          }
                        }}
                        className="h-4 w-4 accent-[#0F3D75]"
                      />
                    </th>
                  )}
                  <th className="px-4 py-3.5 font-semibold">제목</th>
                  <th className="px-4 py-3.5 font-semibold whitespace-nowrap">학과 · 요청자</th>
                  <th className="px-4 py-3.5 font-semibold whitespace-nowrap">길이</th>
                  <th className="px-4 py-3.5 font-semibold whitespace-nowrap">상태</th>
                  <th className="px-4 py-3.5 text-right font-semibold whitespace-nowrap">비용</th>
                  <th className="px-4 py-3.5 text-right font-semibold whitespace-nowrap">희망 배포일</th>
                  <th className="px-4 py-3.5 text-right font-semibold whitespace-nowrap">작업</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {pageItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canSelectAny ? 8 : 7}
                      className="p-12 text-center text-sm text-[#525965]"
                    >
                      조건에 맞는 요청이 없어요.
                    </td>
                  </tr>
                ) : (
                  pageItems.map((r) => {
                    const deletable = canDeleteRequest(r, currentUser);
                    return (
                      <tr key={r.id} className="transition hover:bg-[#FAF9F7]">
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
                                setSelectedIds((prev) => {
                                  const next = new Set(prev);
                                  if (e.target.checked) next.add(r.id);
                                  else next.delete(r.id);
                                  return next;
                                });
                              }}
                              className="h-4 w-4 accent-[#0F3D75] disabled:cursor-not-allowed disabled:opacity-35"
                            />
                          </td>
                        )}
                        <td className="px-4 py-3.5">
                          <Link
                            href={getSmartRequestRoute(r, currentUser?.role)}
                            className="group inline-flex items-center gap-3 font-semibold text-[#111418] hover:text-[#0F3D75]"
                          >
                            <div className="w-16 shrink-0 overflow-hidden rounded">
                              <VideoThumbnail
                                seed={r.id}
                                baseColor={r.thumbColor}
                                durationSec={r.durationSec}
                                compact
                              />
                            </div>
                            <span className="group-hover:underline">{r.title}</span>
                          </Link>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-[13px] text-[#525965]">
                          {r.dept} · {r.requesterName}
                        </td>
                        <td className="tnum whitespace-nowrap px-4 py-3.5 text-[13px] text-[#525965]">
                          {formatDurationTimecode(r.durationSec)} · v{r.currentVersion}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <StatusBadge status={r.status} />
                        </td>
                        <td className="tnum whitespace-nowrap px-4 py-3.5 text-right font-medium">
                          {formatUsd(r.totalCostUsd)}
                        </td>
                        <td className="tnum whitespace-nowrap px-4 py-3.5 text-right text-[13px] text-[#525965]">
                          {r.desiredPublishDate}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right text-[13px]">
                          <div className="inline-flex items-center gap-3">
                            <Link
                              href={getSmartRequestRoute(r, currentUser?.role)}
                              className="font-semibold text-[#0F3D75] hover:underline"
                            >
                              {getActionLabel(r)}
                            </Link>
                            {r.status === "QUEUED" && currentUser?.role !== "REVIEWER" && (
                              <button
                                type="button"
                                onClick={() => cancelRequest(r.id)}
                                className="cursor-pointer font-semibold text-[#C81E1E] hover:underline"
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
                className="h-9 cursor-pointer rounded-lg border hairline-strong bg-white px-3.5 font-medium hover:bg-[#FAF9F7] disabled:opacity-40"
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
                      : "hairline-strong bg-white text-[#111418] hover:bg-[#FAF9F7]"
                  }`}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => updateParams({ page: String(safePage + 1) })}
                className="h-9 cursor-pointer rounded-lg border hairline-strong bg-white px-3.5 font-medium hover:bg-[#FAF9F7] disabled:opacity-40"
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
          <div className="flex items-center gap-2 text-sm text-[#525965]">
            <span>입시 일정 기준 D-n일에 요청을 자동 생성합니다.</span>
            <InfoTip text="입시 일정은 설정 → 입시 일정 탭에서 관리합니다. 활성화된 규칙만 실행됩니다." />
          </div>

          <div className="surface-panel overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b hairline bg-[#FAF9F7] text-[13px] text-[#525965]">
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
                    <tr key={t.id} className="hover:bg-[#FAF9F7]">
                      <td className="px-4 py-3.5 font-semibold text-[#111418]">{t.name}</td>
                      <td className="tnum whitespace-nowrap px-4 py-3.5 text-[13px] text-[#525965]">
                        {sc?.name ?? "-"} (D-{t.offsetDays})
                      </td>
                      <td className="tnum whitespace-nowrap px-4 py-3.5 font-semibold text-[#0F3D75]">
                        {runDate}
                      </td>
                      <td className="tnum whitespace-nowrap px-4 py-3.5 text-[13px] text-[#525965]">
                        {t.durationSec}초
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => toggleTrigger(t.id)}
                          className={`cursor-pointer rounded-full px-3 py-1 text-xs font-bold ${
                            t.active
                              ? "bg-[#157347]/12 text-[#157347]"
                              : "bg-slate-200 text-[#525965]"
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
        <form onSubmit={handleSaveTrigger} className="space-y-4 text-sm">
          <div>
            <label
              htmlFor="trig-name"
              className="mb-1.5 block text-[13px] font-semibold text-[#525965]"
            >
              규칙명
            </label>
            <input
              id="trig-name"
              required
              value={trigName}
              onChange={(e) => setTrigName(e.target.value)}
              placeholder="예: 정시 D-7 모집 안내"
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 outline-none focus:border-[#0F3D75]"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label
                htmlFor="trig-schedule"
                className="mb-1.5 block text-[13px] font-semibold text-[#525965]"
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
            <div>
              <label
                htmlFor="trig-offset"
                className="mb-1.5 block text-[13px] font-semibold text-[#525965]"
              >
                D-일수
              </label>
              <input
                id="trig-offset"
                type="number"
                min={0}
                max={90}
                value={trigOffset}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setTrigOffset(Number.isNaN(val) ? 0 : Math.max(0, Math.min(90, val)));
                  setTrigError(null);
                }}
                className="tnum h-10 w-full rounded-lg border hairline-strong px-3 outline-none focus:border-[#0F3D75]"
              />
            </div>
          </div>

          {selectedSchedule && (
            <div className="tnum rounded-lg bg-[#ECEBE5] px-3.5 py-2.5 text-[13px] text-[#111418]">
              자동 실행 예정일:{" "}
              <strong className="text-[#0F3D75]">
                {subtractDays(selectedSchedule.baseDate, trigOffset)}
              </strong>{" "}
              (기준일 {selectedSchedule.baseDate} 기준 {Math.max(0, trigOffset)}일 전)
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="trig-dur"
                className="mb-1.5 block text-[13px] font-semibold text-[#525965]"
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
                className="mb-1.5 block text-[13px] font-semibold text-[#525965]"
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
            <div className="rounded-lg bg-red-50 px-3.5 py-2 text-[13px] font-medium text-[#C81E1E]">
              {trigError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTriggerModalOpen(false)}
              className="h-10 cursor-pointer rounded-lg border hairline-strong px-4 font-semibold hover:bg-[#FAF9F7]"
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

      {/* Bulk Delete Confirm Dialog */}
      <ConfirmDialog
        open={bulkDeleteConfirm}
        onClose={() => setBulkDeleteConfirm(false)}
        title={`선택한 요청 ${selectedIds.size}건을 삭제할까요?`}
        message="삭제된 요청은 목록에서 제거됩니다. 삭제 직후 상단 알림에서 되돌릴 수 있습니다."
        confirmLabel="삭제"
        danger
        onConfirm={() => {
          deleteRequestsBulk(Array.from(selectedIds));
          setSelectedIds(new Set());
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
        onConfirm={() => {
          if (pendingDeleteTrigger) deleteTrigger(pendingDeleteTrigger.id);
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
