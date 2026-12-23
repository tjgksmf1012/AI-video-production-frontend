"use client";

/**
 * [공통 셸] 통합 검색 커맨드 팔레트 (`CommandPalette`) 및 지능형 요청 라우터
 *
 * - 상단 헤더의 검색 버튼 또는 전역 단축키(`Ctrl+K` / `Cmd+K`)로 열리는 빠른 이동·검색 모달이다.
 * - 연결 상태/권한: `useAppStore` (`requests`, `currentUser`, `policy`), `canViewRequest`,
 *   `hasRolePermission`으로 현재 로그인 계정이 열람 가능한 메뉴와 영상 요청만 노출한다.
 * - 주요 연동 지점:
 *   - `getSmartRequestRoute`: 홈 대시보드(S02), 알림 클릭(`PortalShell`), 검색 결과 클릭 시
 *     요청의 현재 상태와 사용자 권한에 맞는 최적 화면(스튜디오/진행현황/검수실)으로 안내한다.
 *   - `canNavigateTo`: 스튜디오 편집 중 미저장 변경사항이 있을 때 이탈 확인 가드를 존중한다.
 * - 접근성: WAI-ARIA `combobox` + `listbox` 패턴, `aria-activedescendant`, 한글 IME 조합 가드 준수.
 */

import { Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";

import { StatusBadge } from "@/components/requests/status-badge";
import { Modal } from "@/components/ui/modal";
import {
  canViewRequest,
  useAuthPolicy,
  useRequestsStore,
} from "@/lib/mock-store";
import { canNavigateTo } from "@/lib/utils/nav-guard";
import { hasRolePermission } from "@/lib/utils/permissions";
import {
  REQUEST_STATUS_META,
  type ContentRequestItem,
  type SystemPolicy,
  type UserRole,
} from "@/types/domain";

// ============================================================================
// 1. 요청 상태·권한 기반 지능형 경로 계산
// ============================================================================

/**
 * 영상 요청 카드·알림·검색 결과를 클릭했을 때 이동할 가장 알맞은 내부 경로를 결정한다.
 *
 * - `DRAFT`(임시저장): 편집 권한 보유 작성자/관리자는 스튜디오(`/edit`), 그 외는 진행 화면(`/progress`)
 * - `REJECTED`(반려): 편집 권한자는 반려 사유 반영용 스튜디오(`/edit`), 그 외는 검수 결과 화면(`/review`)
 * - `PROPOSAL_READY`(3안 시안 대기): 편집 권한자는 바로 3단계 시안 비교(`/edit?step=3`)로 직행
 * - `QUEUED` / `GENERATING` / `FAILED` / `CANCELED`: 실시간 파이프라인 진행/재시도 화면(`/progress`)
 * - 그 외(`REVIEW_PENDING`, `PUBLISH_PENDING`, `PUBLISH_SCHEDULED`, `PUBLISHED`): 검수·영상 확인실(`/review`)
 */
export function getSmartRequestRoute(
  req: ContentRequestItem,
  role?: UserRole,
  policy?: SystemPolicy | null,
  userId?: number,
): string {
  const canCreate = hasRolePermission(role, "createRequest", policy);
  // 관리자는 모든 요청을 수정할 수 있고, 일반 요청자는 본인 작성 건만 스튜디오 편집 화면 진입 허용
  const canOpenEditor =
    canCreate && (role === "ADMIN" || userId === undefined || req.requesterId === userId);
  if (req.status === "DRAFT") {
    return canOpenEditor ? `/requests/${req.id}/edit` : `/requests/${req.id}/progress`;
  }
  if (req.status === "REJECTED") {
    return canOpenEditor ? `/requests/${req.id}/edit` : `/requests/${req.id}/review`;
  }
  if (req.status === "PROPOSAL_READY") {
    return canOpenEditor ? `/requests/${req.id}/edit?step=3` : `/requests/${req.id}/progress`;
  }
  if (
    req.status === "QUEUED" ||
    req.status === "GENERATING" ||
    req.status === "FAILED" ||
    req.status === "CANCELED"
  ) {
    return `/requests/${req.id}/progress`;
  }
  return `/requests/${req.id}/review`;
}

// ============================================================================
// 2. 커맨드 팔레트 외부 래퍼 & 항목 타입
// ============================================================================

/** 팔레트 목록(빠른 이동 메뉴 + 영상 요청 결과)을 하나의 키보드 인덱스로 통합 관리하기 위한 항목 타입 */
interface PaletteEntry {
  key: string;
  label: string;
  sublabel?: string;
  href: string;
  /** 주 액션("+ 새 영상 만들기") 강조 표시 여부 */
  accent?: boolean;
  /** 영상 요청 항목일 때 상태 배지·번호 렌더링을 위해 원본 객체 보관 */
  request?: ContentRequestItem;
}

/**
 * 통합 검색 모달 외부 래퍼 컴포넌트
 *
 * - `PortalShell` 하단에 상시 마운트되며, `Ctrl+K` 또는 `#cmd-trigger` 클릭으로 열린다.
 */
export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  // Modal 래퍼를 유지해 ESC/닫기 시 returnFocusSelector("#cmd-trigger") 복원이 항상 동작하도록 보장하면서
  // 내부 검색 본문만 조건부 마운트해 닫힌 상태의 불필요한 필터링 연산을 차단 (v2.24)
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="통합 검색"
      maxWidthClass="max-w-xl"
      hideHeader
      returnFocusSelector="#cmd-trigger"
    >
      {open ? <CommandPaletteDialog onClose={onClose} /> : null}
    </Modal>
  );
}

