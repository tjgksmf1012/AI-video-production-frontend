"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";

import { StatusBadge } from "@/components/requests/status-badge";
import { Modal } from "@/components/ui/modal";
import { canViewRequest, useAppStore } from "@/lib/mock-store";
import { canNavigateTo } from "@/lib/utils/nav-guard";
import { hasRolePermission } from "@/lib/utils/permissions";
import type { ContentRequestItem, SystemPolicy, UserRole } from "@/types/domain";

export function getSmartRequestRoute(
  req: ContentRequestItem,
  role?: UserRole,
  policy?: SystemPolicy | null,
  userId?: number,
): string {
  const canCreate = hasRolePermission(role, "createRequest", policy);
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

interface PaletteEntry {
  key: string;
  label: string;
  sublabel?: string;
  href: string;
  accent?: boolean;
  request?: ContentRequestItem;
}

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

function CommandPaletteDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { requests, currentUser, policy } = useAppStore();
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);

  const handleClose = useCallback(() => {
    setQuery("");
    setActiveIdx(0);
    onClose();
  }, [onClose]);

  const scopedRequests = useMemo(
    () => requests.filter((r) => canViewRequest(r, currentUser, policy)),
    [requests, currentUser, policy],
  );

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
        label: "배포 현황",
        sublabel: "배포",
        href: "/publications",
      });
    }
    if (currentUser?.role === "ADMIN") {
      items.push(
        {
          key: "act-pub",
          label: "배포 관리",
          sublabel: "배포",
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
          label: "시스템 설정 · 계정 · 비용",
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

  const matchedRequests = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? scopedRequests
          .filter((r) =>
            `#${r.id} ${r.id} ${r.title} ${r.dept} ${r.requesterName}`.toLowerCase().includes(q),
          )
          .slice(0, 6)
      : scopedRequests.slice(0, 5);

    return list.map((r) => ({
      key: `req-${r.id}`,
      label: r.title,
      sublabel: r.dept,
      href: getSmartRequestRoute(r, currentUser?.role, policy, currentUser?.id),
      request: r,
    }));
  }, [query, scopedRequests, currentUser, policy]);

  const allEntries = useMemo(
    () => [...quickActions, ...matchedRequests],
    [quickActions, matchedRequests],
  );

  const safeActiveIdx = Math.min(activeIdx, Math.max(0, allEntries.length - 1));
  const activeOptionId = allEntries[safeActiveIdx]
    ? `cmd-opt-${allEntries[safeActiveIdx].key}`
    : undefined;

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
            placeholder="학과, 영상 제목, 요청번호(#971) 또는 메뉴 검색…"
            className="w-full bg-transparent text-[0.9375rem] text-[#111418] placeholder:text-[#64748B]"
          />
          <button
            type="button"
            onClick={handleClose}
            aria-label="검색 창 닫기"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded border hairline-strong px-2 py-0.5 text-xs font-medium text-[#475569] hover:bg-[#EEF2F6] sm:min-h-0 sm:min-w-0"
          >
            ESC
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2.5 text-sm">
          <div id="cmd-listbox" role="listbox" aria-label="검색 결과">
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
                          <span className="tnum mr-1.5 text-xs font-medium text-[#64748B]">#{r.id}</span>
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

          {matchedRequests.length === 0 && (
            <div
              role="status"
              className={`${quickActions.length > 0 ? "mt-2 border-t hairline pt-4" : ""} px-3 py-6 text-center text-sm text-[#475569]`}
            >
              일치하는 요청이 없습니다.
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t hairline bg-[#F8FAFC] px-4 py-2 text-xs text-[#475569]">
          <span>↑/↓ 이동 · Enter 열기 · ESC 닫기</span>
          <span className="tnum">{allEntries.length}건</span>
        </div>
      </div>
  );
}
