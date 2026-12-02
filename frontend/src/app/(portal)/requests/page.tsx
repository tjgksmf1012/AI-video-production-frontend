"use client";

import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState, type FormEvent } from "react";

import { getSmartRequestRoute } from "@/components/layout/command-palette";
import { StatusBadge } from "@/components/requests/status-badge";
import { InfoTip } from "@/components/ui/info-tip";
import { useAppStore } from "@/lib/mock-store";
import {
  REQUEST_STATUS_META,
  TTS_VOICES,
  type RequestStatus,
  type VideoDurationSec,
} from "@/types/domain";

const ALL_STATUSES = Object.keys(REQUEST_STATUS_META) as RequestStatus[];

function subtractDays(dateStr: string, offsetDays: number): string {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "-";
  d.setDate(d.getDate() - offsetDays);
  return d.toISOString().slice(0, 10);
}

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
    deleteTrigger,
  } = useAppStore();

  // URL-synced state (survives browser Back navigation!)
  const activeTab = searchParams.get("tab") === "triggers" && currentUser?.role === "ADMIN" ? "triggers" : "list";
  const statusFilter = (searchParams.get("status") as RequestStatus | "ALL") || "ALL";
  const query = searchParams.get("q") || "";
  const sortBy = (searchParams.get("sort") as "latest" | "date" | "cost") || "latest";
  const pageSize = ([10, 20, 50].includes(Number(searchParams.get("size")))
    ? Number(searchParams.get("size"))
    : 10) as 10 | 20 | 50;
  const page = Math.max(1, Number(searchParams.get("page")) || 1);

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [triggerModalOpen, setTriggerModalOpen] = useState(false);
  const [trigName, setTrigName] = useState("");
  const [trigScheduleId, setTrigScheduleId] = useState<number>(schedules[0]?.id ?? 1);
  const [trigOffset, setTrigOffset] = useState<number>(7);
  const [trigDur, setTrigDur] = useState<VideoDurationSec>(20);
  const [trigVoice, setTrigVoice] = useState<string>("ko_female_bright");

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
      rows = rows.filter((r) => `${r.title} ${r.dept} ${r.requesterName}`.toLowerCase().includes(q));
    }

    if (sortBy === "cost") rows.sort((a, b) => b.totalCostUsd - a.totalCostUsd);
    else if (sortBy === "date") rows.sort((a, b) => a.desiredPublishDate.localeCompare(b.desiredPublishDate));
    else rows.sort((a, b) => b.id - a.id);

    return rows;
  }, [requests, currentUser, statusFilter, query, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const pageItems = filtered.slice(start, start + pageSize);

  const hasFilters = statusFilter !== "ALL" || query.trim() !== "";

  const handleAddTrigger = (e: FormEvent) => {
    e.preventDefault();
    if (!trigName.trim()) return;
    addTrigger({
      name: trigName.trim(),
      scheduleId: trigScheduleId,
      offsetDays: trigOffset,
      durationSec: trigDur,
      ttsVoice: trigVoice,
      active: true,
    });
    setTrigName("");
    setTriggerModalOpen(false);
  };

  const selectedSchedule = schedules.find((s) => s.id === trigScheduleId);

  return (
    <div className="space-y-5">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b hairline pb-3">
        <div className="flex items-center gap-5">
          <h1 className="text-lg font-bold tracking-tight">제작 현황</h1>
          <div className="flex items-center gap-3 text-xs font-semibold">
            <button
              type="button"
              onClick={() => updateParams({ tab: "list" })}
              className={`cursor-pointer pb-1 ${
                activeTab === "list"
                  ? "border-b-2 border-[#0F3D75] text-[#0F3D75]"
                  : "text-[#525866] hover:text-[#111315]"
              }`}
            >
              요청 목록 ({filtered.length})
            </button>
            {currentUser?.role === "ADMIN" && (
              <button
                type="button"
                onClick={() => updateParams({ tab: "triggers" })}
                className={`cursor-pointer pb-1 ${
                  activeTab === "triggers"
                    ? "border-b-2 border-[#0F3D75] text-[#0F3D75]"
                    : "text-[#525866] hover:text-[#111315]"
                }`}
              >
                자동 생성 규칙 ({triggers.length})
              </button>
            )}
          </div>
        </div>

        {activeTab === "list" ? (
          currentUser?.role !== "REVIEWER" && (
            <Link
              href="/requests/new"
              className="inline-flex items-center gap-1 rounded-md bg-[#0F3D75] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0A2E5C]"
            >
              <Plus className="h-3.5 w-3.5" />
              새 영상
            </Link>
          )
        ) : (
          <button
            type="button"
            onClick={() => setTriggerModalOpen(true)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-[#0F3D75] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0A2E5C]"
          >
            <Plus className="h-3.5 w-3.5" />
            규칙 추가
          </button>
        )}
      </div>

      {/* TAB 1: REQUESTS LIST */}
      {activeTab === "list" && (
        <div className="space-y-3.5">
          {/* Toolbar: Search + Filter + Sort + 10/20/50 */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={query}
                onChange={(e) => updateParams({ q: e.target.value, page: "1" })}
                placeholder="제목 · 학과 · 요청자 검색"
                className="w-48 rounded-md border hairline-strong bg-white px-3 py-1.5 outline-none focus:border-[#0F3D75]"
              />
              <select
                value={statusFilter}
                onChange={(e) => updateParams({ status: e.target.value, page: "1" })}
                aria-label="상태 필터"
                className="rounded-md border hairline-strong bg-white px-2.5 py-1.5 outline-none"
              >
                <option value="ALL">전체 상태</option>
                {ALL_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {REQUEST_STATUS_META[st].label}
                  </option>
                ))}
              </select>
              <select
                value={sortBy}
                onChange={(e) => updateParams({ sort: e.target.value, page: "1" })}
                aria-label="정렬"
                className="rounded-md border hairline-strong bg-white px-2.5 py-1.5 outline-none"
              >
                <option value="latest">최신순</option>
                <option value="date">배포 예정일순</option>
                <option value="cost">비용 높은순</option>
              </select>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="tnum text-[#525866]">
                {filtered.length > 0
                  ? `전체 ${filtered.length}건 중 ${start + 1}–${Math.min(start + pageSize, filtered.length)}`
                  : "0건"}
              </span>
              <select
                value={pageSize}
                onChange={(e) => updateParams({ size: e.target.value, page: "1" })}
                aria-label="보기 개수"
                className="rounded-md border hairline-strong bg-white px-2.5 py-1.5 font-semibold outline-none"
              >
                <option value={10}>10개씩 보기</option>
                <option value={20}>20개씩 보기</option>
                <option value={50}>50개씩 보기</option>
              </select>
            </div>
          </div>

          {/* Active Filter Chips */}
          {hasFilters && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {statusFilter !== "ALL" && (
                <span className="rounded-md border hairline-strong bg-white px-2.5 py-1 font-medium">
                  상태: {REQUEST_STATUS_META[statusFilter].label}
                </span>
              )}
              {query.trim() && (
                <span className="rounded-md border hairline-strong bg-white px-2.5 py-1 font-medium">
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
          {selectedIds.size > 0 && (
            <div className="flex items-center justify-between rounded-lg bg-[#0F3D75] px-4 py-2.5 text-xs text-white">
              <span className="tnum font-semibold">{selectedIds.size}건 선택됨</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    deleteRequestsBulk(Array.from(selectedIds));
                    setSelectedIds(new Set());
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded bg-white/15 px-3 py-1 font-semibold hover:bg-white/25"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  선택 삭제
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="cursor-pointer px-2 py-1 opacity-80 hover:opacity-100"
                >
                  해제
                </button>
              </div>
            </div>
          )}

          {/* Data Table */}
          <div className="surface-panel overflow-x-auto">
            <table className="w-full min-w-[700px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b hairline bg-[#FAFAF8] text-[#525866]">
                  <th className="w-9 p-3">
                    <input
                      type="checkbox"
                      checked={pageItems.length > 0 && pageItems.every((r) => selectedIds.has(r.id))}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedIds(new Set(pageItems.map((r) => r.id)));
                        } else {
                          setSelectedIds(new Set());
                        }
                      }}
                    />
                  </th>
                  <th className="p-3 font-semibold">제목</th>
                  <th className="p-3 font-semibold">학과 · 요청자</th>
                  <th className="p-3 font-semibold">길이</th>
                  <th className="p-3 font-semibold">상태</th>
                  <th className="p-3 text-right font-semibold">비용</th>
                  <th className="p-3 text-right font-semibold">희망 배포일</th>
                  <th className="p-3 text-right font-semibold">작업</th>
                </tr>
              </thead>
              <tbody className="divide-y hairline">
                {pageItems.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-10 text-center text-[#525866]">
                      조건에 맞는 요청이 없어요.
                    </td>
                  </tr>
                ) : (
                  pageItems.map((r) => (
                    <tr key={r.id} className="hover:bg-[#F7F7F5]">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(r.id)}
                          onChange={(e) => {
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(r.id);
                              else next.delete(r.id);
                              return next;
                            });
                          }}
                        />
                      </td>
                      <td className="p-3">
                        <Link
                          href={getSmartRequestRoute(r)}
                          className="font-semibold text-[#111315] hover:text-[#0F3D75] hover:underline"
                        >
                          {r.title}
                        </Link>
                      </td>
                      <td className="p-3 text-[#525866]">
                        {r.dept} · {r.requesterName}
                      </td>
                      <td className="tnum p-3 text-[#525866]">
                        {r.durationSec}초 · v{r.currentVersion}
                      </td>
                      <td className="p-3">
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="tnum p-3 text-right">${r.totalCostUsd.toFixed(2)}</td>
                      <td className="tnum p-3 text-right text-[#525866]">{r.desiredPublishDate}</td>
                      <td className="p-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <Link
                            href={getSmartRequestRoute(r)}
                            className="font-semibold text-[#0F3D75] hover:underline"
                          >
                            {r.status === "DRAFT" || r.status === "REJECTED"
                              ? "수정"
                              : r.status === "PROPOSAL_READY"
                                ? "시안"
                                : r.status === "REVIEW_PENDING"
                                  ? "검수"
                                  : "보기"}
                          </Link>
                          {r.status === "QUEUED" && (
                            <button
                              type="button"
                              onClick={() => cancelRequest(r.id)}
                              className="cursor-pointer text-[#C81E1E] hover:underline"
                            >
                              취소
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="tnum flex items-center justify-center gap-1 pt-1 text-xs">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => updateParams({ page: String(safePage - 1) })}
                className="cursor-pointer rounded border hairline-strong bg-white px-2.5 py-1 disabled:opacity-40"
              >
                이전
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => updateParams({ page: String(p) })}
                  className={`cursor-pointer rounded border px-2.5 py-1 font-semibold ${
                    p === safePage
                      ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                      : "hairline-strong bg-white text-[#111315]"
                  }`}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => updateParams({ page: String(safePage + 1) })}
                className="cursor-pointer rounded border hairline-strong bg-white px-2.5 py-1 disabled:opacity-40"
              >
                다음
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: AUTO TRIGGERS (ADMIN ONLY) */}
      {activeTab === "triggers" && currentUser?.role === "ADMIN" && (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 text-xs text-[#525866]">
            <span>입시 일정 기준 D-n일에 요청을 자동 생성합니다.</span>
            <InfoTip text="입시 일정은 설정 → 입시 일정 탭에서 관리합니다. 활성화된 규칙만 실행됩니다." />
          </div>

          <div className="surface-panel overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b hairline bg-[#FAFAF8] text-[#525866]">
                  <th className="p-3 font-semibold">규칙명</th>
                  <th className="p-3 font-semibold">기준 일정</th>
                  <th className="p-3 font-semibold">실행 예정일</th>
                  <th className="p-3 font-semibold">길이</th>
                  <th className="p-3 font-semibold">활성</th>
                  <th className="p-3 text-right font-semibold">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y hairline">
                {triggers.map((t) => {
                  const sc = schedules.find((s) => s.id === t.scheduleId);
                  const runDate = sc ? subtractDays(sc.baseDate, t.offsetDays) : "-";
                  return (
                    <tr key={t.id} className="hover:bg-[#F7F7F5]">
                      <td className="p-3 font-semibold text-[#111315]">{t.name}</td>
                      <td className="tnum p-3 text-[#525866]">
                        {sc?.name ?? "-"} (D-{t.offsetDays})
                      </td>
                      <td className="tnum p-3 font-semibold text-[#0F3D75]">{runDate}</td>
                      <td className="tnum p-3 text-[#525866]">{t.durationSec}초</td>
                      <td className="p-3">
                        <button
                          type="button"
                          onClick={() => toggleTrigger(t.id)}
                          className={`cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            t.active
                              ? "bg-[#157347]/12 text-[#157347]"
                              : "bg-slate-200 text-[#525866]"
                          }`}
                        >
                          {t.active ? "ON" : "OFF"}
                        </button>
                      </td>
                      <td className="p-3 text-right">
                        <button
                          type="button"
                          onClick={() => deleteTrigger(t.id)}
                          className="cursor-pointer text-[#C81E1E] hover:underline"
                        >
                          삭제
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* New Auto-Trigger Modal */}
      {triggerModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setTriggerModalOpen(false)}
        >
          <form
            onSubmit={handleAddTrigger}
            onClick={(e) => e.stopPropagation()}
            className="surface-panel w-full max-w-md space-y-4 p-6 text-xs shadow-2xl"
          >
            <h3 className="text-base font-bold">자동 생성 규칙 추가</h3>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block font-semibold text-[#525866]">규칙명</label>
                <input
                  required
                  value={trigName}
                  onChange={(e) => setTrigName(e.target.value)}
                  placeholder="예: 정시 D-7 모집 안내"
                  className="w-full rounded-md border hairline-strong px-3 py-2 outline-none focus:border-[#0F3D75]"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="mb-1 block font-semibold text-[#525866]">기준 입시일정</label>
                  <select
                    value={trigScheduleId}
                    onChange={(e) => setTrigScheduleId(Number(e.target.value))}
                    className="w-full rounded-md border hairline-strong px-2.5 py-2 outline-none"
                  >
                    {schedules.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.baseDate})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#525866]">D-일수</label>
                  <input
                    type="number"
                    min={0}
                    max={90}
                    value={trigOffset}
                    onChange={(e) => setTrigOffset(Number(e.target.value))}
                    className="tnum w-full rounded-md border hairline-strong px-2.5 py-2 outline-none"
                  />
                </div>
              </div>

              {selectedSchedule && (
                <div className="tnum rounded-md bg-[#F0EFEA] px-3 py-2 text-[#111315]">
                  자동 실행 예정일:{" "}
                  <strong className="text-[#0F3D75]">
                    {subtractDays(selectedSchedule.baseDate, trigOffset)}
                  </strong>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block font-semibold text-[#525866]">길이</label>
                  <select
                    value={trigDur}
                    onChange={(e) => setTrigDur(Number(e.target.value) as VideoDurationSec)}
                    className="w-full rounded-md border hairline-strong px-2.5 py-2"
                  >
                    <option value={15}>15초</option>
                    <option value={20}>20초</option>
                    <option value={30}>30초</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#525866]">목소리</label>
                  <select
                    value={trigVoice}
                    onChange={(e) => setTrigVoice(e.target.value)}
                    className="w-full rounded-md border hairline-strong px-2.5 py-2"
                  >
                    {TTS_VOICES.map((v) => (
                      <option key={v.code} value={v.code}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTriggerModalOpen(false)}
                className="cursor-pointer rounded-md border hairline-strong px-3 py-1.5 font-semibold"
              >
                취소
              </button>
              <button
                type="submit"
                className="cursor-pointer rounded-md bg-[#0F3D75] px-4 py-1.5 font-semibold text-white"
              >
                저장
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function RequestsAndTriggersPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-[#525866]">불러오는 중…</div>}>
      <RequestsPageInner />
    </Suspense>
  );
}
