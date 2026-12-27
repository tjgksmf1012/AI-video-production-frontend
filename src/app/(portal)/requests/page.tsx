"use client";

/**
 * S04 제작 현황(영상 제작 요청 목록) 화면(`/requests`).
 *
 * - 전체 시스템에서의 역할:
 *   요청 생성(S03 `/requests/new`, `/requests/[id]/edit`), 5단계 진행 추적(S05 `/requests/[id]/progress`),
 *   검수실(S06 `/requests/[id]/review`), 배포 관리(S07 `/publications`)를 한눈에 이어주는
 *   포털의 핵심 허브 목록 화면이다.
 * - URL 쿼리 파라미터 명세 (새로고침·뒤로가기·공유 링크 완벽 동기화):
 *   - `group`: 단계 그룹 탭(`drafting` | `generating` | `publish_wait` | `production`, 기본 `all`)
 *   - `status`: 개별 요청 상태(`DRAFT`, `PROPOSAL_READY`, `QUEUED`, `GENERATING`, `REVIEW_PENDING`, `PUBLISH_PENDING`, `PUBLISH_SCHEDULED`, `PUBLISHED`, `REJECTED`, `FAILED`, `CANCELED`)
 *   - `dept`: 학과/부서 필터 (현재 사용자에게 허용된 학과 옵션 화이트리스트 검증)
 *   - `q`: 제목·학과·요청자·요청 ID 통합 검색어 (250ms 디바운스 후 URL 반영)
 *   - `sort` / `dir`: 정렬 키(`latest` | `date` | `cost` | `title` | `status`) 및 방향(`asc` | `desc`)
 *   - `page` / `size`: 페이지 번호(1 이상) 및 페이지당 표시 건수(10 | 20 | 50)
 *   - `tab=triggers`: 구버전 북마크 호환용 레거시 파라미터 — 관리자는 `/admin/settings?tab=schedules`,
 *     비관리자는 `/requests`로 자동 리다이렉트(IA 통합).
 * - 역할별 동작:
 *   - REQUESTER(학과 담당자): 정책(`canViewRequest`)에 따라 본인/소속 학과 요청만 열람. 열람 가능 학과가 1개 이하이면 학과 드롭다운을 자동 숨김.
 *   - REVIEWER(검수자): 전체 요청 열람 가능, `REVIEW_PENDING` 칩 앰버 강조 및 '검수하기' 원클릭 진입.
 *   - ADMIN(입학홍보처 관리자): 전체 요청 열람·삭제, 상단 '일정 · 초안 예약' 바로가기 및 대기열(`QUEUED`) 취소 지원.
 * - 핵심 UX·안전 규칙:
 *   1) 홈 KPI 카드와 1:1 매칭되는 6개 상호 배타적 빠른 단계 칩(`group`과 `status`를 상호 해제하며 전환).
 *   2) 본인이 push한 URL 쿼리 에코(`lastCommittedUrlQuery`)를 구분해 250ms 디바운스 입력 중 글자 유실 방지.
 *   3) 필터·정렬·페이지 변경 시 `effectiveScopeKey` 기반으로 체크박스 선택 상태를 자동 초기화해 오삭제 방지.
 *   4) 목록 복제 시 `/requests/new?duplicate=<id>`로 지연 진입해 이탈 시 유령 DRAFT 생성 원천 차단.
 */
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarClock,
  Copy,
  Download,
  Plus,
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
import { resolveRequestThumbnailUrl } from "@/lib/config";
import {
  canDeleteRequest,
  canEditRequest,
  canViewRequest,
  useAdminDomain,
  useAppActions,
  useAuthPolicy,
  useRequestsStore,
  useToast,
} from "@/lib/mock-store";
import { downloadCsv } from "@/lib/utils/csv";
import { formatKrwApprox, usdToKrwRounded } from "@/lib/utils/date";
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

// ==========================================================================
// 1. 상수 및 메인 목록 컨테이너(RequestsPageInner)
// ==========================================================================

/** 상태 필터 드롭다운에서 노출할 주요 요청 상태 목록 (레거시 링크 예약/공개는 승인 완료로 통합 표시) */
const ALL_STATUSES = Object.keys(REQUEST_STATUS_META) as RequestStatus[];
const FILTER_DROPDOWN_STATUSES: RequestStatus[] = ALL_STATUSES.filter(
  (st) => st !== "PUBLISH_SCHEDULED" && st !== "PUBLISHED",
);

