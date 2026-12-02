"use client";

import { Check, Copy, Download } from "lucide-react";
import { useMemo, useState } from "react";

import { InfoTip } from "@/components/ui/info-tip";
import { useAppStore } from "@/lib/mock-store";
import { downloadCsv } from "@/lib/utils/csv";

const PUB_STATUS_META = {
  SCHEDULED: { label: "예약됨", dot: "#0F3D75" },
  PUBLISHED: { label: "배포 완료", dot: "#157347" },
  FAILED: { label: "실패", dot: "#C81E1E" },
  CANCELED: { label: "취소", dot: "#9CA3AF" },
} as const;

export default function PublicationsPage() {
  const { currentUser, requests, publications, publishRequest, cancelPublication, showToast } =
    useAppStore();

  const pendingList = useMemo(
    () => requests.filter((r) => r.status === "PUBLISH_PENDING"),
    [requests],
  );

  const [selectedReqId, setSelectedReqId] = useState<number | null>(pendingList[0]?.id ?? null);
  const [mode, setMode] = useState<"IMMEDIATE" | "SCHEDULED">("IMMEDIATE");
  const [scheduledAt, setScheduledAt] = useState("2026-12-15T09:00");
  const [copiedId, setCopiedId] = useState<number | null>(null);

  // History toolbar (10/20/50 + search)
  const [query, setQuery] = useState("");
  const [pageSize, setPageSize] = useState<10 | 20 | 50>(10);
  const [page, setPage] = useState(1);

  const filteredPubs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return publications;
    return publications.filter((p) => `${p.requestTitle} ${p.dept}`.toLowerCase().includes(q));
  }, [publications, query]);

  const totalPages = Math.max(1, Math.ceil(filteredPubs.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const pagePubs = filteredPubs.slice(start, start + pageSize);

  const activeTargetId =
    selectedReqId && pendingList.some((r) => r.id === selectedReqId)
      ? selectedReqId
      : pendingList[0]?.id ?? null;

  const copyUrl = async (id: number, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // fallback
    }
    setCopiedId(id);
    showToast("게시용 URL을 복사했어요.");
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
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
    showToast("배포 이력 CSV를 다운로드했어요.");
  };

  const canManage = currentUser?.role === "ADMIN";

  return (
    <div className="space-y-7">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-[#111418]">배포 관리</h1>
          <InfoTip text="검수 승인된 영상을 홈페이지 게시용 URL로 발행하거나 MP4 파일로 내려받습니다. YouTube·Instagram 자동 업로드는 2차 연동 예정입니다." />
        </div>
        <button
          type="button"
          onClick={handleCsvExport}
          className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold hover:bg-[#ECEBE5]"
        >
          <Download className="h-4 w-4" />
          이력 CSV
        </button>
      </div>

      {/* Pending Publications + Execution Panel */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="surface-panel p-6 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between text-base">
            <span className="font-bold text-[#111418]">배포 대기 ({pendingList.length})</span>
          </div>
          {pendingList.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#525965]">
              승인되어 배포 대기 중인 영상이 없어요.
            </div>
          ) : (
            <div className="divide-y hairline text-sm">
              {pendingList.map((r) => {
                const selected = r.id === activeTargetId;
                return (
                  <div
                    key={r.id}
                    onClick={() => setSelectedReqId(r.id)}
                    className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3.5 py-3.5 transition ${
                      selected ? "bg-[#0F3D75]/[0.06]" : "hover:bg-[#FAF9F7]"
                    }`}
                  >
                    <div className="flex items-center gap-3.5">
                      <input type="radio" checked={selected} readOnly className="h-4 w-4 accent-[#0F3D75]" />
                      <div>
                        <div className="font-semibold text-[#111418]">{r.title}</div>
                        <div className="tnum mt-0.5 text-[13px] text-[#525965]">
                          {r.dept} · {r.durationSec}초 · v{r.currentVersion}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        showToast(`‘${r.title}.mp4’ 다운로드를 시작했어요.`);
                      }}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-[13px] font-semibold hover:bg-[#ECEBE5]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      MP4
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Publish Action Box */}
        <div className="surface-panel space-y-5 p-6 text-sm lg:col-span-5">
          <div className="text-base font-bold text-[#111418]">배포 설정</div>

          <div className="space-y-2">
            <div className="text-[13px] font-semibold text-[#525965]">채널</div>
            <label className="flex items-center gap-2.5 rounded-lg border hairline-strong bg-[#FAF9F7] px-3.5 py-2.5 font-semibold">
              <input type="checkbox" checked readOnly className="h-4 w-4 accent-[#0F3D75]" />
              <span>대학 홈페이지 (URL 발행)</span>
            </label>
            <div className="flex items-center justify-between rounded-lg border hairline px-3.5 py-2.5 text-[#9CA3AF]">
              <span>YouTube · Instagram</span>
              <span className="text-xs">2차 예정</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-[13px] font-semibold text-[#525965]">일정</div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setMode("IMMEDIATE")}
                className={`h-10 cursor-pointer rounded-lg border font-semibold ${
                  mode === "IMMEDIATE"
                    ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                    : "hairline-strong bg-white hover:bg-[#FAF9F7]"
                }`}
              >
                즉시 배포
              </button>
              <button
                type="button"
                onClick={() => setMode("SCHEDULED")}
                className={`h-10 cursor-pointer rounded-lg border font-semibold ${
                  mode === "SCHEDULED"
                    ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                    : "hairline-strong bg-white hover:bg-[#FAF9F7]"
                }`}
              >
                예약 배포
              </button>
            </div>
            {mode === "SCHEDULED" && (
              <input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="tnum h-10 w-full rounded-lg border hairline-strong px-3.5 outline-none"
              />
            )}
          </div>

          <button
            type="button"
            disabled={!activeTargetId || !canManage}
            onClick={() => {
              if (!activeTargetId) return;
              publishRequest(
                activeTargetId,
                mode,
                mode === "SCHEDULED" ? scheduledAt.replace("T", " ") : null,
              );
            }}
            className="h-11 w-full cursor-pointer rounded-lg bg-[#0F3D75] font-semibold text-white shadow-xs hover:bg-[#0A2E5C] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {canManage
              ? mode === "IMMEDIATE"
                ? "URL 발행 · 배포 실행"
                : "예약 배포 등록"
              : "관리자만 배포할 수 있어요"}
          </button>
        </div>
      </div>

      {/* Publication History (10 / 20 / 50 + Copy URL + Cancel) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="flex items-center gap-3">
            <span className="text-lg font-bold tracking-tight text-[#111418]">배포 이력</span>
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="콘텐츠·학과 검색"
              className="h-10 w-56 rounded-lg border hairline-strong bg-white px-3.5 text-sm outline-none focus:border-[#0F3D75]"
            />
          </div>
          <div className="flex items-center gap-3">
            <span className="tnum text-[13px] text-[#525965]">
              전체 {filteredPubs.length}건 중 {filteredPubs.length ? start + 1 : 0}–
              {Math.min(start + pageSize, filteredPubs.length)}
            </span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value) as 10 | 20 | 50);
                setPage(1);
              }}
              className="h-10 rounded-lg border hairline-strong bg-white px-3 text-sm font-semibold outline-none"
            >
              <option value={10}>10개씩 보기</option>
              <option value={20}>20개씩 보기</option>
              <option value={50}>50개씩 보기</option>
            </select>
          </div>
        </div>

        <div className="surface-panel overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b hairline bg-[#FAF9F7] text-[13px] text-[#525965]">
                <th className="px-4 py-3.5 font-semibold">콘텐츠명</th>
                <th className="px-4 py-3.5 font-semibold">채널</th>
                <th className="px-4 py-3.5 font-semibold">일시</th>
                <th className="px-4 py-3.5 font-semibold">상태</th>
                <th className="px-4 py-3.5 text-right font-semibold">링크 · 작업</th>
              </tr>
            </thead>
            <tbody className="divide-y hairline">
              {pagePubs.map((p) => {
                const st = PUB_STATUS_META[p.status];
                return (
                  <tr key={p.id} className="hover:bg-[#FAF9F7]">
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-[#111418]">{p.requestTitle}</div>
                      <div className="text-xs text-[#525965]">{p.dept}</div>
                    </td>
                    <td className="px-4 py-3.5 text-[13px] text-[#525965]">홈페이지</td>
                    <td className="tnum px-4 py-3.5 text-[13px] text-[#525965]">
                      {p.publishedAt ?? p.scheduledAt ?? "-"}
                    </td>
                    <td className="px-4 py-3.5 text-[13px]">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: st.dot }} />
                        {st.label}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right text-[13px]">
                      <div className="inline-flex items-center gap-2.5">
                        {p.externalUrl && (
                          <button
                            type="button"
                            onClick={() => copyUrl(p.id, p.externalUrl!)}
                            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-2.5 font-semibold hover:bg-[#ECEBE5]"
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
                        {p.status === "SCHEDULED" && canManage && (
                          <button
                            type="button"
                            onClick={() => cancelPublication(p.id)}
                            className="cursor-pointer font-semibold text-[#C81E1E] hover:underline"
                          >
                            취소
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="tnum flex justify-center gap-1.5 text-[13px]">
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPage(p)}
                className={`h-9 min-w-9 cursor-pointer rounded-lg border px-3 font-semibold ${
                  p === safePage
                    ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                    : "hairline-strong bg-white hover:bg-[#FAF9F7]"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
