"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { StatusBadge } from "@/components/requests/status-badge";
import { useAppStore } from "@/lib/mock-store";
import type { ContentRequestItem } from "@/types/domain";

export function getSmartRequestRoute(req: ContentRequestItem): string {
  if (req.status === "DRAFT" || req.status === "REJECTED") return `/requests/${req.id}/edit`;
  if (req.status === "PROPOSAL_READY") return `/requests/${req.id}/edit?step=3`;
  if (req.status === "QUEUED" || req.status === "GENERATING" || req.status === "FAILED") {
    return `/requests/${req.id}/progress`;
  }
  return `/requests/${req.id}/review`;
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
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const matched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return requests.slice(0, 5);
    return requests
      .filter((r) => `${r.title} ${r.dept} ${r.requesterName}`.toLowerCase().includes(q))
      .slice(0, 6);
  }, [query, requests]);

  if (!open) return null;

  const navigate = (href: string) => {
    onClose();
    setQuery("");
    router.push(href);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 px-4 pt-20 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl border hairline-strong bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b hairline px-4 py-3">
          <Search className="h-4 w-4 text-[#525866]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="학과, 영상 제목 또는 메뉴 검색…"
            className="w-full bg-transparent text-sm text-[#111315] outline-none placeholder:text-[#9CA3AF]"
          />
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded px-1.5 py-0.5 text-[11px] text-[#525866] hover:bg-[#F0EFEA]"
          >
            ESC
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 text-xs">
          <div className="px-2.5 py-1 text-[11px] font-semibold text-[#525866]">빠른 이동</div>
          <button
            type="button"
            onClick={() => navigate("/requests/new")}
            className="flex w-full cursor-pointer items-center justify-between rounded-md px-3 py-2 text-left hover:bg-[#F0EFEA]"
          >
            <span className="font-semibold text-[#0F3D75]">+ 새 영상 만들기</span>
            <span className="text-[#525866]">제작</span>
          </button>
          <button
            type="button"
            onClick={() => navigate("/requests")}
            className="flex w-full cursor-pointer items-center justify-between rounded-md px-3 py-2 text-left hover:bg-[#F0EFEA]"
          >
            <span>제작 현황 · 자동 규칙</span>
            <span className="text-[#525866]">목록</span>
          </button>
          <button
            type="button"
            onClick={() => navigate("/publications")}
            className="flex w-full cursor-pointer items-center justify-between rounded-md px-3 py-2 text-left hover:bg-[#F0EFEA]"
          >
            <span>배포 관리</span>
            <span className="text-[#525866]">배포</span>
          </button>
          {currentUser?.role === "ADMIN" && (
            <button
              type="button"
              onClick={() => navigate("/admin/settings")}
              className="flex w-full cursor-pointer items-center justify-between rounded-md px-3 py-2 text-left hover:bg-[#F0EFEA]"
            >
              <span>시스템 설정 · 계정 · 비용</span>
              <span className="text-[#525866]">관리자</span>
            </button>
          )}

          <div className="mt-2 border-t hairline px-2.5 pt-2 pb-1 text-[11px] font-semibold text-[#525866]">
            영상 요청
          </div>
          {matched.length === 0 ? (
            <div className="px-3 py-4 text-center text-[#525866]">일치하는 요청이 없어요.</div>
          ) : (
            matched.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => navigate(getSmartRequestRoute(r))}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-3 py-2 text-left hover:bg-[#F0EFEA]"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-[#111315]">{r.title}</div>
                  <div className="text-[11px] text-[#525866]">{r.dept}</div>
                </div>
                <StatusBadge status={r.status} />
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
