"use client";

/**
 * [화면 S02] 홈 대시보드 (`DashboardPage`)
 *
 * - 로그인 후 가장 먼저 진입하는 포털 메인 화면이다.
 * - 연결 스토어/유틸:
 *   - `useAppStore`: `currentUser`, `requests`, `schedules`, `triggers`, `policy`,
 *     `dashboardSummary`, `domainHydrating`, `domainSyncError`, `refreshServerData`
 *   - `getSmartRequestRoute`: 최근 영상 카드/행 클릭 시 상태·권한에 맞는 화면(스튜디오/진행/검수)으로 이동
 *   - `canViewRequest`, `hasRolePermission`, `classifyRequestGroup`: 역할별 열람 범위 및 CTA 분기
 * - 화면 구성:
 *   1. 상단 2열 커맨드 밴드: 좌측(7열) 역할별 최우선 액션 + 4단계 파이프라인 KPI + 관리자 월간 AI 예산 바(비관리자는 이용 가이드),
 *      우측(5열) 2027 입시 일정 D-Day 타임라인 및 활성 초안 예약 건수
 *   2. 하단 최근 영상 갤러리: 최근 수정순 최대 8건을 카드 보기/목록 보기로 전환해 탐색
 */

import { ArrowRight, Calendar, LayoutGrid, List, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { getSmartRequestRoute } from "@/components/layout/command-palette";
import { StatusBadge } from "@/components/requests/status-badge";
import { InfoTip } from "@/components/ui/info-tip";
import { VideoThumbnail } from "@/components/ui/video-thumbnail";
import { resolveRequestThumbnailUrl } from "@/lib/config";
import {
  canViewRequest,
  useAdminDomain,
  useAppActions,
  useAuthPolicy,
  useRequestsStore,
} from "@/lib/mock-store";
import { classifyRequestGroup, hasRolePermission } from "@/lib/utils/permissions";
import {
  EXCHANGE_RATE_LABEL,
  diffDaysFromTodayKst,
  formatDDay,
  formatDurationTimecode,
  formatKrwApprox,
  formatScheduleDate,
  formatShortDate,
  formatUsd,
  getCurrentKstMonthStr,
} from "@/lib/utils/date";

// ============================================================================
// 1. 홈 대시보드 메인 컴포넌트 & 서버 데이터 동기화
// ============================================================================

export default function DashboardPage() {
  const { currentUser, isMockMode, policy } = useAuthPolicy();
  const { requests, dashboardSummary, domainHydrating, domainSyncError } = useRequestsStore();
  const { schedules, triggers } = useAdminDomain();
  const { refreshServerData } = useAppActions();
  // 하단 '최근 영상' 영역의 카드/목록 보기 모드 상태
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  // 실백엔드 연동 시 홈 진입마다 최신 대시보드 요약·요청 목록을 동기화
  // (초기 비밀번호 강제 변경 대상 계정은 비밀번호 변경 완료 전까지 불필요한 조회 생략)
  const currentUserId = currentUser?.id;
  const mustChangePw = currentUser?.mustChangePassword;
  useEffect(() => {
    if (isMockMode || !currentUserId || mustChangePw) return;
    void refreshServerData();
  }, [isMockMode, currentUserId, mustChangePw, refreshServerData]);

  // ============================================================================
  // 2. 열람 가능 요청 필터링 · 4단계 KPI 집계 · 입시 일정 타임라인 정렬
  // ============================================================================

  // 현재 사용자 역할·부서 정책에 따라 열람 가능한 요청만 최근 수정순(동률 시 최신 ID순)으로 정렬
  const visibleRequests = useMemo(() => {
    const base = requests.filter((r) => canViewRequest(r, currentUser, policy));
    return [...base].sort(
      (a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || "") || b.id - a.id,
    );
  }, [requests, currentUser, policy]);

  const canCreateRequest = hasRolePermission(currentUser?.role, "createRequest", policy);
  const canReviewVideo = hasRolePermission(currentUser?.role, "reviewVideo", policy);

  // 상단 4단계 KPI 및 월간 비용 집계:
  // 백엔드 집계 요약(`dashboardSummary`)이 있으면 서버 권위 값을 우선 사용하고,
  // 목업 모드이거나 요약 응답 전에는 로컬 요청 목록으로 동일 기준 폴백 계산한다.
  const counts = useMemo(() => {
    const localGenerating = visibleRequests.filter((r) => r.status === "GENERATING").length;
    const queued = visibleRequests.filter((r) => r.status === "QUEUED").length;
    const localReview = visibleRequests.filter((r) => r.status === "REVIEW_PENDING").length;
    const rejected = visibleRequests.filter((r) => r.status === "REJECTED").length;
    const localFailed = visibleRequests.filter((r) => r.status === "FAILED").length;
    const localPublishPending = visibleRequests.filter((r) => r.status === "PUBLISH_PENDING").length;
    const publishScheduled = visibleRequests.filter((r) => r.status === "PUBLISH_SCHEDULED").length;
    const localPublished = visibleRequests.filter((r) => r.status === "PUBLISHED").length;
    const draftOrProposal = visibleRequests.filter(
      (r) => classifyRequestGroup(r.status) === "drafting",
    ).length;
    const thisMonth = getCurrentKstMonthStr();
    const localMonthlyCost = requests
      .filter((r) => (r.createdAt || r.updatedAt || "").startsWith(thisMonth))
      .reduce((sum, r) => sum + (Number(r.totalCostUsd) || 0), 0);

    const generating = dashboardSummary ? dashboardSummary.generating : localGenerating + queued;
    const review = dashboardSummary ? dashboardSummary.reviewPending : localReview;
    const failed = dashboardSummary ? dashboardSummary.failed : localFailed;
    const publishPending = dashboardSummary
      ? dashboardSummary.publishPending
      : localPublishPending + publishScheduled;
    const published = dashboardSummary ? dashboardSummary.published : localPublished;
    const monthlyCost = dashboardSummary
      ? Number(dashboardSummary.monthlySpentUsd) || 0
      : localMonthlyCost;

    return {
      generating,
      localGenerating,
      queued,
      review,
      rejected,
      failed,
      publishPending,
      localPublishPending,
      publishScheduled,
      published,
      draftOrProposal,
      monthlyCost,
    };
  }, [visibleRequests, requests, dashboardSummary]);

  // 입시 일정별 오늘(KST) 대비 D-Day 일수를 1회 사전 계산 (정렬·렌더 루프 내 반복 Date/Intl 생성 방지)
  const scheduleDiffMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const s of schedules) {
      map.set(s.id, diffDaysFromTodayKst(s.baseDate));
    }
    return map;
  }, [schedules]);

  // 입시 일정 정렬: 오늘(KST) 이후 다가오는 일정을 가까운 순으로 먼저 보여주고, 지난 일정은 최근순으로 하단 배치
  const sortedSchedules = useMemo(() => {
    const upcoming = schedules
      .filter((s) => (scheduleDiffMap.get(s.id) ?? 0) >= 0)
      .sort((a, b) => a.baseDate.localeCompare(b.baseDate));
    const past = schedules
      .filter((s) => (scheduleDiffMap.get(s.id) ?? 0) < 0)
      .sort((a, b) => b.baseDate.localeCompare(a.baseDate));
    return [...upcoming, ...past];
  }, [schedules, scheduleDiffMap]);

  // 가장 임박한 다음 입시 일정 ID (하이라이트 강조용)
  const nextScheduleId = useMemo(() => {
    const upcoming = sortedSchedules.find((s) => (scheduleDiffMap.get(s.id) ?? 0) >= 0);
    return upcoming?.id ?? null;
  }, [sortedSchedules, scheduleDiffMap]);

  // ============================================================================
  // 3. 월간 예산 사용률 계산 & 역할별 최우선 액션(actionFocus) 결정
  // ============================================================================

  const isInitialLoading =
    !isMockMode && domainHydrating && !dashboardSummary && requests.length === 0;
  const recentEight = visibleRequests.slice(0, 8);
  // 0 나누기 및 NaN 방어: 월간 예산은 최소 1달러 이상으로 정규화하고, 프로그레스 바 너비는 0~100%로 클램핑
  const safeBudget =
    Number.isFinite(Number(policy.monthlyBudgetUsd)) && Number(policy.monthlyBudgetUsd) > 0
      ? Number(policy.monthlyBudgetUsd)
      : 1;
  const safeCost = Number.isFinite(Number(counts.monthlyCost)) ? Number(counts.monthlyCost) : 0;
  const budgetPctRaw = Math.round((safeCost / Math.max(1, safeBudget)) * 100);
  const budgetPct = Math.min(100, Math.max(0, budgetPctRaw));
  // 80% 이상 주의(warning), 100% 이상 초과(danger) 단계 판정
  const budgetTone =
    budgetPctRaw >= 100 ? "danger" : budgetPctRaw >= 80 ? "warning" : "normal";

  // 사용자 역할과 현재 작업 적체 상황에 따라 대시보드 헤드라인과 주 CTA 버튼을 동적으로 결정
  // - 검수자: 검수 대기 건 직행
  // - 관리자: 실패 재시도 → 검수 대기 → 배포 대기 → 첫 영상 만들기/제작 현황 순 우선순위
  // - 요청자: 반려 수정 필요 건 → 새 영상 만들기/제작 현황
  const actionFocus = useMemo(() => {
    if (currentUser?.role === "REVIEWER" && canReviewVideo) {
      const target = visibleRequests.find((r) => r.status === "REVIEW_PENDING");
      return {
        headline: `검수 대기 ${counts.review}건`,
        cta: target ? "바로 검수하기" : "전체 현황 보기",
        href: target ? `/requests/${target.id}/review` : "/requests",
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
      const firstReview = visibleRequests.find((r) => r.status === "REVIEW_PENDING");
      if (firstReview) {
        return {
          headline: `검수 대기 ${counts.review}건 · 승인 완료 ${counts.publishPending}건`,
          cta: "바로 검수하기",
          href: `/requests/${firstReview.id}/review`,
        };
      }
      if (counts.publishPending > 0) {
        return {
          headline: `승인 완료 ${counts.publishPending}건 · 링크 공개 ${counts.published}건`,
          cta: "영상 보관 · 배포",
          href: "/publications",
        };
      }
      if (visibleRequests.length === 0) {
        return {
          headline: "등록된 홍보영상이 아직 없습니다",
          cta: "첫 영상 만들기",
          href: "/requests/new",
        };
      }
      return {
        headline: `만드는 중 ${counts.generating}건 · 링크 공개 ${counts.published}건`,
        cta: "제작 현황",
        href: "/requests",
      };
    }
    const rejected = visibleRequests.find((r) => r.status === "REJECTED");
    if (rejected && canCreateRequest) {
      return {
        headline: `수정 요청 ${counts.rejected}건 · 만드는 중 ${counts.generating}건`,
        cta: "수정하러 가기",
        href: `/requests/${rejected.id}/edit`,
      };
    }
    if (visibleRequests.length === 0) {
      return {
        headline: "아직 만든 홍보영상이 없습니다",
        cta: canCreateRequest ? "첫 영상 만들기" : "제작 현황",
        href: canCreateRequest ? "/requests/new" : "/requests",
      };
    }
    return {
      headline:
        counts.draftOrProposal > 0
          ? `내 요청 ${visibleRequests.length}건 (작성 중 ${counts.draftOrProposal}건 포함)`
          : `내 요청 ${visibleRequests.length}건 · 완료 ${counts.published}건`,
      cta: canCreateRequest ? "새 영상 만들기" : "제작 현황",
      href: canCreateRequest ? "/requests/new" : "/requests",
    };
  }, [currentUser, visibleRequests, counts, canReviewVideo, canCreateRequest]);

  // ============================================================================
  // 4. 초기 로딩 스켈레톤 및 메인 대시보드 렌더링
  // ============================================================================

  if (isInitialLoading) {
    return (
      <div role="status" aria-busy="true" className="space-y-8">
        <span className="sr-only">대시보드 데이터를 불러오는 중입니다.</span>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="h-64 animate-pulse rounded-2xl bg-white lg:col-span-7" />
          <div className="h-64 animate-pulse rounded-2xl bg-white lg:col-span-5" />
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-64 animate-pulse rounded-2xl bg-white" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* 실서버 동기화 실패 시 수동 재시도 안내 배너 (부분 실패로 KPI와 목록이 불일치하는 경우 포함) */}
      {!isMockMode && domainSyncError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-[#92400E]"
        >
          <span>대시보드 일부 데이터를 불러오지 못했습니다. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.</span>
          <button
            type="button"
            onClick={() => void refreshServerData(true)}
            className="inline-flex min-h-[44px] cursor-pointer items-center rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-[#92400E] hover:bg-amber-100/60 sm:h-9 sm:min-h-0"
          >
            다시 불러오기
          </button>
        </div>
      )}
      {/* 상단 2열 커맨드 밴드 (좌 7열: 파이프라인 현황+최우선 액션 / 우 5열: 입시 일정 타임라인) */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* 좌측 7열: 통합 제작 파이프라인 요약 + 역할별 긴급 CTA + 예산/가이드 푸터 */}
        <div className="surface-panel flex flex-col justify-between p-6 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-[0.8125rem] font-medium text-[#475569]">
                {currentUser?.dept} · {currentUser?.name}님
              </div>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#0F172A] sm:text-[1.625rem]">
                {actionFocus.headline}
              </h1>
            </div>
            <Link
              href={actionFocus.href}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F3D75] px-4 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C] active:scale-[0.98] sm:h-10 sm:min-h-0"
            >
              <span>{actionFocus.cta}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          {/* 4단계 핵심 파이프라인 KPI 타일 (2×2 모바일 격자선 정렬 + 데스크톱 4열 균일 기준선) */}
          <div className="mt-6 overflow-hidden rounded-xl bg-[#F8FAFC]">
            <div className="grid grid-cols-2 sm:grid-cols-4 sm:divide-x sm:divide-hairline">
              {[
                {
                  status: "GENERATING" as const,
                  label: "만드는 중",
                  sublabel: counts.queued > 0 ? `순서 대기 ${counts.queued}건` : null,
                  dot: "#0F3D75",
                  count: counts.generating,
                  href: "/requests?group=generating",
                },
                {
                  status: "REVIEW_PENDING" as const,
                  label: "검수 대기",
                  sublabel: null,
                  dot: "#B45309",
                  count: counts.review,
                  href: "/requests?status=REVIEW_PENDING",
                },
                {
                  status: "PUBLISH_PENDING" as const,
                  label: "승인 완료",
                  sublabel: counts.publishScheduled > 0 ? `링크 예약 ${counts.publishScheduled}건` : null,
                  dot: "#0D9488",
                  count: counts.publishPending,
                  href: "/requests?group=publish_wait",
                },
                {
                  status: "PUBLISHED" as const,
                  label: "링크 공개",
                  sublabel: null,
                  dot: "#157347",
                  count: counts.published,
                  href: "/requests?status=PUBLISHED",
                },
              ].map((m, idx) => (
                <Link
                  key={m.status}
                  href={m.href}
                  className={`group flex flex-col justify-start p-4 transition hover:bg-white ${
                    idx % 2 === 1 ? "border-l hairline sm:border-l-0" : ""
                  } ${idx < 2 ? "border-b hairline sm:border-b-0" : ""}`}
                >
                  <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-[#475569]">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: m.dot }}
                    />
                    {m.label}
                  </span>
                  <div className="tnum mt-3 flex items-baseline gap-1">
                    <span className="text-3xl font-bold tracking-tight text-[#0F172A] group-hover:text-[#0F3D75]">
                      {m.count}
                    </span>
                    <span className="text-[0.8125rem] text-[#475569]">건</span>
                  </div>
                  <span className="tnum mt-1 min-h-[1.125rem] text-xs font-medium text-[#475569]">
                    {m.sublabel ?? "\u00A0"}
                  </span>
                </Link>
              ))}
            </div>
          </div>
          {counts.draftOrProposal > 0 && (
            <div className="tnum mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#475569]">
              <span>작성·수정 중(임시저장 · 시안 · 수정 요청) {counts.draftOrProposal}건 별도</span>
              <Link
                href="/requests?group=drafting"
                className="inline-flex min-h-11 items-center font-semibold text-[#0F3D75] hover:underline sm:min-h-0"
              >
                작성 중 보기 <span aria-hidden="true">→</span>
              </Link>
            </div>
          )}

          {/* 하단 푸터: 관리자는 월간 AI 예산 사용률 바, 요청자·검수자는 역할별 이용 안내 */}
          {currentUser?.role === "ADMIN" ? (
            <div className="mt-5 space-y-2.5 border-t hairline pt-4 text-[0.8125rem] text-[#475569]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-[0.8125rem] font-semibold text-[#0F172A]">월간 AI 비용</h2>
                  <InfoTip
                    label="월간 AI 비용"
                    text={`이번 달 누적 AI 제작 비용입니다. (${formatUsd(counts.monthlyCost)} / 월 예산 ${formatUsd(policy.monthlyBudgetUsd)}, ${EXCHANGE_RATE_LABEL}) 월 예산 80% 도달 시 주의, 100% 초과 시 경고 표시됩니다.`}
                  />
                  {budgetTone === "warning" && (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-[#92400E] ring-1 ring-amber-200">
                      예산 주의
                    </span>
                  )}
                  {budgetTone === "danger" && (
                    <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-[#991B1B] ring-1 ring-red-200">
                      예산 초과
                    </span>
                  )}
                </div>
                <span className="tnum flex flex-wrap items-baseline justify-end gap-x-1.5">
                  <strong className="font-semibold text-[#0F172A]">
                    {formatKrwApprox(counts.monthlyCost)}
                  </strong>
                  <span className="text-xs text-[#475569]">
                    · 예산의 {budgetPctRaw}% (한도 {formatKrwApprox(policy.monthlyBudgetUsd)})
                  </span>
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="월간 AI 예산 사용률"
                aria-valuenow={budgetPct}
                aria-valuetext={`${budgetPctRaw}%`}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]"
              >
                <div
                  className={`h-full rounded-full ${
                    budgetTone === "danger"
                      ? "bg-[#C81E1E]"
                      : budgetTone === "warning"
                        ? "bg-[#B45309]"
                        : "bg-[#0F3D75]"
                  }`}
                  style={{ width: `${budgetPct}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t hairline pt-4 text-[0.8125rem] text-[#475569]">
              <span>
                {canReviewVideo && !canCreateRequest
                  ? "검수 대기 영상을 순서대로 확인하고, 오타 자막은 추가 비용 없이 바로 수정할 수 있습니다."
                  : counts.rejected > 0
                    ? "수정 요청된 영상이 있습니다. 수정 의견을 반영해 다시 제출해 주세요."
                    : "제목과 알릴 내용을 적고 학교 사진을 고르면, AI가 3가지 영상 대본을 무료로 제안해 드립니다."}
              </span>
            </div>
          )}
        </div>

        {/* 우측 5열: 주요 입시 일정 D-Day 타임라인 레일 (상단 정렬로 카드 내부 불필요한 빈 여백 방지) */}
        <div className="surface-panel flex flex-col p-6 lg:col-span-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#0F3D75]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[#0F172A]">주요 입시 일정</h2>
              <InfoTip
                label="주요 입시 일정"
                align="right"
                side="bottom"
                text={
                  currentUser?.role === "ADMIN"
                    ? "등록된 입시 일정 기준일 며칠 전에 맞춰 담당자 알림과 홍보영상 초안 생성을 예약할 수 있습니다."
                    : "입학홍보처에 등록된 주요 입시 일정입니다. 마감일에 맞춰 미리 홍보영상을 준비해 보세요."
                }
              />
            </div>
            {currentUser?.role === "ADMIN" && (
              <Link
                href="/admin/settings?tab=schedules"
                className="inline-flex min-h-11 items-center whitespace-nowrap text-[0.8125rem] font-medium text-[#0F3D75] hover:underline sm:min-h-0"
              >
                일정 · 초안 예약 관리 <span aria-hidden="true">→</span>
              </Link>
            )}
          </div>

          <ol className="mt-4 space-y-2">
            {sortedSchedules.length === 0 ? (
              <li className="rounded-xl bg-[#F8FAFC] px-4 py-6 text-center text-sm text-[#475569]">
                등록된 입시 일정이 없습니다.
              </li>
            ) : (
              sortedSchedules.slice(0, 5).map((sc) => {
                const linked = triggers.filter((t) => t.scheduleId === sc.id && t.active).length;
                const diff = scheduleDiffMap.get(sc.id) ?? 0;
                const isPast = diff < 0;
                const isNext = sc.id === nextScheduleId;
                return (
                  <li
                    key={sc.id}
                    className={`flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 ${
                      isNext
                        ? "bg-[#0F3D75]/[0.06] ring-1 ring-[#0F3D75]/20"
                        : isPast
                          ? "bg-[#F1F5F9]"
                          : "bg-[#F8FAFC]"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`tnum shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ${
                          isNext
                            ? "bg-[#0F3D75] text-white"
                            : isPast
                              ? "bg-[#E2E8F0] text-[#475569]"
                              : "bg-[#E2E8F0] text-[#334155]"
                        }`}
                      >
                        {isPast ? "종료" : formatDDay(sc.baseDate)}
                      </span>
                      <div className="min-w-0">
                        <div
                          className={`line-clamp-2 break-words text-sm font-medium leading-snug ${
                            isPast ? "text-[#475569]" : "text-[#0F172A]"
                          }`}
                        >
                          {sc.name}
                        </div>
                        {linked > 0 && (
                          <div className="tnum text-xs text-[#334155]">
                            {`자동 초안 예약 ${linked}건`}
                          </div>
                        )}
                      </div>
                    </div>
                    <span
                      className={`tnum shrink-0 whitespace-nowrap text-[0.8125rem] font-medium ${
                        isPast ? "text-[#475569]" : "text-[#334155]"
                      }`}
                    >
                      {formatScheduleDate(sc.baseDate)}
                    </span>
                  </li>
                );
              })
            )}
          </ol>
        </div>
      </section>

      {/* 하단 최근 영상 갤러리 (최대 8건, 썸네일 카드 보기 / 컴팩트 목록 보기 전환) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-3">
            <h2 className="text-lg font-bold tracking-tight text-[#0F172A]">최근 영상</h2>
            <Link
              href="/requests"
              className="inline-flex min-h-11 items-center text-[0.8125rem] font-medium text-[#475569] hover:text-[#0F3D75] sm:min-h-0"
            >
              전체 보기 <span aria-hidden="true">→</span>
            </Link>
          </div>
          <div
            role="group"
            aria-label="최근 영상 보기 형식"
            className="inline-flex rounded-xl bg-[#EEF2F6] p-1 text-[0.8125rem]"
          >
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              aria-pressed={viewMode === "grid"}
              className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1 font-medium transition sm:min-h-[32px] ${
                viewMode === "grid" ? "bg-white font-semibold text-[#0F172A] shadow-xs" : "text-[#475569]"
              }`}
            >
              <LayoutGrid className="h-4 w-4" aria-hidden="true" />
              <span>카드 보기</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              aria-pressed={viewMode === "list"}
              className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1 font-medium transition sm:min-h-[32px] ${
                viewMode === "list" ? "bg-white font-semibold text-[#0F172A] shadow-xs" : "text-[#475569]"
              }`}
            >
              <List className="h-4 w-4" aria-hidden="true" />
              <span>목록 보기</span>
            </button>
          </div>
        </div>

        {recentEight.length === 0 ? (
          <div className="surface-panel flex flex-col items-center justify-center gap-3 py-16 text-center">
            <div className="text-base font-medium text-[#475569]">아직 등록된 요청이 없습니다.</div>
            {canCreateRequest && (
              <Link
                href="/requests/new"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[#0F3D75]/30 bg-white px-5 text-sm font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/[0.05] sm:h-10 sm:min-h-0"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                첫 영상 만들기
              </Link>
            )}
          </div>
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {recentEight.map((r, idx) => (
              <Link
                key={r.id}
                href={getSmartRequestRoute(r, currentUser?.role, policy, currentUser?.id)}
                className="surface-panel surface-card-hover group flex flex-col overflow-hidden"
              >
                <VideoThumbnail
                  seed={r.id}
                  baseColor={r.thumbColor}
                  imageUrl={resolveRequestThumbnailUrl(r)}
                  durationSec={r.durationSec}
                  version={r.currentVersion}
                  dept={r.dept}
                  aspectRatio={r.aspectRatio}
                  priority={idx < 4}
                />
                <div className="flex flex-1 flex-col justify-between gap-2.5 p-4">
                  <div className="space-y-1">
                    <h3 className="line-clamp-2 break-words text-[0.9375rem] leading-snug font-semibold text-[#0F172A] group-hover:text-[#0F3D75]">
                      <span className="tnum mr-1.5 text-xs font-bold text-[#475569]">
                        {`#${r.id}`}
                      </span>
                      {r.title}
                    </h3>
                    {r.purpose?.trim() && (
                      <p className="line-clamp-1 text-xs text-[#475569]">{r.purpose.trim()}</p>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t hairline pt-3">
                    <StatusBadge status={r.status} />
                    <span className="tnum whitespace-nowrap text-xs text-[#475569]">
                      {formatShortDate(r.updatedAt)}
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
                href={getSmartRequestRoute(r, currentUser?.role, policy, currentUser?.id)}
                className="group flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition hover:bg-[#F8FAFC]"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
                  <div className="w-24 shrink-0 overflow-hidden rounded-lg">
                    <VideoThumbnail
                      seed={r.id}
                      baseColor={r.thumbColor}
                      imageUrl={resolveRequestThumbnailUrl(r)}
                      durationSec={r.durationSec}
                      aspectRatio={r.aspectRatio}
                      compact
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-[0.9375rem] font-semibold text-[#0F172A] group-hover:text-[#0F3D75]">
                      <span className="tnum mr-1.5 text-xs font-bold text-[#475569]">
                        {`#${r.id}`}
                      </span>
                      {r.title}
                    </h3>
                    <div className="tnum mt-0.5 truncate text-[0.8125rem] text-[#475569]">
                      {`${r.dept} · ${formatDurationTimecode(r.durationSec)} · ${r.aspectRatio === "9:16" ? "세로형" : "가로형"} · ${r.currentVersion}차본`}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-5">
                  <StatusBadge status={r.status} />
                  <span className="tnum whitespace-nowrap text-[0.8125rem] text-[#475569]">
                    {formatShortDate(r.updatedAt)}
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
