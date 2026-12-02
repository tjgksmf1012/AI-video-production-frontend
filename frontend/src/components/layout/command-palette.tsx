"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { StatusBadge } from "@/components/requests/status-badge";
import { Modal } from "@/components/ui/modal";
import { useAppStore } from "@/lib/mock-store";
import type { ContentRequestItem, UserRole } from "@/types/domain";

export function getSmartRequestRoute(req: ContentRequestItem, role?: UserRole): string {
  if (req.status === "DRAFT" || req.status === "REJECTED") {
    return role === "REVIEWER" ? `/requests/${req.id}/review` : `/requests/${req.id}/edit`;
  }
  if (req.status === "PROPOSAL_READY") {
    return role === "REVIEWER" ? `/requests/${req.id}/progress` : `/requests/${req.id}/edit?step=3`;
  }
  if (req.status === "QUEUED" || req.status === "GENERATING" || req.status === "FAILED") {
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
  const router = useRouter();
  const { requests, currentUser } = useAppStore();
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleClose = useCallback(() => {
    setQuery("");
    setActiveIdx(0);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const quickActions = useMemo<PaletteEntry[]>(() => {
    const items: PaletteEntry[] = [];
    if (currentUser?.role !== "REVIEWER") {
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
      label: currentUser?.role === "ADMIN" ? "제작 현황 · 자동 생성 규칙" : "제작 현황",
      sublabel: "목록",
      href: "/requests",
    });
    if (currentUser?.role === "ADMIN") {
      items.push(
        {
          key: "act-pub",
          label: "배포 관리",
          sublabel: "배포",
          href: "/publications",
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
  }, [currentUser, query]);

  const matchedRequests = useMemo<PaletteEntry[]>(() => {
    const scoped =
      currentUser?.role === "REQUESTER"
        ? requests.filter((r) => r.requesterId === currentUser.id)
        : requests;
    const q = query.trim().toLowerCase();
    const list = q
      ? scoped
          .filter((r) => `${r.title} ${r.dept} ${r.requesterName}`.toLowerCase().includes(q))
          .slice(0, 6)
      : scoped.slice(0, 5);

    return list.map((r) => ({
      key: `req-${r.id}`,
      label: r.title,
      sublabel: r.dept,
      href: getSmartRequestRoute(r, currentUser?.role),
      request: r,
    }));
  }, [query, requests, currentUser]);

  const allEntries = useMemo(
    () => [...quickActions, ...matchedRequests],
    [quickActions, matchedRequests],
  );

  const safeActiveIdx = Math.min(activeIdx, Math.max(0, allEntries.length - 1));

  const navigate = useCallback(
    (href: string) => {
      handleClose();
      router.push(href);
    },
    [handleClose, router],
  );

  return (
    <Modal open={open} onClose={handleClose} title="통합 검색" maxWidthClass="max-w-xl" hideHeader>
      <div
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIdx((i) => (allEntries.length ? (i + 1) % allEntries.length : 0));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIdx((i) =>
              allEntries.length ? (i - 1 + allEntries.length) % allEntries.length : 0,
            );
          } else if (e.key === "Enter" && allEntries[safeActiveIdx]) {
            e.preventDefault();
            navigate(allEntries[safeActiveIdx].href);
          }
        }}
      >
        <div className="flex items-center gap-3 border-b hairline px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-[#525965]" />
          <label htmlFor="command-palette-input" className="sr-only">
            학과, 영상 제목 또는 메뉴 검색
          </label>
          <input
            id="command-palette-input"
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            placeholder="학과, 영상 제목 또는 메뉴 검색…"
            className="w-full bg-transparent text-[15px] text-[#111418] outline-none placeholder:text-[#9CA3AF]"
          />
          <button
            type="button"
            onClick={handleClose}
            className="shrink-0 cursor-pointer rounded border hairline px-2 py-0.5 text-xs font-medium text-[#525965] hover:bg-[#ECEBE5]"
          >
            ESC
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2.5 text-sm">
          {quickActions.length > 0 && (
            <>
              <div className="px-3 py-1.5 text-xs font-semibold text-[#525965]">빠른 이동</div>
              {quickActions.map((item, idx) => (
                <button
                  key={item.key}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => navigate(item.href)}
                  className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-left ${
                    safeActiveIdx === idx ? "bg-[#ECEBE5]" : "hover:bg-[#ECEBE5]/60"
                  }`}
                >
                  <span className={item.accent ? "font-semibold text-[#0F3D75]" : "text-[#111418]"}>
                    {item.label}
                  </span>
                  <span className="text-[13px] text-[#525965]">{item.sublabel}</span>
                </button>
              ))}
            </>
          )}

          <div
            className={`${quickActions.length > 0 ? "mt-2 border-t hairline pt-2.5" : ""} px-3 pb-1.5 text-xs font-semibold text-[#525965]`}
          >
            영상 요청
          </div>
          {matchedRequests.length === 0 ? (
            <div className="px-3 py-6 text-center text-sm text-[#525965]">
              일치하는 요청이 없습니다.
            </div>
          ) : (
            matchedRequests.map((entry, idx) => {
              const globalIdx = quickActions.length + idx;
              const r = entry.request!;
              return (
                <button
                  key={entry.key}
                  type="button"
                  onMouseEnter={() => setActiveIdx(globalIdx)}
                  onClick={() => navigate(entry.href)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left ${
                    safeActiveIdx === globalIdx ? "bg-[#ECEBE5]" : "hover:bg-[#ECEBE5]/60"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[#111418]">{r.title}</div>
                    <div className="text-xs text-[#525965]">{r.dept}</div>
                  </div>
                  <StatusBadge status={r.status} />
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t hairline bg-[#FAF9F7] px-4 py-2 text-xs text-[#525965]">
          <span>↑/↓ 이동 · Enter 열기 · ESC 닫기</span>
          <span className="tnum">{allEntries.length}건</span>
        </div>
      </div>
    </Modal>
  );
}
