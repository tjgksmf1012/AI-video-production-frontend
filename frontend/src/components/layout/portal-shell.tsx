"use client";

import { Bell, ChevronDown, LogOut, Plus, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { CommandPalette } from "@/components/layout/command-palette";
import { ScrollToTopButton } from "@/components/ui/scroll-to-top";
import { ToastViewport } from "@/components/ui/toast-viewport";
import { useAppStore } from "@/lib/mock-store";
import { cn } from "@/lib/utils/cn";
import { ROLE_LABEL, type UserRole } from "@/types/domain";

export function PortalShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    currentUser,
    requests,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    quickLoginAsRole,
    logout,
  } = useAppStore();

  const [cmdOpen, setCmdOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);

  // S03 집중 제작 화면(/requests/new, /requests/[id]/edit)에서는 상단 메뉴를 숨겨 집중 모드 제공
  const isFocusStudio =
    pathname === "/requests/new" || /^\/requests\/[^/]+\/edit$/.test(pathname);

  useEffect(() => {
    if (!currentUser) {
      router.replace("/login");
    }
  }, [currentUser, router]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.key === "Escape") {
        setCmdOpen(false);
        setNotifOpen(false);
        setUserMenuOpen(false);
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false);
      if (userRef.current && !userRef.current.contains(e.target as Node)) setUserMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onClickOutside);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onClickOutside);
    };
  }, []);

  if (!currentUser) return null;

  const reviewPendingList = requests.filter((r) => r.status === "REVIEW_PENDING");
  const generatingList = requests.filter((r) => r.status === "GENERATING" || r.status === "QUEUED");
  const unreadCount = notifications.filter((n) => !n.read).length;
  const firstReviewHref = reviewPendingList[0]
    ? `/requests/${reviewPendingList[0].id}/review`
    : "/requests?status=REVIEW_PENDING";

  const navItems = [
    { href: "/", label: "홈", match: (p: string) => p === "/" },
    {
      href: "/requests",
      label: "제작 현황",
      match: (p: string) =>
        p === "/requests" || (p.startsWith("/requests/") && !p.endsWith("/review")),
    },
    {
      href: firstReviewHref,
      label: "검수실",
      badge: reviewPendingList.length,
      match: (p: string) => p.endsWith("/review"),
    },
    {
      href: "/publications",
      label: "배포",
      match: (p: string) => p.startsWith("/publications"),
    },
    ...(currentUser.role === "ADMIN"
      ? [
          {
            href: "/admin/settings",
            label: "설정",
            match: (p: string) => p.startsWith("/admin"),
          },
        ]
      : []),
  ];

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-[#111315]">
      {!isFocusStudio && (
        <header className="sticky top-0 z-30 border-b hairline bg-white/95 backdrop-blur-sm">
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
            {/* Brand + Minimal Top Nav */}
            <div className="flex items-center gap-7">
              <Link href="/" className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[#0F3D75] text-xs font-bold text-white">
                  충
                </span>
                <div className="leading-tight">
                  <div className="text-sm font-bold tracking-tight text-[#111315]">
                    충남도립대학교
                  </div>
                  <div className="text-[11px] text-[#525866]">입시 홍보영상</div>
                </div>
              </Link>

              <nav className="hidden items-center gap-1 md:flex">
                {navItems.map((item) => {
                  const active = item.match(pathname);
                  return (
                    <Link
                      key={item.label}
                      href={item.href}
                      className={cn(
                        "relative flex h-14 items-center gap-1.5 px-3 text-xs font-semibold transition-colors",
                        active
                          ? "text-[#0F3D75]"
                          : "text-[#525866] hover:text-[#111315]",
                      )}
                    >
                      <span>{item.label}</span>
                      {typeof item.badge === "number" && item.badge > 0 && (
                        <span className="tnum rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[11px] font-bold text-[#92400E]">
                          {item.badge}
                        </span>
                      )}
                      {active && (
                        <span className="absolute right-3 bottom-0 left-3 h-0.5 bg-[#0F3D75]" />
                      )}
                    </Link>
                  );
                })}
              </nav>
            </div>

            {/* Right Utilities */}
            <div className="flex items-center gap-2">
              {/* Ctrl+K Search Trigger */}
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                className="hidden cursor-pointer items-center gap-2 rounded-md border hairline-strong bg-[#F7F7F5] px-2.5 py-1.5 text-xs text-[#525866] transition hover:bg-[#F0EFEA] sm:inline-flex"
              >
                <Search className="h-3.5 w-3.5" />
                <span>검색</span>
                <kbd className="tnum rounded bg-white px-1 py-0.5 text-[10px] font-semibold">
                  ⌘K
                </kbd>
              </button>

              {/* Background Generation Live Tray */}
              {generatingList.length > 0 && (
                <Link
                  href={`/requests/${generatingList[0].id}/progress`}
                  className="hidden items-center gap-1.5 rounded-md bg-[#F0EFEA] px-2.5 py-1.5 text-xs font-semibold text-[#111315] transition hover:bg-[#E5E4DE] lg:inline-flex"
                >
                  <span className="dot-pulse h-2 w-2 rounded-full bg-[#0F3D75]" />
                  <span className="tnum">만드는 중 {generatingList.length}</span>
                </Link>
              )}

              {/* Notifications */}
              <div ref={notifRef} className="relative">
                <button
                  type="button"
                  aria-label="알림"
                  onClick={() => setNotifOpen((v) => !v)}
                  className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-[#525866] transition hover:bg-[#F0EFEA] hover:text-[#111315]"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#C81E1E]" />
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-lg border hairline-strong bg-white shadow-xl">
                    <div className="flex items-center justify-between border-b hairline px-3.5 py-2.5 text-xs">
                      <span className="font-bold">알림 {unreadCount > 0 ? `(${unreadCount})` : ""}</span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllNotificationsRead}
                          className="cursor-pointer font-semibold text-[#0F3D75] hover:underline"
                        >
                          모두 읽음
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 divide-y hairline overflow-y-auto text-xs">
                      {notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            markNotificationRead(n.id);
                            setNotifOpen(false);
                            router.push(n.targetUrl);
                          }}
                          className={cn(
                            "block w-full cursor-pointer px-3.5 py-3 text-left transition hover:bg-[#F7F7F5]",
                            !n.read && "bg-[#F0EFEA]/50",
                          )}
                        >
                          <div className="font-medium text-[#111315]">{n.message}</div>
                          <div className="mt-1 text-[11px] text-[#525866]">{n.createdAt}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* User & Quick Role Switcher */}
              <div ref={userRef} className="relative">
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((v) => !v)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-[#111315] transition hover:bg-[#F0EFEA]"
                >
                  <span className="rounded bg-[#F0EFEA] px-1.5 py-0.5 text-[11px] font-semibold text-[#0F3D75]">
                    {ROLE_LABEL[currentUser.role]}
                  </span>
                  <span className="hidden sm:inline">{currentUser.name}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-[#525866]" />
                </button>
                {userMenuOpen && (
                  <div className="absolute right-0 mt-2 w-52 overflow-hidden rounded-lg border hairline-strong bg-white p-1.5 text-xs shadow-xl">
                    <div className="border-b hairline px-2.5 py-2">
                      <div className="font-bold">{currentUser.name}</div>
                      <div className="text-[11px] text-[#525866]">{currentUser.dept}</div>
                    </div>
                    <div className="px-2.5 pt-2 pb-1 text-[11px] font-semibold text-[#525866]">
                      역할 체험 전환
                    </div>
                    {(["REQUESTER", "REVIEWER", "ADMIN"] as UserRole[]).map((role) => (
                      <button
                        key={role}
                        type="button"
                        onClick={() => {
                          quickLoginAsRole(role);
                          setUserMenuOpen(false);
                        }}
                        className={cn(
                          "flex w-full cursor-pointer items-center justify-between rounded px-2.5 py-1.5 text-left hover:bg-[#F0EFEA]",
                          currentUser.role === role && "font-bold text-[#0F3D75]",
                        )}
                      >
                        <span>{ROLE_LABEL[role]}</span>
                        {currentUser.role === role && <span>✓</span>}
                      </button>
                    ))}
                    <div className="mt-1 border-t hairline pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          logout();
                          router.push("/login");
                        }}
                        className="flex w-full cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-left text-[#C81E1E] hover:bg-red-50"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>로그아웃</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Primary Action CTA */}
              {currentUser.role !== "REVIEWER" && (
                <Link
                  href="/requests/new"
                  className="inline-flex items-center gap-1 rounded-md bg-[#0F3D75] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0A2E5C]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>새 영상</span>
                </Link>
              )}
            </div>
          </div>

          {/* Mobile compact nav */}
          <div className="flex gap-1 overflow-x-auto border-t hairline px-4 py-1.5 md:hidden">
            {navItems.map((item) => {
              const active = item.match(pathname);
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className={cn(
                    "shrink-0 rounded-md px-2.5 py-1 text-xs font-semibold",
                    active ? "bg-[#0F3D75] text-white" : "text-[#525866]",
                  )}
                >
                  {item.label}
                  {typeof item.badge === "number" && item.badge > 0 ? ` (${item.badge})` : ""}
                </Link>
              );
            })}
          </div>
        </header>
      )}

      <main className={isFocusStudio ? "" : "mx-auto max-w-6xl px-4 py-6 sm:px-6"}>{children}</main>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
      <ScrollToTopButton />
      <ToastViewport />
    </div>
  );
}
