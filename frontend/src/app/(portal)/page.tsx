"use client";

import { ArrowRight, Calendar, LayoutGrid, List, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { getSmartRequestRoute } from "@/components/layout/command-palette";
import { StatusBadge } from "@/components/requests/status-badge";
import { InfoTip } from "@/components/ui/info-tip";
import { VideoThumbnail } from "@/components/ui/video-thumbnail";
import { useAppStore } from "@/lib/mock-store";
import {
  diffDaysFromTodayKst,
  formatDDay,
  formatDurationTimecode,
  formatKrwApprox,
  formatUsd,
} from "@/lib/utils/date";

export default function DashboardPage() {
  const { currentUser, requests, schedules, triggers, policy } = useAppStore();
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const visibleRequests = useMemo(() => {
    if (currentUser?.role === "REQUESTER") {
      return requests.filter((r) => r.requesterId === currentUser.id);
    }
    return requests;
  }, [requests, currentUser]);

  const counts = useMemo(() => {
    const generating = visibleRequests.filter(
      (r) => r.status === "GENERATING" || r.status === "QUEUED",
    ).length;
    const review = visibleRequests.filter((r) => r.status === "REVIEW_PENDING").length;
    const rejected = visibleRequests.filter((r) => r.status === "REJECTED").length;
    const failed = visibleRequests.filter((r) => r.status === "FAILED").length;
    const publishPending = visibleRequests.filter(
      (r) => r.status === "PUBLISH_PENDING" || r.status === "PUBLISH_SCHEDULED",
    ).length;
    const published = visibleRequests.filter((r) => r.status === "PUBLISHED").length;
    const monthlyCost = requests.reduce((sum, r) => sum + r.totalCostUsd, 0);
    return { generating, review, rejected, failed, publishPending, published, monthlyCost };
  }, [visibleRequests, requests]);

  // 기준일자 오름차순 정렬 + 오늘(KST) 이후 가장 가까운 일정 강조
  const sortedSchedules = useMemo(() => {
    return [...schedules].sort((a, b) => a.baseDate.localeCompare(b.baseDate));
  }, [schedules]);

  const nextScheduleId = useMemo(() => {
    const upcoming = sortedSchedules.find((s) => diffDaysFromTodayKst(s.baseDate) >= 0);
    return upcoming?.id ?? null;
  }, [sortedSchedules]);

  const recentEight = visibleRequests.slice(0, 8);
  const totalPipeline = Math.max(
    1,
    counts.generating + counts.review + counts.publishPending + counts.published,
  );
  const budgetPct = Math.min(
    100,
    Math.round((counts.monthlyCost / Math.max(1, policy.monthlyBudgetUsd)) * 100),
  );

  const actionFocus = useMemo(() => {
    if (currentUser?.role === "REVIEWER") {
      const target = visibleRequests.find((r) => r.status === "REVIEW_PENDING");
      return {
        headline: `검수 대기 ${counts.review}건`,
        cta: target ? "바로 검수하기" : "목록 보기",
        href: target ? `/requests/${target.id}/review` : "/requests?status=REVIEW_PENDING",
      };
    }
    if (currentUser?.role === "ADMIN") {
      const failed = visibleRequests.find((r) => r.status === "FAILED");
      if (failed) {
        return {
          headline: `재시도 필요 ${counts.failed}건 · 검수 대기 ${counts.review}건`,
          cta: "실패 작업 확인",
          href: `/requests/${failed.id}/progress`,
        };
      }
      return {
        headline: `검수 대기 ${counts.review}건 · 배포 대기 ${counts.publishPending}건`,
        cta: "제작 현황",
        href: "/requests",
      };
    }
    const rejected = visibleRequests.find((r) => r.status === "REJECTED");
    if (rejected) {
      return {
        headline: `수정 요청 ${counts.rejected}건 · 만드는 중 ${counts.generating}건`,
        cta: "수정하러 가기",
        href: `/requests/${rejected.id}/edit`,
      };
    }
    return {
      headline: `내 요청 ${visibleRequests.length}건 · 완료 ${counts.published}건`,
      cta: "새 영상 만들기",
      href: "/requests/new",
    };
  }, [currentUser, visibleRequests, counts]);

  return (
    <div className="space-y-8">
      {/* Top 2-Column Command Band */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left 7 cols: Unified Pipeline Summary + Urgent Action */}
        <div className="surface-panel flex flex-col justify-between p-6 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-[#525965]">
                {currentUser?.dept} · {currentUser?.name}님
              </div>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#111418] sm:text-[26px]">
                {actionFocus.headline}
              </h1>
            </div>
            <Link
              href={actionFocus.href}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F3D75] px-4 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C]"
            >
              <span>{actionFocus.cta}</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {/* Integrated 4-stage metrics with clean light dividers + bottom stage ratio bar */}
          <div className="mt-6 overflow-hidden rounded-xl border hairline bg-[#F9F9F7]">
            <div className="grid grid-cols-2 divide-y divide-hairline sm:grid-cols-4 sm:divide-x sm:divide-y-0">
              {[
                {
                  status: "GENERATING" as const,
                  count: counts.generating,
                  href: "/requests?status=GENERATING",
                },
                {
                  status: "REVIEW_PENDING" as const,
                  count: counts.review,
                  href: "/requests?status=REVIEW_PENDING",
                },
                {
                  status: "PUBLISH_PENDING" as const,
                  count: counts.publishPending,
                  href: "/requests?status=PUBLISH_PENDING",
                },
                {
                  status: "PUBLISHED" as const,
                  count: counts.published,
                  href: "/requests?status=PUBLISHED",
                },
              ].map((m, idx) => (
                <Link
                  key={m.status}
                  href={m.href}
                  className={`group flex flex-col justify-between p-4 transition hover:bg-white ${
                    idx % 2 === 1 ? "border-l hairline sm:border-l-0" : ""
                  }`}
                >
                  <StatusBadge status={m.status} />
                  <div className="tnum mt-3 flex items-baseline gap-1">
                    <span className="text-3xl font-bold tracking-tight text-[#111418] group-hover:text-[#0F3D75]">
                      {m.count}
                    </span>
                    <span className="text-[13px] text-[#525965]">건</span>
                  </div>
                </Link>
              ))}
            </div>
            <div className="flex h-1.5 w-full bg-[#ECEBE5]">
              <div
                style={{ width: `${(counts.generating / totalPipeline) * 100}%` }}
                className="bg-[#0F3D75]"
              />
              <div
                style={{ width: `${(counts.review / totalPipeline) * 100}%` }}
                className="bg-[#D97706]"
              />
              <div
                style={{ width: `${(counts.publishPending / totalPipeline) * 100}%` }}
                className="bg-[#0D9488]"
              />
              <div
                style={{ width: `${(counts.published / totalPipeline) * 100}%` }}
                className="bg-[#157347]"
              />
            </div>
          </div>

          {/* Admin monthly budget footer */}
          {currentUser?.role === "ADMIN" && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t hairline pt-4 text-[13px] text-[#525965]">
              <div className="flex items-center gap-1.5">
                <span className="font-medium">월간 AI 비용</span>
                <InfoTip text="이번 달 누적 AI 생성 비용입니다. 설정 화면에서 요청당 상한과 월 예산을 조정할 수 있습니다." />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="h-1.5 w-28 overflow-hidden rounded-full bg-[#ECEBE5]">
                  <div
                    className="h-full rounded-full bg-[#0F3D75]"
                    style={{ width: `${budgetPct}%` }}
                  />
                </div>
                <span className="tnum whitespace-nowrap">
                  <strong className="text-[#111418]">{formatUsd(counts.monthlyCost)}</strong> /{" "}
                  {formatUsd(policy.monthlyBudgetUsd)} ({budgetPct}% ·{" "}
                  {formatKrwApprox(counts.monthlyCost)})
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Right 5 cols: 2027 Admission Timeline Rail */}
        <div className="surface-panel flex flex-col justify-between p-6 lg:col-span-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-base font-bold text-[#111418]">
              <Calendar className="h-4 w-4 text-[#0F3D75]" />
              <span>2027 입시 일정</span>
              <InfoTip
                align="right"
                text="등록된 입시 일정의 D-n일에 맞춰 홍보영상 제작 요청이 자동 생성됩니다."
              />
            </div>
            {currentUser?.role === "ADMIN" && (
              <Link
                href="/requests?tab=triggers"
                className="whitespace-nowrap text-[13px] font-semibold text-[#0F3D75] hover:underline"
              >
                규칙 관리 →
              </Link>
            )}
          </div>

          <ol className="mt-4 space-y-2.5">
            {sortedSchedules.map((sc) => {
              const linked = triggers.filter((t) => t.scheduleId === sc.id && t.active).length;
              const diff = diffDaysFromTodayKst(sc.baseDate);
              const isPast = diff < 0;
              const isNext = sc.id === nextScheduleId;
              return (
                <li
                  key={sc.id}
                  className={`flex items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 ${
                    isNext
                      ? "border border-[#0F3D75]/20 bg-[#0F3D75]/[0.05]"
                      : isPast
                        ? "border hairline bg-[#FAF9F7] opacity-60"
                        : "border hairline bg-[#FAF9F7]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`tnum shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-bold ${
                        isNext
                          ? "bg-[#0F3D75] text-white"
                          : "bg-[#ECEBE5] text-[#525965]"
                      }`}
                    >
                      {formatDDay(sc.baseDate)}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[#111418]">
                        {sc.name}
                      </div>
                      <div className="tnum text-xs text-[#525965]">자동 규칙 {linked}건</div>
                    </div>
                  </div>
                  <span className="tnum shrink-0 whitespace-nowrap text-[13px] font-medium text-[#525965]">
                    {sc.baseDate.slice(5)}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {/* Recent Videos Gallery */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-baseline gap-3">
            <h2 className="text-lg font-bold tracking-tight text-[#111418]">최근 영상</h2>
            <Link
              href="/requests"
              className="text-[13px] font-semibold text-[#525965] hover:text-[#0F3D75]"
            >
              전체 보기 →
            </Link>
          </div>
          <div className="inline-flex rounded-lg bg-[#ECEBE5] p-1 text-[13px]">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              aria-label="썸네일 보기"
              className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 font-semibold ${
                viewMode === "grid" ? "bg-white text-[#111418] shadow-xs" : "text-[#525965]"
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
              <span>썸네일</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              aria-label="목록 보기"
              className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 font-semibold ${
                viewMode === "list" ? "bg-white text-[#111418] shadow-xs" : "text-[#525965]"
              }`}
            >
              <List className="h-4 w-4" />
              <span>목록</span>
            </button>
          </div>
        </div>

        {recentEight.length === 0 ? (
          <div className="surface-panel flex flex-col items-center justify-center gap-3 py-16 text-center">
            <div className="text-base font-semibold text-[#525965]">아직 등록된 요청이 없어요</div>
            {currentUser?.role !== "REVIEWER" && (
              <Link
                href="/requests/new"
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white"
              >
                <Plus className="h-4 w-4" />
                첫 영상 만들기
              </Link>
            )}
          </div>
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {recentEight.map((r) => (
              <Link
                key={r.id}
                href={getSmartRequestRoute(r, currentUser?.role)}
                className="surface-panel surface-card-hover group flex flex-col overflow-hidden"
              >
                <VideoThumbnail
                  seed={r.id}
                  baseColor={r.thumbColor}
                  durationSec={r.durationSec}
                  version={r.currentVersion}
                  dept={r.dept}
                />
                <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                  <h3 className="line-clamp-2 text-[15px] leading-snug font-bold text-[#111418] group-hover:text-[#0F3D75]">
                    {r.title}
                  </h3>
                  <div className="flex items-center justify-between border-t hairline pt-3">
                    <StatusBadge status={r.status} />
                    <span className="tnum whitespace-nowrap text-xs text-[#525965]">
                      {r.updatedAt}
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="surface-panel divide-y divide-hairline">
            {recentEight.map((r) => (
              <Link
                key={r.id}
                href={getSmartRequestRoute(r, currentUser?.role)}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition hover:bg-[#FAF9F7]"
              >
                <div className="flex min-w-0 items-center gap-4">
                  <div className="w-24 shrink-0 overflow-hidden rounded-md">
                    <VideoThumbnail
                      seed={r.id}
                      baseColor={r.thumbColor}
                      durationSec={r.durationSec}
                      compact
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-[15px] font-bold text-[#111418]">{r.title}</div>
                    <div className="tnum mt-0.5 text-[13px] text-[#525965]">
                      {r.dept} · {formatDurationTimecode(r.durationSec)} · v{r.currentVersion}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-5">
                  <StatusBadge status={r.status} />
                  <span className="tnum whitespace-nowrap text-[13px] text-[#525965]">
                    {r.updatedAt}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