// ============================================================================
// 3. 내부 검색 다이얼로그 (열렸을 때만 마운트)
// ============================================================================

/**
 * 실제 검색 입력·권한별 필터링·키보드 탐색을 담당하는 내부 다이얼로그
 * - 모달이 열려 있는 동안에만 마운트되므로 닫힌 상태에서 `requests` 변경으로 인한 재연산이 없다.
 */
function CommandPaletteDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { currentUser, policy } = useAuthPolicy();
  const { requests } = useRequestsStore();
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);

  /** 검색어와 하이라이트 인덱스를 초기화하고 모달을 닫는다. */
  const handleClose = useCallback(() => {
    setQuery("");
    setActiveIdx(0);
    onClose();
  }, [onClose]);

  // 현재 사용자의 역할 및 시스템 열람 정책(부서 범위 등)에 따라 볼 수 있는 요청만 사전 필터링
  const scopedRequests = useMemo(
    () => requests.filter((r) => canViewRequest(r, currentUser, policy)),
    [requests, currentUser, policy],
  );

  // 역할·권한별 빠른 이동 메뉴 구성 (검색어가 있으면 라벨/보조라벨 기준으로 함께 필터링)
  const quickActions = useMemo<PaletteEntry[]>(() => {
    const items: PaletteEntry[] = [];
    if (hasRolePermission(currentUser?.role, "createRequest", policy)) {
      items.push({
        key: "act-new",
        label: "+ 새 영상 만들기",
        sublabel: "제작",
        href: "/requests/new",
        accent: true,
      });
    }
    items.push({
      key: "act-list",
      label: "제작 현황",
      sublabel: "목록",
      href: "/requests",
    });
    if (hasRolePermission(currentUser?.role, "reviewVideo", policy)) {
      const pending = scopedRequests.filter((r) => r.status === "REVIEW_PENDING");
      items.push({
        key: "act-review",
        label: pending.length > 0 ? `검수 대기 목록 (${pending.length}건)` : "검수 대기 목록",
        sublabel: "검수",
        href: "/requests?status=REVIEW_PENDING",
      });
    }
    if (
      currentUser?.role === "REVIEWER" &&
      hasRolePermission(currentUser.role, "reviewVideo", policy)
    ) {
      items.push({
        key: "act-pub-review",
        label: "완성 영상 보관함 (자막 · 문구 복사)",
        sublabel: "보관",
        href: "/publications",
      });
    }
    if (currentUser?.role === "ADMIN") {
      items.push(
        {
          key: "act-pub",
          label: "완성 영상 보관함 (MP4 · 자막 · 문구)",
          sublabel: "보관",
          href: "/publications",
        },
        {
          key: "act-schedules",
          label: "입시 일정 · 초안 예약 관리",
          sublabel: "일정",
          href: "/admin/settings?tab=schedules",
        },
        {
          key: "act-admin",
          label: "시스템 설정 · 계정 · 비용 · 공식 사진함",
          sublabel: "관리자",
          href: "/admin/settings",
        },
      );
    }
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) =>
      `${item.label} ${item.sublabel ?? ""}`.toLowerCase().includes(q),
    );
  }, [currentUser, policy, query, scopedRequests]);

  // 요청번호(#포함/미포함), 제목, 학과, 요청자명, 상태명 기준 부분 일치 검색 (미입력 시 최신 수정순 5건, 검색 시 최대 6건)
  const matchedRequests = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...scopedRequests].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const list = q
      ? sorted
          .filter((r) => {
            const statusLabel = REQUEST_STATUS_META[r.status]?.label ?? "";
            return `#${r.id} ${r.id} ${r.title} ${r.dept} ${r.requesterName} ${statusLabel}`
              .toLowerCase()
              .includes(q);
          })
          .slice(0, 6)
      : sorted.slice(0, 5);

    return list.map((r) => ({
      key: `req-${r.id}`,
      label: r.title,
      sublabel: r.dept,
      href: getSmartRequestRoute(r, currentUser?.role, policy, currentUser?.id),
      request: r,
    }));
  }, [query, scopedRequests, currentUser, policy]);

  // 빠른 이동 + 영상 요청을 단일 배열로 합쳐 ↑/↓ 순환 키보드 내비게이션 인덱스를 통일
  const allEntries = useMemo(
    () => [...quickActions, ...matchedRequests],
    [quickActions, matchedRequests],
  );

  // 검색 결과 개수가 줄어들어도 인덱스가 배열 범위를 벗어나지 않도록 안전하게 보정
  const safeActiveIdx = Math.min(activeIdx, Math.max(0, allEntries.length - 1));
  const activeOptionId = allEntries[safeActiveIdx]
    ? `cmd-opt-${allEntries[safeActiveIdx].key}`
    : undefined;

  /**
   * 항목 선택 시 모달을 닫고 대상 경로로 이동한다.
   * - 스튜디오 등에 미저장 변경사항이 있어 사용자가 이동을 취소하면(`canNavigateTo === false`) 이동하지 않는다.
   */
  const navigate = useCallback(
    (href: string) => {
      handleClose();
      if (!canNavigateTo(href)) return;
      router.push(href);
    },
    [handleClose, router],
  );

  return (
      <div>
        {/* 상단 검색 입력 바 (ARIA combobox 패턴) */}
        <div className="flex items-center gap-3 border-b hairline px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true" />
          <label htmlFor="command-palette-input" className="sr-only">
            학과, 영상 제목, 요청번호 또는 메뉴 검색
          </label>
          <input
            id="command-palette-input"
            data-autofocus
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={allEntries.length > 0}
            aria-controls="cmd-listbox"
            aria-activedescendant={activeOptionId}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              // 한글 등 IME 조합 중에 Enter/방향키가 입력 확정과 동시에 라우팅을 유발하는 문제 방지
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                if (!allEntries.length) return;
                const next = (safeActiveIdx + 1) % allEntries.length;
                setActiveIdx(next);
                const nextId = `cmd-opt-${allEntries[next].key}`;
                document.getElementById(nextId)?.scrollIntoView({ block: "nearest" });
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                if (!allEntries.length) return;
                const next = (safeActiveIdx - 1 + allEntries.length) % allEntries.length;
                setActiveIdx(next);
                const nextId = `cmd-opt-${allEntries[next].key}`;
                document.getElementById(nextId)?.scrollIntoView({ block: "nearest" });
              } else if (e.key === "Enter" && allEntries[safeActiveIdx]) {
                e.preventDefault();
                navigate(allEntries[safeActiveIdx].href);
              }
            }}
            placeholder="학과, 영상 제목, 요청번호 또는 메뉴 검색…"
            className="w-full bg-transparent text-[0.9375rem] text-[#111418] placeholder:text-[#475569]"
          />
          <button
            type="button"
            onClick={handleClose}
            aria-label="검색 창 닫기"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded border hairline-strong px-2 py-0.5 text-xs font-medium text-[#475569] hover:bg-[#EEF2F6] sm:min-h-0 sm:min-w-0"
          >
            <X className="h-4 w-4 sm:hidden" aria-hidden="true" />
            <span className="hidden sm:inline">ESC</span>
          </button>
        </div>

        {/* 검색 결과 스크롤 영역 (빠른 이동 그룹 + 영상 요청 그룹) */}
        <div className="max-h-96 overflow-y-auto p-2.5 text-sm">
          <div id="cmd-listbox" role="listbox" aria-label="검색 결과">
            {/* 그룹 1: 역할 기반 빠른 이동 메뉴 */}
            {quickActions.length > 0 && (
              <div role="group" aria-labelledby="cmd-group-quick">
                <span
                  id="cmd-group-quick"
                  className="block px-3 py-1.5 text-xs font-semibold text-[#475569]"
                >
                  빠른 이동
                </span>
                {quickActions.map((item, idx) => (
                  <button
                    key={item.key}
                    id={`cmd-opt-${item.key}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={safeActiveIdx === idx}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => navigate(item.href)}
                    className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-left ${
                      safeActiveIdx === idx ? "bg-[#EEF2F6]" : "hover:bg-[#EEF2F6]/60"
                    }`}
                  >
                    <span className={item.accent ? "font-semibold text-[#0F3D75]" : "text-[#111418]"}>
                      {item.label}
                    </span>
                    <span className="text-[0.8125rem] text-[#475569]">{item.sublabel}</span>
                  </button>
                ))}
              </div>
            )}

            {/* 그룹 2: 열람 가능한 영상 요청 검색 결과 */}
            {matchedRequests.length > 0 && (
              <div
                role="group"
                aria-labelledby="cmd-group-requests"
                className={quickActions.length > 0 ? "mt-2 border-t hairline pt-2.5" : ""}
              >
                <span
                  id="cmd-group-requests"
                  className="block px-3 pb-1.5 text-xs font-semibold text-[#475569]"
                >
                  영상 요청
                </span>
                {matchedRequests.map((entry, idx) => {
                  const globalIdx = quickActions.length + idx;
                  const r = entry.request!;
                  return (
                    <button
                      key={entry.key}
                      id={`cmd-opt-${entry.key}`}
                      role="option"
                      tabIndex={-1}
                      aria-selected={safeActiveIdx === globalIdx}
                      type="button"
                      onMouseEnter={() => setActiveIdx(globalIdx)}
                      onClick={() => navigate(entry.href)}
                      className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left ${
                        safeActiveIdx === globalIdx ? "bg-[#EEF2F6]" : "hover:bg-[#EEF2F6]/60"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[#111418]">
                          <span className="tnum mr-1.5 text-xs font-medium text-[#475569]">
                            {`#${r.id}`}
                          </span>
                          {r.title}
                        </div>
                        <div className="text-xs text-[#475569]">{r.dept}</div>
                      </div>
                      <StatusBadge status={r.status} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 메뉴와 요청 모두 일치 항목이 없을 때만 빈 상태 표시 */}
          {allEntries.length === 0 && (
            <div
              role="status"
              className="px-3 py-6 text-center text-sm text-[#475569]"
            >
              일치하는 메뉴나 영상 요청이 없습니다.
            </div>
          )}
        </div>

        {/* 하단 키보드 단축키 안내 및 총 결과 건수 */}
        <div className="flex items-center justify-between border-t hairline bg-[#F8FAFC] px-4 py-2 text-xs text-[#475569]">
          <span className="hidden sm:inline">↑/↓ 이동 · Enter 열기 · ESC 닫기</span>
          <span className="sm:hidden">항목을 눌러 바로 이동</span>
          <span role="status" aria-live="polite" className="tnum">
            {`${allEntries.length}건`}
          </span>
        </div>
      </div>
  );
}