/**
 * S04 제작 현황 본문 컴포넌트.
 * URL 쿼리 파싱, 6개 상호 배타 단계 칩, 250ms 디바운스 검색, 다중 선택 삭제,
 * 모바일 카드/데스크톱 정렬 테이블 렌더링을 통합 관리한다.
 */
function RequestsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentUser, isMockMode, policy } = useAuthPolicy();
  const { requests, requestsTotal, hasMoreRequests, loadingMoreRequests } = useRequestsStore();
  const { triggers } = useAdminDomain();
  const { refreshServerData, loadMoreRequests, deleteRequestsBulk, cancelRequest } = useAppActions();
  const { showToast } = useToast();

  // 실서버 모드 진입 시 최신 목록 동기화 (최초 비밀번호 변경 강제 상태에서는 불필요한 호출 생략)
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

  // ==========================================================================
  // 2. URL 쿼리 파싱 · 역할별 학과 스코프 · 250ms 검색 디바운스 동기화
  // ==========================================================================

  // URL의 group/status 파라미터를 허용된 값으로 화이트리스트 검증(임의 문자열 방어)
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

  // 기본 학과 목록 + 실제 열람 가능한 요청에 등장하는 학과/부서를 합쳐 필터 옵션 구성
  const allVisibleDepts = useMemo(() => {
    const set = new Set<string>(CNSU_DEPARTMENTS);
    for (const r of requests) {
      if (canViewRequest(r, currentUser, policy) && r.dept) {
        set.add(r.dept);
      }
    }
    return Array.from(set);
  }, [requests, currentUser, policy]);

  // 요청자(REQUESTER)는 본인이 볼 수 있는 학과가 1개 이하일 때 학과 필터 드롭다운 자체를 숨겨 UI 단순화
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

  // 250ms 디바운스 로컬 검색 입력 + 외부 GNB/뒤로가기 내비게이션(urlQuery 변경) 양방향 동기화.
  // lastCommittedUrlQuery와 비교해 방금 내가 URL에 반영한 에코로 입력창 값이 덮어씌워지는 레이스를 차단한다.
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

  // ==========================================================================
  // 3. 다중 선택 스코프 · URL 패치 유틸 · 6단계 집계 및 정렬 필터링
  // ==========================================================================

  // 선택 상태: 페이지·필터·정렬·페이지크기 변경 시 scopeKey 불일치로 즉시 빈 선택으로 무효화(오삭제 방어)
  const selectionScopeKey = `${groupTab}|${statusFilter}|${deptFilter}|${debouncedQuery.trim()}|${sortBy}|${sortDir}|${page}|${pageSize}`;
  const [selectionState, setSelectionState] = useState<{
    scopeKey: string;
    ids: number[];
  }>({ scopeKey: selectionScopeKey, ids: [] });
  const [bulkDeleteTargets, setBulkDeleteTargets] = useState<typeof requests | null>(null);
  const [pendingCancelItem, setPendingCancelItem] = useState<(typeof requests)[number] | null>(null);
  const [cancelingIds, setCancelingIds] = useState<Set<number>>(() => new Set());
  // 연속 클릭으로 동일 QUEUED 요청에 취소 API가 중복 전송되는 것을 동기 ref로 차단
  const cancelingIdsRef = useRef<Set<number>>(new Set());

  /** 제작 대기열(QUEUED) 상태 요청을 취소한다. 중복 호출을 `cancelingIdsRef`로 방지한다. */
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

  /**
   * 현재 URL 쿼리에 변경분(`patch`)만 병합해 `router.replace`로 반영한다.
   * - 기본값(`ALL`, `page=1`, `tab=list`, 빈 값)은 쿼리에서 제거해 깔끔한 공유 URL을 유지한다.
   * - 필터/페이지 전환 시 선택 상태를 즉시 비워 보이지 않는 항목이 삭제되는 사고를 막는다.
   */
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

  // 검색 입력 250ms 디바운스: 타이핑이 멈춘 뒤에만 필터 및 URL `?q=`를 갱신해 불필요한 라우팅 폭주 방지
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

  // 0차 필터링(열람 권한만 반영): 검색·학과 필터를 걸더라도 헤더의 '전체 N건' 모수가 흔들리지 않도록 보존한다
  const allVisibleRequests = useMemo(
    () => requests.filter((r) => canViewRequest(r, currentUser, policy)),
    [requests, currentUser, policy],
  );

  // 1차 필터링(권한 + 학과 + 검색어): 6개 빠른 단계 칩의 카운트 기준 집합으로 재사용한다
  const baseScopedRows = useMemo(() => {
    let rows = allVisibleRequests;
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
  }, [allVisibleRequests, deptFilter, debouncedQuery]);

  // 빠른 단계 칩 배지 건수 집계 (학과·검색 조건이 반영된 baseScopedRows 기준, 실패 항목 포함)
  const stageCounts = useMemo(() => {
    let drafting = 0;
    let generating = 0;
    let reviewPending = 0;
    let approved = 0;
    let failed = 0;
    for (const r of baseScopedRows) {
      if (classifyRequestGroup(r.status) === "drafting") drafting++;
      if (r.status === "QUEUED" || r.status === "GENERATING") generating++;
      if (r.status === "REVIEW_PENDING") reviewPending++;
      if (
        r.status === "PUBLISH_PENDING" ||
        r.status === "PUBLISH_SCHEDULED" ||
        r.status === "PUBLISHED"
      ) {
        approved++;
      }
      if (r.status === "FAILED") failed++;
    }
    return {
      all: baseScopedRows.length,
      drafting,
      generating,
      reviewPending,
      approved,
      failed,
    };
  }, [baseScopedRows]);

  // 2차 필터링(단계 그룹 탭 + 세부 상태) 및 선택된 컬럼/방향 기준 정렬
  const filtered = useMemo(() => {
    let rows = baseScopedRows;
    if (groupTab === "generating") {
      rows = rows.filter((r) => r.status === "QUEUED" || r.status === "GENERATING");
    } else if (groupTab === "publish_wait") {
      rows = rows.filter(
        (r) =>
          r.status === "PUBLISH_PENDING" ||
          r.status === "PUBLISH_SCHEDULED" ||
          r.status === "PUBLISHED",
      );
    } else if (groupTab !== "all") {
      rows = rows.filter((r) => classifyRequestGroup(r.status) === groupTab);
    }
    if (statusFilter !== "ALL") {
      if (statusFilter === "PUBLISH_PENDING") {
        rows = rows.filter(
          (r) =>
            r.status === "PUBLISH_PENDING" ||
            r.status === "PUBLISH_SCHEDULED" ||
            r.status === "PUBLISHED",
        );
      } else {
        rows = rows.filter((r) => r.status === statusFilter);
      }
    }
    return sortRequestItems(rows, sortBy, sortDir);
  }, [baseScopedRows, groupTab, statusFilter, sortBy, sortDir]);

  /** 데스크톱 테이블 컬럼 헤더 클릭 시 정렬 방향을 토글하거나 해당 컬럼의 기본 정렬 방향을 적용한다. */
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

  /** 정렬 가능한 컬럼 헤더 우측에 현재 정렬 상태(중립/오름/내림) 아이콘을 표시한다. */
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

  // ==========================================================================
  // 4. 페이지네이션 · 안전 다중 선택 · 액션 핸들러(초기화/복제/CSV/스마트 CTA)
  // ==========================================================================

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const pageItems = filtered.slice(start, start + pageSize);

  // 현재 페이지에 실제로 표시되면서 삭제 권한까지 충족하는 항목만 유효 선택 집합으로 유지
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
  const deletableOnPage = pageItems.filter((r) => canDeleteRequest(r, currentUser, policy));
  // 삭제 가능한 항목이 현재 페이지에 1건 이상 있을 때만 선택 체크박스 열을 노출해 비활성 체크박스 난립을 방지한다
  const canSelectAny = canCreateRequest && deletableOnPage.length > 0;
  const allDeletableSelected =
    deletableOnPage.length > 0 && deletableOnPage.every((r) => selectedIds.has(r.id));

  const hasFilters =
    groupTab !== "all" ||
    statusFilter !== "ALL" ||
    deptFilter !== "ALL" ||
    debouncedQuery.trim() !== "";

  /** 모든 단계·학과·상태·검색 필터를 초기 상태로 되돌리고 1페이지로 복귀한다. */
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

  /** 현재 필터·정렬 조건에 일치하는 전체 목록을 원화 추정 비용 포함 CSV 파일로 내려받는다. */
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
        "희망 완료일",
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

  /**
   * 각 요청의 현재 상태와 로그인 사용자 권한에 맞춰 행 우측 주요 CTA 라벨을 결정한다.
   * (`getSmartRequestRoute`의 목적지인 edit / review / progress와 의미가 1:1 일치하도록 매핑)
   */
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

  // ==========================================================================
  // 5. 6-칩 상호 배타 빠른 단계 필터 정의(quickChips) 및 화면 렌더링
  // ==========================================================================

  // 홈 대시보드 KPI와 1:1 대응하는 6개 상호 배타 칩:
  // group 기반 칩 클릭 시 status=null, status 기반 칩 클릭 시 group=null로 상호 배타적으로 URL 갱신.
  const quickChips = useMemo(() => {
    const items: {
      key: string;
      label: string;
      count: number;
      active: boolean;
      highlightAmber?: boolean;
      highlightDanger?: boolean;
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
        desc: "임시저장 · 시안 선택 · 수정 요청 항목",
        onClick: () => updateParams({ group: "drafting", status: null, page: "1" }),
      },
      {
        key: "GENERATING",
        label: "만드는 중",
        count: stageCounts.generating,
        active: groupTab === "generating" && statusFilter === "ALL",
        desc: "순서 대기 · AI 생성 진행 중",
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
        label: "승인 완료",
        count: stageCounts.approved,
        active: groupTab === "publish_wait" && statusFilter === "ALL",
        desc: "최종 승인 완료 · 유튜브·SNS·홈페이지 업로드용 MP4/SRT 다운로드 가능",
        onClick: () => updateParams({ group: "publish_wait", status: null, page: "1" }),
      },
    ];
    if (stageCounts.failed > 0 || statusFilter === "FAILED") {
      items.push({
        key: "FAILED",
        label: "실패 · 주의",
        count: stageCounts.failed,
        active: statusFilter === "FAILED" && groupTab === "all",
        highlightDanger: stageCounts.failed > 0,
        desc: "생성 실패로 확인 또는 재시도가 필요한 항목",
        onClick: () => updateParams({ group: null, status: "FAILED", page: "1" }),
      });
    }
    return items;
  }, [stageCounts, groupTab, statusFilter, canReviewVideo, updateParams]);

  return (
    <div className="space-y-6">
      {/* 상단 페이지 헤더: 제목·필터 일치 건수·새 영상·관리자 일정 예약 바로가기·CSV 내려받기 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b hairline pb-4">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">제작 현황</h1>
          <span
            aria-live="polite"
            role="status"
            className="tnum text-sm font-medium text-[#475569]"
          >
            {hasFilters
              ? `조건 일치 ${filtered.length}건 / 전체 ${allVisibleRequests.length}건`
              : `전체 ${allVisibleRequests.length}건`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCreateRequest && (
            <Link
              href="/requests/new"
              className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F3D75] px-3.5 text-sm font-semibold text-white shadow-xs hover:bg-[#0A2E5C] sm:h-10 sm:min-h-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>새 영상 만들기</span>
            </Link>
          )}
          {currentUser?.role === "ADMIN" && (
            <Link
              href="/admin/settings?tab=schedules"
              className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#334155] hover:bg-[#EEF2F6] hover:text-[#0F172A] sm:h-10 sm:min-h-0"
            >
              <CalendarClock className="h-4 w-4 text-[#0F3D75]" aria-hidden="true" />
              <span>{`일정 · 초안 예약 (${triggers.length})`}</span>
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
        {/* 1줄 통합 빠른 단계 분류 칩 (홈 대시보드 KPI와 1:1 매칭, group/status 상호 배타 전환) */}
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
                    ? chip.highlightDanger
                      ? "bg-[#C81E1E] text-white shadow-2xs"
                      : "bg-[#0F3D75] text-white shadow-2xs"
                    : chip.highlightDanger
                      ? "bg-red-50 text-[#991B1B] ring-1 ring-red-200 hover:bg-red-100/80"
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
                      : chip.highlightDanger
                        ? "bg-red-200/80 text-[#7F1D1D]"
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
                  ? "순서 대기 및 영상 생성이 진행 중인 항목입니다."
                  : groupTab === "publish_wait"
                    ? "최종 승인이 끝나 유튜브·SNS·홈페이지 업로드용 MP4와 자막(.srt)을 바로 내려받을 수 있는 항목입니다."
                    : "표 제목·상태·비용·희망 완료일 헤더를 눌러 바로 정렬할 수 있습니다."}
          </span>
        </div>

        {/* 검색·필터·정렬 툴바 (모바일에서는 검색 + 필터 토글 1줄로 압축해 첫 카드를 바로 노출) */}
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
                aria-controls="requests-mobile-filter-panel"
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
                id="requests-mobile-filter-panel"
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
                  {FILTER_DROPDOWN_STATUSES.map((st) => (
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
                  <option value="date:asc">희망 완료일 빠른순</option>
                  <option value="date:desc">희망 완료일 늦은순</option>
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

        {/* 현재 적용 중인 필터 요약 칩 및 전체 초기화 버튼 */}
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
                        ? "승인 완료"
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
              <span className="inline-flex max-w-full items-center gap-1 rounded-lg border hairline-strong bg-white py-0.5 pr-1 pl-3 font-medium">
                <span className="max-w-[14rem] truncate">{`학과: ${deptFilter}`}</span>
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
              <span className="inline-flex max-w-full items-center gap-1 rounded-lg border hairline-strong bg-white py-0.5 pr-1 pl-3 font-medium">
                <span className="max-w-[14rem] truncate">{`검색: ${debouncedQuery}`}</span>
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

        {/* 다중 선택 일괄 작업 바 (삭제 가능 항목 선택 시 노출) */}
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

        {/* 모바일 반응형 카드 목록 (< md) */}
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
            <div className="surface-panel space-y-3 p-10 text-center text-sm text-[#475569]">
              <div>
                {hasFilters ? "조건에 맞는 요청이 없습니다." : "아직 등록된 영상 요청이 없습니다."}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {hasFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border hairline-strong bg-white px-4 text-xs font-semibold text-[#0F3D75] hover:bg-[#F8FAFC]"
                  >
                    필터 초기화
                  </button>
                )}
                {canCreateRequest && (
                  <Link
                    href="/requests/new"
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-[#0F3D75] px-4 text-xs font-semibold text-white hover:bg-[#0A2E5C]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    새 영상 만들기
                  </Link>
                )}
              </div>
            </div>
          ) : (
            pageItems.map((r) => {
              const deletable = canDeleteRequest(r, currentUser, policy);
              const doneSteps = Array.isArray(r.steps)
                ? r.steps.filter((s) => s.step !== "TTS" && s.status === "DONE").length
                : 0;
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
                      <span className="tnum text-xs font-semibold text-[#475569]">#{r.id}</span>
                    </div>
                    <StatusBadge
                      status={r.status}
                      extra={r.status === "GENERATING" ? `${doneSteps}/4` : undefined}
                    />
                  </div>

                  <Link
                    href={getSmartRequestRoute(r, currentUser?.role, policy, currentUser?.id)}
                    className="flex min-w-0 items-start gap-3"
                  >
                    <div className="w-16 shrink-0 overflow-hidden rounded">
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
                      <div className="line-clamp-2 break-words text-sm font-bold leading-snug text-[#111827]">
                        {r.title}
                      </div>
                      <div className="mt-1 truncate text-xs text-[#475569]">
                        {r.dept} · {r.requesterName}
                        {r.desiredPublishDate ? ` · 희망 ${r.desiredPublishDate}` : ""}
                      </div>
                    </div>
                  </Link>

                  <div className="tnum flex flex-wrap items-center justify-between gap-2 border-t hairline pt-2.5 text-xs text-[#475569]">
                    <span>
                      {r.durationSec}초 · {r.aspectRatio === "9:16" ? "세로형" : "가로형"} ·{" "}
                      {r.currentVersion}차본 ·{" "}
                      {r.totalCostUsd <= 0 ? (
                        <span className="font-medium text-[#475569]">미산정</span>
                      ) : (
                        <strong className="text-[#111827]">
                          {formatKrwApprox(r.totalCostUsd)}
                        </strong>
                      )}
                    </span>
                    <div className="flex items-center gap-3">
                      <Link
                        href={getSmartRequestRoute(r, currentUser?.role, policy, currentUser?.id)}
                        aria-label={`${r.title} ${getActionLabel(r)}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center font-semibold text-[#0F3D75] sm:min-h-[32px] sm:min-w-0"
                      >
                        {getActionLabel(r)}
                      </Link>
                      {canCreateRequest && (
                        <button
                          type="button"
                          aria-label={`${r.title} 복제`}
                          onClick={() => handleDuplicate(r.id)}
                          className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center gap-1 font-semibold text-[#475569] hover:text-[#111827] sm:min-h-[32px] sm:min-w-0"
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
                            onClick={() => setPendingCancelItem(r)}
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

        {/* 데스크톱 정렬 가능 데이터 테이블 (>= md, 우측 작업 컬럼 sticky 고정) */}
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
                    <span>희망 완료일</span>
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
                                  : "제작 중이거나 삭제 권한이 없는 요청은 삭제할 수 없습니다."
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
                              imageUrl={resolveRequestThumbnailUrl(r)}
                              durationSec={r.durationSec}
                              aspectRatio={r.aspectRatio}
                              compact
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-start gap-1.5">
                              <span className="tnum shrink-0 pt-0.5 text-xs font-bold text-[#475569]">
                                {`#${r.id}`}
                              </span>
                              <span className="line-clamp-2 break-words leading-snug hover:underline">
                                {r.title}
                              </span>
                            </div>
                            <div className="tnum mt-0.5 text-xs font-normal text-[#475569]">
                              {`${r.durationSec}초 · ${r.aspectRatio === "9:16" ? "세로형" : "가로형"} · ${r.currentVersion}차본`}
                              {r.desiredPublishDate && (
                                <span className="xl:hidden">{` · 희망 ${r.desiredPublishDate}`}</span>
                              )}
                            </div>
                          </div>
                        </Link>
                      </td>
                      <td className="px-4 py-3.5 text-[0.8125rem] text-[#475569]">
                        <div className="max-w-[14rem] truncate">
                          {`${r.dept} · ${r.requesterName}`}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <StatusBadge
                          status={r.status}
                          extra={
                            r.status === "GENERATING" && Array.isArray(r.steps)
                              ? `${r.steps.filter((s) => s.step !== "TTS" && s.status === "DONE").length}/4`
                              : undefined
                          }
                        />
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
                                onClick={() => setPendingCancelItem(r)}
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

        {/* 페이지네이션 (URL ?page= 동기화) */}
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
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
              .reduce<(number | "ellipsis")[]>((acc, p, idx, arr) => {
                if (idx > 0 && p - arr[idx - 1] > 1) acc.push("ellipsis");
                acc.push(p);
                return acc;
              }, [])
              .map((item, idx) =>
                item === "ellipsis" ? (
                  <span key={`e-${idx}`} className="px-1.5 text-[#475569]" aria-hidden="true">
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    aria-label={`${item}페이지`}
                    aria-current={item === safePage ? "page" : undefined}
                    onClick={() => updateParams({ page: String(item) })}
                    className={`min-h-11 min-w-11 cursor-pointer rounded-lg border px-3 font-semibold sm:h-9 sm:min-h-0 sm:min-w-9 ${
                      item === safePage
                        ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                        : "hairline-strong bg-white text-[#111827] hover:bg-[#F8FAFC]"
                    }`}
                  >
                    {item}
                  </button>
                ),
              )}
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

        {/* v6.2: 200건 초과 시 서버 다음 페이지를 이어서 불러오는 확장 버튼 */}
        {!isMockMode && hasMoreRequests && (
          <div className="flex justify-center border-t hairline pt-4">
            <button
              type="button"
              disabled={loadingMoreRequests}
              onClick={() => void loadMoreRequests()}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border hairline-strong bg-white px-5 text-xs font-semibold text-[#0F3D75] hover:bg-[#F8FAFC] disabled:opacity-50 sm:h-9 sm:min-h-0"
            >
              {loadingMoreRequests
                ? "이전 요청 불러오는 중…"
                : `이전 제작 요청 더 불러오기 (${requests.length}/${requestsTotal}건 로드됨)`}
            </button>
          </div>
        )}
      </div>

      {/* 대기열(QUEUED) 취소 2차 확인 모달 */}
      <ConfirmDialog
        open={Boolean(pendingCancelItem)}
        onClose={() => setPendingCancelItem(null)}
        returnFocusSelector="#req-search"
        title="대기 중인 영상 제작을 취소하시겠습니까?"
        message={
          isMockMode
            ? `‘${pendingCancelItem?.title ?? ""}’ 제작 대기를 취소합니다. 취소 직후 상단 알림에서 되돌릴 수 있습니다.`
            : `‘${pendingCancelItem?.title ?? ""}’ 제작 대기를 취소합니다. 취소된 요청은 되돌릴 수 없으며, 필요 시 복제해 다시 요청해야 합니다.`
        }
        confirmLabel="대기 취소"
        danger
        onConfirm={async () => {
          const target = pendingCancelItem;
          setPendingCancelItem(null);
          if (target) await handleCancelQueued(target.id);
        }}
      />

      {/* 선택 항목 일괄 삭제 2차 확인 모달 */}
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

// ==========================================================================
// 6. 페이지 엔트리(Suspense 래퍼)
// ==========================================================================

/**
 * `useSearchParams()` 사용을 위해 `Suspense` 경계로 감싼 S04 제작 현황 페이지 엔트리.
 */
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
