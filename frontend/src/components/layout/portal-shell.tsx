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
    <div className="min-h-screen bg-[#F3F3EF] text-[#111418]">
      {!isFocusStudio && (
        <header className="sticky top-0 z-30 border-b hairline bg-white/95 backdrop-blur-sm">
          <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-6 lg:px-10">
            {/* Brand + Spacious Top Nav */}
            <div className="flex items-center gap-9">
              <Link href="/" className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F3D75] text-sm font-bold text-white shadow-xs">
                  충
                </span>
                <div className="leading-tight">
                  <div className="text-[15px] font-bold tracking-tight text-[#111418]">
                    충남도립대학교
                  </div>
                  <div className="text-xs text-[#525965]">입시 홍보영상</div>
                </div>
              </Link>

              <nav className="hidden items-center gap-2 md:flex">
                {navItems.map((item) => {
                  const active = item.match(pathname);
                  return (
                    <Link
                      key={item.label}
                      href={item.href}
                      className={cn(
                        "relative flex h-16 items-center gap-2 px-3.5 text-[15px] font-semibold transition-colors",
                        active ? "text-[#0F3D75]" : "text-[#525965] hover:text-[#111418]",
                      )}
                    >
                      <span>{item.label}</span>
                      {typeof item.badge === "number" && item.badge > 0 && (
                        <span className="tnum rounded-md bg-[#FEF3C7] px-1.5 py-0.5 text-xs font-bold text-[#92400E]">
                          {item.badge}
                        </span>
                      )}
                      {active && (
                        <span className="absolute right-3.5 bottom-0 left-3.5 h-[2.5px] rounded-t bg-[#0F3D75]" />
                      )}
                    </Link>
                  );
                })}
              </nav>
            </div>

            {/* Right Utilities */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                className="hidden h-9 cursor-pointer items-center gap-2.5 rounded-lg border hairline-strong bg-[#F7F7F4] px-3 text-[13px] text-[#525965] transition hover:bg-[#ECEBE5] sm:inline-flex"
              >
                <Search className="h-4 w-4" />
                <span>검색</span>
                <kbd className="tnum rounded border hairline bg-white px-1.5 py-0.5 font-sans text-[11px] font-semibold text-[#525965]">
                  Ctrl K
                </kbd>
              </button>

              {generatingList.length > 0 && (
                <Link
                  href={`/requests/${generatingList[0].id}/progress`}
                  className="hidden h-9 items-center gap-2 rounded-lg bg-[#ECEBE5] px-3 text-[13px] font-semibold text-[#111418] transition hover:bg-[#E2E0D8] lg:inline-flex"
                >
                  <span className="dot-pulse h-2 w-2 rounded-full bg-[#0F3D75]" />
                  <span className="tnum">만드는 중 {generatingList.length}</span>
                </Link>
              )}

              <div ref={notifRef} className="relative">
                <button
                  type="button"
                  aria-label="알림"
                  onClick={() => setNotifOpen((v) => !v)}
                  className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[#525965] transition hover:bg-[#ECEBE5] hover:text-[#111418]"
                >
                  <Bell className="h-[18px] w-[18px]" />
                  {unreadCount > 0 && (
                    <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-[#C81E1E]" />
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-88 overflow-hidden rounded-xl border hairline-strong bg-white shadow-xl">
                    <div className="flex items-center justify-between border-b hairline px-4 py-3 text-[13px]">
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
                    <div className="max-h-80 divide-y hairline overflow-y-auto text-[13px]">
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
                            "block w-full cursor-pointer px-4 py-3 text-left transition hover:bg-[#F7F7F4]",
                            !n.read && "bg-[#ECEBE5]/55",
                          )}
                        >
                          <div className="font-medium text-[#111418]">{n.message}</div>
                          <div className="mt-1 text-xs text-[#525965]">{n.createdAt}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div ref={userRef} className="relative">
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((v) => !v)}
                  className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-[13px] font-semibold text-[#111418] transition hover:bg-[#ECEBE5]"
                >
                  <span className="rounded bg-[#ECEBE5] px-2 py-0.5 text-xs font-bold text-[#0F3D75]">
                    {ROLE_LABEL[currentUser.role]}
                  </span>
                  <span className="hidden sm:inline">{currentUser.name}</span>
                  <ChevronDown className="h-4 w-4 text-[#525965]" />
                </button>
                {userMenuOpen && (
                  <div className="absolute right-0 mt-2 w-56 overflow-hidden rounded-xl border hairline-strong bg-white p-1.5 text-[13px] shadow-xl">
                    <div className="border-b hairline px-3 py-2.5">
                      <div className="font-bold">{currentUser.name}</div>
                      <div className="text-xs text-[#525965]">{currentUser.dept}</div>
                    </div>
                    <div className="px-3 pt-2.5 pb-1 text-xs font-semibold text-[#525965]">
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
                          "flex w-full cursor-pointer items-center justify-between rounded-md px-3 py-2 text-left hover:bg-[#ECEBE5]",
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
                        className="flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-left text-[#C81E1E] hover:bg-red-50"
                      >
                        <LogOut className="h-4 w-4" />
                        <span>로그아웃</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {currentUser.role !== "REVIEWER" && (
                <Link
                  href="/requests/new"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0F3D75] px-4 text-[13px] font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C]"
                >
                  <Plus className="h-4 w-4" />
                  <span>새 영상</span>
                </Link>
              )}
            </div>
          </div>

          <div className="flex gap-1 overflow-x-auto border-t hairline px-4 py-2 md:hidden">
            {navItems.map((item) => {
              const active = item.match(pathname);
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className={cn(
                    "shrink-0 rounded-md px-3 py-1.5 text-[13px] font-semibold",
                    active ? "bg-[#0F3D75] text-white" : "text-[#525965]",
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

      <main className={isFocusStudio ? "" : "mx-auto max-w-[1440px] px-6 py-8 lg:px-10"}>
        {children}
      </main>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
      <ScrollToTopButton />
      <ToastViewport />
    </div>
  );
}
