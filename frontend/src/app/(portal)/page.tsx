"use client";

import { LayoutGrid, List, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { getSmartRequestRoute } from "@/components/layout/command-palette";
import { StatusBadge } from "@/components/requests/status-badge";
import { InfoTip } from "@/components/ui/info-tip";
import { useAppStore } from "@/lib/mock-store";

function calcDDay(dateStr: string): string {
  const base = new Date(`${dateStr}T00:00:00`);
  const today = new Date("2026-12-03T00:00:00");
  const diff = Math.round((base.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diff === 0) return "D-DAY";
  return diff > 0 ? `D-${diff}` : `D+${Math.abs(diff)}`;
}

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
    return {
      generating: visibleRequests.filter((r) => r.status === "GENERATING" || r.status === "QUEUED")
        .length,
      review: visibleRequests.filter((r) => r.status === "REVIEW_PENDING").length,
      rejected: visibleRequests.filter((r) => r.status === "REJECTED").length,
      failed: visibleRequests.filter((r) => r.status === "FAILED").length,
      publishPending: visibleRequests.filter((r) => r.status === "PUBLISH_PENDING").length,
      published: visibleRequests.filter((r) => r.status === "PUBLISHED").length,
      monthlyCost: requests.reduce((sum, r) => sum + r.totalCostUsd, 0),
    };
  }, [visibleRequests, requests]);

  const recentTen = visibleRequests.slice(0, 8);

  const actionFocus = useMemo(() => {
    if (currentUser?.role === "REVIEWER") {
      const target = visibleRequests.find((r) => r.status === "REVIEW_PENDING");
      return {
        text: `검수 대기 ${counts.review}건`,
        cta: target ? "바로 검수하기" : "목록 보기",
        href: target ? `/requests/${target.id}/review` : "/requests?status=REVIEW_PENDING",
      };
    }
    if (currentUser?.role === "ADMIN") {
      const failed = visibleRequests.find((r) => r.status === "FAILED");
      if (failed) {
        return {
          text: `재시도 필요 ${counts.failed}건 · 검수 대기 ${counts.review}건`,
          cta: "실패 작업 확인",
          href: `/requests/${failed.id}/progress`,
        };
      }
      return {
        text: `검수 대기 ${counts.review}건 · 배포 대기 ${counts.publishPending}건`,
        cta: "제작 현황",
        href: "/requests",
      };
    }
    const rejected = visibleRequests.find((r) => r.status === "REJECTED");
    if (rejected) {
      return {
        text: `수정 요청 ${counts.rejected}건 · 만드는 중 ${counts.generating}건`,
        cta: "수정하러 가기",
        href: `/requests/${rejected.id}/edit`,
      };
    }
    return {
      text: `내 요청 ${visibleRequests.length}건 · 완료 ${counts.published}건`,
      cta: "새 영상 만들기",
      href: "/requests/new",
    };
  }, [currentUser, visibleRequests, counts]);

  return (
    <div className="space-y-6">
      {/* Minimal Priority Header */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#111315]">
            {currentUser?.name}님, {actionFocus.text}
          </h1>
        </div>
        <div className="flex items-center gap-2 text-xs">
          {currentUser?.role === "ADMIN" && (
            <span className="tnum inline-flex items-center gap-1.5 rounded-md bg-[#F0EFEA] px-2.5 py-1.5 text-[#525866]">
              <span>월 비용</span>
              <strong className="text-[#111315]">${counts.monthlyCost.toFixed(2)}</strong>
              <span>/ ${policy.monthlyBudgetUsd}</span>
              <InfoTip
                align="right"
                text="이번 달 누적 AI 생성 비용입니다. 설정 화면에서 요청당 상한을 조정할 수 있습니다."
              />
            </span>
          )}
          <Link
            href={actionFocus.href}
            className="rounded-md bg-[#0F3D75] px-3.5 py-1.5 font-semibold text-white transition hover:bg-[#0A2E5C]"
          >
            {actionFocus.cta}
          </Link>
        </div>
      </div>

      {/* Compact Status Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Link
          href="/requests?status=GENERATING"
          className="surface-panel p-4 transition hover:border-[#0F3D75]/40"
        >
          <StatusBadge status="GENERATING" />
          <div className="tnum mt-2 text-2xl font-bold">{counts.generating}</div>
        </Link>
        <Link
          href="/requests?status=REVIEW_PENDING"
          className="surface-panel p-4 transition hover:border-[#0F3D75]/40"
        >
          <StatusBadge status="REVIEW_PENDING" />
          <div className="tnum mt-2 text-2xl font-bold">{counts.review}</div>
        </Link>
        <Link
          href="/requests?status=PUBLISH_PENDING"
          className="surface-panel p-4 transition hover:border-[#0F3D75]/40"
        >
          <StatusBadge status="PUBLISH_PENDING" />
          <div className="tnum mt-2 text-2xl font-bold">{counts.publishPending}</div>
        </Link>
        <Link
          href="/requests?status=PUBLISHED"
          className="surface-panel p-4 transition hover:border-[#0F3D75]/40"
        >
          <StatusBadge status="PUBLISHED" />
          <div className="tnum mt-2 text-2xl font-bold">{counts.published}</div>
        </Link>
      </div>

      {/* 2027 CNSU Admission Timeline Ruler */}
      <section className="surface-panel p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#111315]">
            <span>2027 입시 일정</span>
            <InfoTip text="등록된 입시 일정의 D-n일에 맞춰 홍보영상 요청이 자동 생성됩니다." />
          </div>
          {currentUser?.role === "ADMIN" && (
            <Link href="/requests?tab=triggers" className="text-xs font-semibold text-[#0F3D75] hover:underline">
              규칙 관리 →
            </Link>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {schedules.map((sc, idx) => {
            const linked = triggers.filter((t) => t.scheduleId === sc.id && t.active).length;
            return (
              <div
                key={sc.id}
                className={`rounded-md p-3 text-xs ${
                  idx === 0
                    ? "border-l-2 border-[#0F3D75] bg-[#F0EFEA]"
                    : "border hairline bg-white"
                }`}
              >
                <div className="tnum flex items-center justify-between">
                  <span className={idx === 0 ? "font-bold text-[#0F3D75]" : "text-[#525866]"}>
                    {calcDDay(sc.baseDate)}
                  </span>
                  <span className="text-[#525866]">{sc.baseDate.slice(5)}</span>
                </div>
                <div className="mt-1 truncate font-semibold text-[#111315]">{sc.name}</div>
                <div className="tnum mt-0.5 text-[11px] text-[#525866]">
                  자동 규칙 {linked}건
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Recent Videos Archive (Grid / List Toggle) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-bold text-[#111315]">최근 영상</h2>
            <Link href="/requests" className="text-xs font-semibold text-[#525866] hover:text-[#0F3D75]">
              전체 보기 →
            </Link>
          </div>
          <div className="inline-flex rounded-md bg-[#F0EFEA] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              aria-label="썸네일 보기"
              className={`inline-flex cursor-pointer items-center gap-1 rounded px-2.5 py-1 font-semibold ${
                viewMode === "grid" ? "bg-white text-[#111315] shadow-xs" : "text-[#525866]"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">썸네일</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              aria-label="목록 보기"
              className={`inline-flex cursor-pointer items-center gap-1 rounded px-2.5 py-1 font-semibold ${
                viewMode === "list" ? "bg-white text-[#111315] shadow-xs" : "text-[#525866]"
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">목록</span>
            </button>
          </div>
        </div>

        {recentTen.length === 0 ? (
          <div className="surface-panel flex flex-col items-center justify-center gap-3 py-12 text-center">
            <div className="text-sm font-semibold text-[#525866]">아직 등록된 요청이 없어요</div>
            <Link
              href="/requests/new"
              className="inline-flex items-center gap-1 rounded-md bg-[#0F3D75] px-4 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              첫 영상 만들기
            </Link>
          </div>
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {recentTen.map((r) => (
              <Link
                key={r.id}
                href={getSmartRequestRoute(r)}
                className="surface-panel group overflow-hidden transition hover:border-[#0F3D75]/40"
              >
                <div
                  className="flex aspect-video flex-col justify-between p-3 text-white"
                  style={{ backgroundColor: r.thumbColor }}
                >
                  <div className="tnum flex items-center justify-between text-[11px] text-white/80">
                    <span>{r.dept}</span>
                    <span>
                      {r.durationSec}초 · v{r.currentVersion}
                    </span>
                  </div>
                  <div className="line-clamp-2 text-xs leading-snug font-bold">{r.title}</div>
                </div>
                <div className="flex items-center justify-between p-3 text-xs">
                  <StatusBadge status={r.status} />
                  <span className="tnum text-[11px] text-[#525866]">{r.updatedAt}</span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="surface-panel divide-y hairline text-xs">
            {recentTen.map((r) => (
              <Link
                key={r.id}
                href={getSmartRequestRoute(r)}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition hover:bg-[#F7F7F5]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="aspect-video w-14 shrink-0 rounded"
                    style={{ backgroundColor: r.thumbColor }}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[#111315]">{r.title}</div>
                    <div className="tnum text-[#525866]">
                      {r.dept} · {r.durationSec}초 · v{r.currentVersion}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <StatusBadge status={r.status} />
                  <span className="tnum text-[#525866]">{r.updatedAt}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
