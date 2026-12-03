"use client";

import { Bell, ChevronDown, Eye, EyeOff, KeyRound, LogOut, Plus, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { CommandPalette } from "@/components/layout/command-palette";
import { CnsuLogo } from "@/components/ui/cnsu-logo";
import { Modal } from "@/components/ui/modal";
import { ScrollToTopButton } from "@/components/ui/scroll-to-top";
import { ToastViewport } from "@/components/ui/toast-viewport";
import { IS_DEMO_MODE, PORTAL_META } from "@/lib/config";
import { useAppStore } from "@/lib/mock-store";
import { cn } from "@/lib/utils/cn";
import { ROLE_LABEL, type UserRole } from "@/types/domain";

function getPageTitleForPath(pathname: string): string {
  const suffix = "충남도립대학교 입시 홍보영상 포털";
  if (pathname === "/") return `홈 | ${suffix}`;
  if (pathname === "/requests/new") return `새 영상 만들기 | ${suffix}`;
  if (/^\/requests\/[^/]+\/edit$/.test(pathname)) return `영상 요청 수정 | ${suffix}`;
  if (/^\/requests\/[^/]+\/progress$/.test(pathname)) return `제작 진행 현황 | ${suffix}`;
  if (/^\/requests\/[^/]+\/review$/.test(pathname)) return `검수실 | ${suffix}`;
  if (pathname.startsWith("/requests")) return `제작 현황 | ${suffix}`;
  if (pathname.startsWith("/publications")) return `배포 관리 | ${suffix}`;
  if (pathname.startsWith("/admin")) return `시스템 설정 | ${suffix}`;
  return suffix;
}

export function PortalShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    hydrated,
    currentUser,
    sessionExpired,
    clearSessionExpired,
    requests,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    quickLoginAsRole,
    changePassword,
    login,
    logout,
  } = useAppStore();

  const [cmdOpen, setCmdOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [pwModalOpen, setPwModalOpen] = useState(false);

  // 비밀번호 변경 폼 상태
  const [curPw, setCurPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSubmitting, setPwSubmitting] = useState(false);

  // 401 세션 만료 재로그인 폼 상태
  const [reloginPw, setReloginPw] = useState("");
  const [reloginError, setReloginError] = useState<string | null>(null);
  const [reloginSubmitting, setReloginSubmitting] = useState(false);

  const notifRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);

  const isFocusStudio =
    pathname === "/requests/new" || /^\/requests\/[^/]+\/edit$/.test(pathname);

  // KWCAG 2.2 페이지별 동적 <title> 설정
  useEffect(() => {
    document.title = getPageTitleForPath(pathname);
  }, [pathname]);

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
      <div className="min-h-screen bg-[#F4F4F1]">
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

  const mustForceChangePw = Boolean(currentUser.mustChangePassword);
  const reviewPendingList = requests.filter((r) => r.status === "REVIEW_PENDING");
  const generatingList = requests.filter((r) => {
    if (currentUser.role === "REQUESTER" && r.requesterId !== currentUser.id) return false;
    return r.status === "GENERATING" || r.status === "QUEUED";
  });
  const unreadCount = notifications.filter((n) => !n.read).length;
  const firstReviewHref = reviewPendingList[0]
    ? `/requests/${reviewPendingList[0].id}/review`
    : "/requests?status=REVIEW_PENDING";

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

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (pwSubmitting) return;
    setPwError(null);
    if (newPw !== confirmPw) {
      setPwError("새 비밀번호와 확인 비밀번호가 일치하지 않습니다.");
      return;
    }
    setPwSubmitting(true);
    try {
      const res = await changePassword(curPw, newPw);
      if (!res.ok) {
        setPwError(res.error ?? "비밀번호를 변경할 수 없습니다.");
        return;
      }
      setCurPw("");
      setNewPw("");
      setConfirmPw("");
      setPwModalOpen(false);
    } finally {
      setPwSubmitting(false);
    }
  };

  const handleReloginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (reloginSubmitting) return;
    setReloginError(null);
    setReloginSubmitting(true);
    try {
      const res = await login(currentUser.email, reloginPw, true);
      if (!res.ok) {
        setReloginError(res.error ?? "비밀번호를 다시 확인해 주세요.");
        return;
      }
      setReloginPw("");
      clearSessionExpired();
    } finally {
      setReloginSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F4F1] text-[#111827]">
      {/* KWCAG 2.2 반복 영역 건너뛰기 링크 */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[80] focus:rounded-lg focus:bg-[#0F3D75] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
      >
        본문 바로가기
      </a>

      {!isFocusStudio && (
        <header className="sticky top-0 z-30 border-b hairline bg-white/95 backdrop-blur-sm">
          <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-10">
            {/* Brand + Desktop Single-Line Nav (lg: 1024px 이상에서만 1줄 배치 → 768~1023px 겹침 원천 차단) */}
            <div className="flex min-w-0 items-center gap-4 lg:gap-8">
              <Link
                href="/"
                className="flex shrink-0 items-center gap-2 whitespace-nowrap sm:gap-2.5"
              >
                <CnsuLogo className="h-8 w-8 sm:h-9 sm:w-9" />
                <div className="leading-tight">
                  <div className="whitespace-nowrap text-sm font-bold tracking-tight text-[#111827] sm:text-[15px]">
                    <span className="sm:hidden">충남도립대</span>
                    <span className="hidden sm:inline">{PORTAL_META.universityName}</span>
                  </div>
                  <div className="hidden whitespace-nowrap text-xs text-[#4B5563] sm:block">
                    입시 홍보영상
                  </div>
                </div>
              </Link>

              <nav aria-label="주 메뉴" className="hidden items-center gap-1 lg:flex">
                {navItems.map((item) => {
                  const active = item.match(pathname);
                  return (
                    <Link
                      key={item.label}
                      href={item.href}
                      className={cn(
                        "relative flex h-16 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[15px] font-semibold transition-colors xl:px-3.5",
                        active ? "text-[#0F3D75]" : "text-[#4B5563] hover:text-[#111827]",
                      )}
                    >
                      <span>{item.label}</span>
                      {typeof item.badge === "number" && item.badge > 0 && (
                        <span className="tnum shrink-0 rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-900">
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

            {/* Right Utilities */}
            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                aria-label="통합 검색 열기 (Ctrl+K)"
                className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg border hairline-strong bg-[#F8F8F5] text-[13px] text-[#4B5563] transition hover:bg-[#ECEBE5] sm:h-9 sm:w-auto sm:px-3"
              >
                <Search className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">검색</span>
                <kbd className="tnum hidden rounded border hairline bg-white px-1.5 py-0.5 font-sans text-[11px] font-semibold text-[#4B5563] xl:inline">
                  Ctrl K
                </kbd>
              </button>

              {generatingList.length > 0 && (
                <Link
                  href={`/requests/${generatingList[0].id}/progress`}
                  className="hidden h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#ECEBE5] px-3 text-[13px] font-semibold text-[#111827] transition hover:bg-[#E2E0D8] xl:inline-flex"
                >
                  <span className="dot-pulse h-2 w-2 shrink-0 rounded-full bg-[#0F3D75]" />
                  <span className="tnum">만드는 중 {generatingList.length}</span>
                </Link>
              )}

              <div ref={notifRef} className="relative shrink-0">
                <button
                  type="button"
                  aria-label={unreadCount > 0 ? `읽지 않은 알림 ${unreadCount}건` : "알림"}
                  aria-expanded={notifOpen}
                  onClick={() => setNotifOpen((v) => !v)}
                  className="relative flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#4B5563] transition hover:bg-[#ECEBE5] hover:text-[#111827] sm:h-9 sm:w-9"
                >
                  <Bell className="h-[18px] w-[18px]" />
                  {unreadCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#C81E1E] sm:top-2 sm:right-2" />
                  )}
                </button>
                {notifOpen && (
                  <div className="radix-popover-content absolute right-0 mt-2 w-80 max-w-[90vw] overflow-hidden rounded-xl border hairline-strong bg-white shadow-xl sm:w-88">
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
                      {notifications.length === 0 ? (
                        <div className="px-4 py-8 text-center text-[#6B7280]">
                          새로운 알림이 없습니다.
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              markNotificationRead(n.id);
                              setNotifOpen(false);
                              router.push(n.targetUrl);
                            }}
                            className={cn(
                              "block w-full cursor-pointer px-4 py-3 text-left transition hover:bg-[#F8F8F5]",
                              !n.read && "bg-[#0F3D75]/[0.04]",
                            )}
                          >
                            <div className="font-medium text-[#111827]">{n.message}</div>
                            <div className="tnum mt-1 text-xs text-[#6B7280]">{n.createdAt}</div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div ref={userRef} className="relative shrink-0">
                <button
                  type="button"
                  aria-expanded={userMenuOpen}
                  onClick={() => setUserMenuOpen((v) => !v)}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg px-1.5 text-[13px] font-semibold text-[#111827] transition hover:bg-[#ECEBE5] sm:h-9 sm:gap-2 sm:px-2.5"
                >
                  <span className="shrink-0 whitespace-nowrap rounded bg-[#ECEBE5] px-1.5 py-0.5 text-[11px] font-bold text-[#0F3D75] sm:px-2 sm:text-xs">
                    {ROLE_LABEL[currentUser.role]}
                  </span>
                  <span className="hidden whitespace-nowrap sm:inline">{currentUser.name}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#4B5563] sm:h-4 sm:w-4" />
                </button>
                {userMenuOpen && (
                  <div className="radix-popover-content absolute right-0 mt-2 w-60 overflow-hidden rounded-xl border hairline-strong bg-white p-1.5 text-[13px] shadow-xl">
                    <div className="border-b hairline px-3 py-2.5">
                      <div className="font-bold text-[#111827]">{currentUser.name}</div>
                      <div className="text-xs text-[#4B5563]">
                        {currentUser.dept} · {ROLE_LABEL[currentUser.role]}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[#6B7280]">
                        {currentUser.email}
                      </div>
                    </div>

                    {IS_DEMO_MODE && (
                      <div className="border-b hairline py-1">
                        <div className="px-3 pt-1.5 pb-1 text-xs font-semibold text-[#6B7280]">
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

                    <div className="space-y-0.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          setPwError(null);
                          setPwModalOpen(true);
                        }}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-left font-medium text-[#111827] hover:bg-[#ECEBE5]"
                      >
                        <KeyRound className="h-4 w-4 text-[#4B5563]" />
                        <span>비밀번호 변경</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setUserMenuOpen(false);
                          setNotifOpen(false);
                          await logout();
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
                  className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[#0F3D75] px-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C] active:scale-[0.98] sm:h-9 sm:gap-1.5 sm:px-4 sm:text-[13px]"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                  <span>새 영상</span>
                </Link>
              )}
            </div>
          </div>

          {/* Tablet (768~1023px) & Mobile Sub Navigation — Zero Header Overlap */}
          <nav
            aria-label="보조 주 메뉴"
            className="flex gap-1.5 overflow-x-auto border-t hairline px-4 py-2 sm:px-6 lg:hidden"
          >
            {navItems.map((item) => {
              const active = item.match(pathname);
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className={cn(
                    "shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-[13px] font-semibold transition",
                    active ? "bg-[#0F3D75] text-white" : "text-[#4B5563] hover:bg-[#ECEBE5]",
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
        id="main-content"
        tabIndex={-1}
        className={
          isFocusStudio
            ? "flex-1 outline-none"
            : "mx-auto w-full max-w-[1440px] flex-1 px-4 pt-7 pb-20 outline-none sm:px-6 lg:px-10 lg:pt-8"
        }
      >
        {children}
      </main>

      {!isFocusStudio && (
        <footer className="border-t hairline bg-white/75">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-[#6B7280] sm:px-6 lg:px-10">
            <div>
              {PORTAL_META.universityName} {PORTAL_META.departmentName} · {PORTAL_META.address} ·
              문의{" "}
              <a
                href={`tel:${PORTAL_META.phone}`}
                className="whitespace-nowrap font-medium text-[#4B5563] hover:underline"
              >
                {PORTAL_META.phone}
              </a>
            </div>
            <div className="tnum">입시 홍보영상 자동 제작 포털 {PORTAL_META.version}</div>
          </div>
        </footer>
      )}

      {/* 비밀번호 변경 모달 (자가 변경 + 임시 비밀번호 최초 로그인 강제 변경 겸용) */}
      <Modal
        open={pwModalOpen || mustForceChangePw}
        onClose={() => {
          if (!mustForceChangePw) {
            setPwModalOpen(false);
            setPwError(null);
          }
        }}
        preventClose={mustForceChangePw}
        title={mustForceChangePw ? "초기 비밀번호 변경 안내" : "비밀번호 변경"}
        description={
          mustForceChangePw
            ? "보안 정책상 임시 비밀번호로 첫 로그인한 경우 새 비밀번호를 설정해야 포털을 이용할 수 있습니다."
            : "영문과 숫자·특수문자를 조합해 8자 이상으로 설정해 주세요."
        }
      >
        <form onSubmit={handlePasswordSubmit} className="space-y-4 text-sm">
          <div>
            <label
              htmlFor="pw-current"
              className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]"
            >
              현재 비밀번호
            </label>
            <div className="relative">
              <input
                id="pw-current"
                type={showPw ? "text" : "password"}
                required
                value={curPw}
                onChange={(e) => setCurPw(e.target.value)}
                placeholder="현재 비밀번호 입력"
                className="h-10 w-full rounded-lg border hairline-strong pr-10 pl-3.5 outline-none focus:border-[#0F3D75]"
              />
              <button
                type="button"
                aria-label={showPw ? "비밀번호 숨기기" : "비밀번호 보기"}
                onClick={() => setShowPw((v) => !v)}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer p-1 text-[#6B7280] hover:text-[#111827]"
              >
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div>
            <label
              htmlFor="pw-new"
              className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]"
            >
              새 비밀번호
            </label>
            <input
              id="pw-new"
              type={showPw ? "text" : "password"}
              required
              minLength={8}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="영문 + 숫자·특수문자 8자 이상"
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 outline-none focus:border-[#0F3D75]"
            />
          </div>
          <div>
            <label
              htmlFor="pw-confirm"
              className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]"
            >
              새 비밀번호 확인
            </label>
            <input
              id="pw-confirm"
              type={showPw ? "text" : "password"}
              required
              minLength={8}
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              placeholder="새 비밀번호 다시 입력"
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 outline-none focus:border-[#0F3D75]"
            />
          </div>

          {pwError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-[13px] font-medium text-[#C81E1E]"
            >
              {pwError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            {!mustForceChangePw && (
              <button
                type="button"
                onClick={() => setPwModalOpen(false)}
                className="h-10 cursor-pointer rounded-lg border hairline-strong px-4 font-semibold hover:bg-[#F8F8F5]"
              >
                취소
              </button>
            )}
            <button
              type="submit"
              disabled={pwSubmitting}
              className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] disabled:opacity-60"
            >
              {pwSubmitting ? "저장 중…" : "비밀번호 저장"}
            </button>
          </div>
        </form>
      </Modal>

      {/* 401 세션 만료 재로그인 모달 (작성 중인 폼을 잃지 않고 세션 복구) */}
      <Modal
        open={sessionExpired}
        onClose={clearSessionExpired}
        preventClose
        title="로그인 세션이 만료되었습니다"
        description="작업 중인 내용을 잃지 않도록 비밀번호를 다시 입력해 세션을 연장해 주세요."
      >
        <form onSubmit={handleReloginSubmit} className="space-y-4 text-sm">
          <div className="surface-inset px-3.5 py-2.5 text-[13px] text-[#4B5563]">
            계정: <strong className="text-[#111827]">{currentUser.email}</strong>
          </div>
          <div>
            <label
              htmlFor="relogin-pw"
              className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]"
            >
              비밀번호
            </label>
            <input
              id="relogin-pw"
              type="password"
              required
              value={reloginPw}
              onChange={(e) => setReloginPw(e.target.value)}
              placeholder="비밀번호 입력"
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 outline-none focus:border-[#0F3D75]"
            />
          </div>
          {reloginError && (
            <div className="rounded-lg bg-red-50 px-3.5 py-2 text-[13px] text-[#C81E1E]">
              {reloginError}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={async () => {
                await logout();
                router.push("/login");
              }}
              className="h-10 cursor-pointer rounded-lg border hairline-strong px-4 font-semibold"
            >
              로그아웃
            </button>
            <button
              type="submit"
              disabled={reloginSubmitting}
              className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white disabled:opacity-60"
            >
              {reloginSubmitting ? "확인 중…" : "세션 연장"}
            </button>
          </div>
        </form>
      </Modal>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
      <ScrollToTopButton />
      <ToastViewport />
    </div>
  );
}
