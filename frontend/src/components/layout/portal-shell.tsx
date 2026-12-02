"use client";

import { Bell, ChevronDown, LogOut, Plus, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { CommandPalette } from "@/components/layout/command-palette";
import { ScrollToTopButton } from "@/components/ui/scroll-to-top";
import { ToastViewport } from "@/components/ui/toast-viewport";
import { IS_DEMO_MODE, PORTAL_META } from "@/lib/config";
import { useAppStore } from "@/lib/mock-store";
import { cn } from "@/lib/utils/cn";
import { ROLE_LABEL, type UserRole } from "@/types/domain";

export function PortalShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    hydrated,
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
    if (hydrated && !currentUser) {
      router.replace("/login");
    }
  }, [hydrated, currentUser, router]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.key === "Escape") {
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

  if (!hydrated) {
    return (
      <div className="min-h-screen bg-[#F3F3EF]">
        <div className="h-16 border-b hairline bg-white" />
        <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-8 sm:px-6 lg:px-10">
          <div className="h-44 animate-pulse rounded-xl bg-white/80" />
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-60 animate-pulse rounded-xl bg-white/80" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!currentUser) return null;

  const reviewPendingList = requests.filter((r) => r.status === "REVIEW_PENDING");
  const generatingList = requests.filter((r) => {
    if (currentUser.role === "REQUESTER" && r.requesterId !== currentUser.id) return false;
    return r.status === "GENERATING" || r.status === "QUEUED";
  });
  const unreadCount = notifications.filter((n) => !n.read).length;
  const firstReviewHref = reviewPendingList[0]
    ? `/requests/${reviewPendingList[0].id}/review`
    : "/requests?status=REVIEW_PENDING";

  // 역할별 실제 접근 가능한 주 메뉴만 노출
  const navItems: {
    href: string;
    label: string;
    badge?: number;
    match: (p: string) => boolean;
  }[] = [
    { href: "/", label: "홈", match: (p) => p === "/" },
    {
      href: "/requests",
      label: "제작 현황",
      match: (p) => p === "/requests" || (p.startsWith("/requests/") && !p.endsWith("/review")),
    },
    ...(currentUser.role === "REVIEWER" || currentUser.role === "ADMIN"
      ? [
          {
            href: firstReviewHref,
            label: "검수실",
            badge: reviewPendingList.length,
            match: (p: string) => p.endsWith("/review"),
          },
        ]
      : []),
    ...(currentUser.role === "ADMIN"
      ? [
          {
            href: "/publications",
            label: "배포",
            match: (p: string) => p.startsWith("/publications"),
          },
          {
            href: "/admin/settings",
            label: "설정",
            match: (p: string) => p.startsWith("/admin"),
          },
        ]
      : []),
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#F3F3EF] text-[#111418]">
      {!isFocusStudio && (
        <header className="sticky top-0 z-30 border-b hairline bg-white/95 backdrop-blur-sm">
          <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-10">
            {/* Brand + Spacious Single-Line Nav */}
            <div className="flex min-w-0 items-center gap-4 lg:gap-8">
              <Link href="/" className="flex shrink-0 items-center gap-2 whitespace-nowrap sm:gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F3D75] text-sm font-bold text-white shadow-xs sm:h-9 sm:w-9">
                  충
                </span>
                <div className="leading-tight">
                  <div className="whitespace-nowrap text-sm font-bold tracking-tight text-[#111418] sm:text-[15px]">
                    <span className="sm:hidden">충남도립대</span>
                    <span className="hidden sm:inline">{PORTAL_META.universityName}</span>
                  </div>
                  <div className="hidden whitespace-nowrap text-xs text-[#525965] sm:block">
                    입시 홍보영상
                  </div>
                </div>
              </Link>

              <nav aria-label="주 메뉴" className="hidden items-center gap-1 md:flex">
                {navItems.map((item) => {
                  const active = item.match(pathname);
                  return (
                    <Link
                      key={item.label}
                      href={item.href}
                      className={cn(
                        "relative flex h-16 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[15px] font-semibold transition-colors lg:px-3.5",
                        active ? "text-[#0F3D75]" : "text-[#525965] hover:text-[#111418]",
                      )}
                    >
                      <span>{item.label}</span>
                      {typeof item.badge === "number" && item.badge > 0 && (
                        <span className="tnum shrink-0 rounded-md bg-[#FEF3C7] px-1.5 py-0.5 text-xs font-bold text-[#92400E]">
                          {item.badge}
                        </span>
                      )}
                      {active && (
                        <span className="absolute right-3 bottom-0 left-3 h-[2.5px] rounded-t bg-[#0F3D75]" />
                      )}
                    </Link>
                  );
                })}
              </nav>
            </div>

            {/* Right Utilities (All whitespace-nowrap shrink-0, zero mobile overlap) */}
            <div className="flex shrink-0 items-center gap-1 sm:gap-2.5">
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                aria-label="통합 검색 열기"
                className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg border hairline-strong bg-[#F7F7F4] text-[13px] text-[#525965] transition hover:bg-[#ECEBE5] sm:h-9 sm:w-auto sm:px-3"
              >
                <Search className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">검색</span>
                <kbd className="tnum hidden rounded border hairline bg-white px-1.5 py-0.5 font-sans text-[11px] font-semibold text-[#525965] xl:inline">
                  Ctrl K
                </kbd>
              </button>

              {generatingList.length > 0 && (
                <Link
                  href={`/requests/${generatingList[0].id}/progress`}
                  className="hidden h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#ECEBE5] px-3 text-[13px] font-semibold text-[#111418] transition hover:bg-[#E2E0D8] xl:inline-flex"
                >
                  <span className="dot-pulse h-2 w-2 shrink-0 rounded-full bg-[#0F3D75]" />
                  <span className="tnum">만드는 중 {generatingList.length}</span>
                </Link>
              )}

              <div ref={notifRef} className="relative shrink-0">
                <button
                  type="button"
                  aria-label="알림"
                  aria-expanded={notifOpen}
                  onClick={() => setNotifOpen((v) => !v)}
                  className="relative flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#525965] transition hover:bg-[#ECEBE5] hover:text-[#111418] sm:h-9 sm:w-9"
                >
                  <Bell className="h-[18px] w-[18px]" />
                  {unreadCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#C81E1E] sm:top-2 sm:right-2" />
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 max-w-[90vw] overflow-hidden rounded-xl border hairline-strong bg-white shadow-xl sm:w-88">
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
                    <div className="max-h-80 divide-y divide-hairline overflow-y-auto text-[13px]">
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
                          <div className="tnum mt-1 text-xs text-[#525965]">{n.createdAt}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div ref={userRef} className="relative shrink-0">
                <button
                  type="button"
                  aria-expanded={userMenuOpen}
                  onClick={() => setUserMenuOpen((v) => !v)}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg px-1.5 text-[13px] font-semibold text-[#111418] transition hover:bg-[#ECEBE5] sm:h-9 sm:gap-2 sm:px-2.5"
                >
                  <span className="shrink-0 whitespace-nowrap rounded bg-[#ECEBE5] px-1.5 py-0.5 text-[11px] font-bold text-[#0F3D75] sm:px-2 sm:text-xs">
                    {ROLE_LABEL[currentUser.role]}
                  </span>
                  <span className="hidden whitespace-nowrap sm:inline">{currentUser.name}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#525965] sm:h-4 sm:w-4" />
                </button>
                {userMenuOpen && (
                  <div className="absolute right-0 mt-2 w-56 overflow-hidden rounded-xl border hairline-strong bg-white p-1.5 text-[13px] shadow-xl">
                    <div className="border-b hairline px-3 py-2.5">
                      <div className="font-bold text-[#111418]">{currentUser.name}</div>
                      <div className="text-xs text-[#525965]">
                        {currentUser.dept} · {ROLE_LABEL[currentUser.role]}
                      </div>
                    </div>

                    {IS_DEMO_MODE && (
                      <div className="border-b hairline py-1">
                        <div className="px-3 pt-1.5 pb-1 text-xs font-semibold text-[#525965]">
                          개발자 역할 전환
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
                      </div>
                    )}

                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          setNotifOpen(false);
                          logout();
                          router.push("/login");
                        }}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-left font-medium text-[#C81E1E] hover:bg-red-50"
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
                  className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[#0F3D75] px-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C] sm:h-9 sm:gap-1.5 sm:px-4 sm:text-[13px]"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                  <span>새 영상</span>
                </Link>
              )}
            </div>
          </div>

          {/* Mobile Sub Navigation */}
          <nav
            aria-label="모바일 주 메뉴"
            className="flex gap-1.5 overflow-x-auto border-t hairline px-4 py-2 md:hidden"
          >
            {navItems.map((item) => {
              const active = item.match(pathname);
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className={cn(
                    "shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-semibold",
                    active ? "bg-[#0F3D75] text-white" : "text-[#525965] hover:bg-[#ECEBE5]",
                  )}
                >
                  {item.label}
                  {typeof item.badge === "number" && item.badge > 0 ? ` (${item.badge})` : ""}
                </Link>
              );
            })}
          </nav>
        </header>
      )}

      <main
        className={
          isFocusStudio
            ? "flex-1"
            : "mx-auto w-full max-w-[1440px] flex-1 px-4 pt-7 pb-20 sm:px-6 lg:px-10 lg:pt-8"
        }
      >
        {children}
      </main>

      {!isFocusStudio && (
        <footer className="border-t hairline bg-white/70">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-[#525965] sm:px-6 lg:px-10">
            <div>
              {PORTAL_META.universityName} {PORTAL_META.departmentName} · {PORTAL_META.address} ·
              문의 {PORTAL_META.phone}
            </div>
            <div className="tnum">입시 홍보영상 자동 제작 포털 {PORTAL_META.version}</div>
          </div>
        </footer>
      )}

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
      <ScrollToTopButton />
      <ToastViewport />
    </div>
  );
}
