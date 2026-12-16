"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import {
  Bell,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Monitor,
  Plus,
  Search,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { CommandPalette, getSmartRequestRoute } from "@/components/layout/command-palette";
import { CnsuLogo } from "@/components/ui/cnsu-logo";
import { Modal } from "@/components/ui/modal";
import { ScrollToTopButton } from "@/components/ui/scroll-to-top";
import { ToastViewport } from "@/components/ui/toast-viewport";
import { getRememberLoginPreference } from "@/lib/api/client";
import { IS_DEMO_MODE, PORTAL_META, sanitizeInternalPath } from "@/lib/config";
import { canViewRequest, useAppStore } from "@/lib/mock-store";
import { cn } from "@/lib/utils/cn";
import { canNavigateTo } from "@/lib/utils/nav-guard";
import { hasRolePermission } from "@/lib/utils/permissions";
import { ROLE_LABEL, type UserRole } from "@/types/domain";

function getPageTitleForPath(pathname: string, role?: UserRole): string {
  const suffix = "충남도립대학교 입시 홍보영상 포털";
  if (pathname === "/") return `홈 | ${suffix}`;
  if (pathname === "/requests/new") return `새 영상 만들기 | ${suffix}`;
  if (/^\/requests\/[^/]+\/edit$/.test(pathname)) return `영상 요청 수정 | ${suffix}`;
  if (/^\/requests\/[^/]+\/progress$/.test(pathname)) return `제작 진행 현황 | ${suffix}`;
  if (/^\/requests\/[^/]+\/review$/.test(pathname)) {
    return `${role === "REQUESTER" ? "영상 확인" : "검수실"} | ${suffix}`;
  }
  if (pathname.startsWith("/requests")) return `제작 현황 | ${suffix}`;
  if (pathname.startsWith("/publications")) {
    return `${role === "REVIEWER" ? "배포 현황" : "배포 관리"} | ${suffix}`;
  }
  if (pathname.startsWith("/admin")) return `시스템 설정 | ${suffix}`;
  return suffix;
}

export function PortalShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    hydrated,
    isMockMode,
    currentUser,
    sessionExpired,
    clearSessionExpired,
    requests,
    policy,
    notifications,
    refreshNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    quickLoginAsRole,
    changePassword,
    login,
    logout,
    showToast,
  } = useAppStore();

  const [cmdOpen, setCmdOpen] = useState(false);
  const [jobsOpen, setJobsOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [uiScale, setUiScale] = useState<"compact" | "auto" | "large">("auto");

  // 저장된 화면 크기 설정 복원 (루트 인라인 스크립트와 일치 동기화)
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      try {
        const saved = window.localStorage.getItem("cnsu_ui_scale");
        if (saved === "compact" || saved === "auto" || saved === "large") {
          setUiScale(saved);
        }
      } catch {
        // ignore
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const applyUiScale = (next: "compact" | "auto" | "large") => {
    setUiScale(next);
    const root = document.documentElement;
    if (next === "auto") {
      root.removeAttribute("data-ui-scale");
    } else {
      root.setAttribute("data-ui-scale", next);
    }
    try {
      window.localStorage.setItem("cnsu_ui_scale", next);
    } catch {
      // ignore
    }
  };

  // 비밀번호 변경 폼 상태
  const [curPw, setCurPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSubmitting, setPwSubmitting] = useState(false);
  const pwSubmittingRef = useRef(false);

  // 401 세션 만료 재로그인 폼 상태
  const [prevSessionExpired, setPrevSessionExpired] = useState(sessionExpired);
  const [reloginPw, setReloginPw] = useState("");
  const [reloginError, setReloginError] = useState<string | null>(null);
  const [reloginSubmitting, setReloginSubmitting] = useState(false);
  const reloginSubmittingRef = useRef(false);

  if (prevSessionExpired !== sessionExpired) {
    setPrevSessionExpired(sessionExpired);
    if (sessionExpired) {
      setCmdOpen(false);
      setNotifOpen(false);
      setJobsOpen(false);
    } else {
      setReloginPw("");
      setReloginError(null);
    }
  }

  const manualLogoutRef = useRef(false);
  const loggingOutRef = useRef(false);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const markingAllReadRef = useRef(false);
  const cmdOpenRef = useRef(false);

  const isStudioPath =
    pathname === "/requests/new" || /^\/requests\/[^/]+\/edit$/.test(pathname);
  const canCreateRequest = hasRolePermission(currentUser?.role, "createRequest", policy);
  const canReviewVideo = hasRolePermission(currentUser?.role, "reviewVideo", policy);
  // 제작 권한이 없는 계정이 스튜디오 경로 진입 시에는 권한 안내와 함께 상단 GNB를 유지해 고립 방지
  const isFocusStudio = isStudioPath && canCreateRequest;

  useEffect(() => {
    document.title = getPageTitleForPath(pathname, currentUser?.role);
  }, [pathname, currentUser?.role]);

  useEffect(() => {
    if (hydrated && !currentUser) {
      if (manualLogoutRef.current) {
        manualLogoutRef.current = false;
        router.replace("/login");
        return;
      }
      const currentFull =
        typeof window !== "undefined"
          ? `${window.location.pathname}${window.location.search}`
          : pathname;
      const safeNext = sanitizeInternalPath(currentFull, "");
      const shouldAttachNext =
        Boolean(safeNext) && safeNext !== "/" && !safeNext.startsWith("/login");
      router.replace(
        shouldAttachNext ? `/login?next=${encodeURIComponent(safeNext)}` : "/login",
      );
    }
  }, [hydrated, currentUser, pathname, router]);

  const blockingModalOpenRef = useRef(false);
  useEffect(() => {
    blockingModalOpenRef.current =
      Boolean(currentUser?.mustChangePassword) || sessionExpired || pwModalOpen;
  }, [currentUser?.mustChangePassword, sessionExpired, pwModalOpen]);

  useEffect(() => {
    cmdOpenRef.current = cmdOpen;
  }, [cmdOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        if (blockingModalOpenRef.current) return;
        if (
          !cmdOpenRef.current &&
          document.querySelector('[role="dialog"], [role="alertdialog"]')
        ) {
          return;
        }
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  const resetPasswordForm = () => {
    setCurPw("");
    setNewPw("");
    setConfirmPw("");
    setShowPw(false);
    setPwError(null);
  };

  if (!hydrated) {
    return (
      <div
        role="status"
        aria-busy="true"
        className="min-h-screen bg-[#F6F8FA]"
      >
        <span className="sr-only">화면을 불러오는 중입니다.</span>
        <div className="h-14 border-b hairline bg-white" />
        <div className="portal-container space-y-6 py-8">
          <div className="h-44 animate-pulse rounded-2xl bg-white/80" />
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-60 animate-pulse rounded-2xl bg-white/80" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!currentUser) return null;

  const mustForceChangePw = Boolean(currentUser.mustChangePassword);
  const visibleRequests = requests.filter((r) => canViewRequest(r, currentUser, policy));
  const reviewPendingList = visibleRequests.filter((r) => r.status === "REVIEW_PENDING");
  const generatingList = visibleRequests.filter(
    (r) => r.status === "GENERATING" || r.status === "QUEUED",
  );
  const unreadCount = notifications.filter((n) => !n.read).length;
  const firstReviewHref = reviewPendingList[0]
    ? `/requests/${reviewPendingList[0].id}/review`
    : "/requests?status=REVIEW_PENDING";

  const navItems: {
    href: string;
    label: string;
    mobileLabel: string;
    badge?: number;
    match: (p: string) => boolean;
  }[] = [
    { href: "/", label: "홈", mobileLabel: "홈", match: (p) => p === "/" },
    {
      href: "/requests",
      label: "제작 현황",
      mobileLabel: "제작",
      match: (p) =>
        p === "/requests" ||
        (p.startsWith("/requests/") && (!canReviewVideo || !p.endsWith("/review"))),
    },
    ...(canReviewVideo
      ? [
          {
            href: firstReviewHref,
            label: "검수실",
            mobileLabel: "검수",
            badge: reviewPendingList.length,
            match: (p: string) => p.endsWith("/review"),
          },
        ]
      : []),
    ...(currentUser.role === "REVIEWER" && canReviewVideo
      ? [
          {
            href: "/publications",
            label: "배포 현황",
            mobileLabel: "배포",
            match: (p: string) => p.startsWith("/publications"),
          },
        ]
      : []),
    ...(currentUser.role === "ADMIN"
      ? [
          {
            href: "/publications",
            label: "배포 관리",
            mobileLabel: "배포",
            match: (p: string) => p.startsWith("/publications"),
          },
          {
            href: "/admin/settings",
            label: "시스템 설정",
            mobileLabel: "설정",
            match: (p: string) => p.startsWith("/admin"),
          },
        ]
      : []),
  ];

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (pwSubmittingRef.current || pwSubmitting) return;
    setPwError(null);
    if (!curPw.trim()) {
      setPwError("현재 비밀번호를 입력해 주세요.");
      document.getElementById("pw-current")?.focus();
      return;
    }
    if (newPw.length < 8 || newPw.length > 72) {
      setPwError("새 비밀번호는 8~72자 사이로 입력해 주세요.");
      document.getElementById("pw-new")?.focus();
      return;
    }
    if (new TextEncoder().encode(newPw).length > 72) {
      setPwError("새 비밀번호는 영문 최대 72자(한글 포함 시 72바이트) 이하로 입력해 주세요.");
      document.getElementById("pw-new")?.focus();
      return;
    }
    if (/\s/.test(newPw)) {
      setPwError("비밀번호에는 공백을 포함할 수 없습니다.");
      document.getElementById("pw-new")?.focus();
      return;
    }
    if (newPw !== confirmPw) {
      setPwError("새 비밀번호와 확인 비밀번호가 일치하지 않습니다.");
      document.getElementById("pw-confirm")?.focus();
      return;
    }
    pwSubmittingRef.current = true;
    setPwSubmitting(true);
    try {
      const res = await changePassword(curPw, newPw);
      if (!res.ok) {
        const msg = res.error ?? "비밀번호를 변경할 수 없습니다.";
        setPwError(msg);
        if (/새 비밀번호|동일|같|조합|영문|숫자/.test(msg)) {
          document.getElementById("pw-new")?.focus();
        } else {
          document.getElementById("pw-current")?.focus();
        }
        return;
      }
      resetPasswordForm();
      setPwModalOpen(false);
    } finally {
      pwSubmittingRef.current = false;
      setPwSubmitting(false);
    }
  };

  const handleReloginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (reloginSubmittingRef.current || reloginSubmitting) return;
    setReloginError(null);
    if (!reloginPw.trim()) {
      setReloginError("비밀번호를 입력해 주세요.");
      document.getElementById("relogin-pw")?.focus();
      return;
    }
    reloginSubmittingRef.current = true;
    setReloginSubmitting(true);
    try {
      const res = await login(currentUser.email, reloginPw, getRememberLoginPreference());
      if (!res.ok) {
        setReloginError(res.error ?? "비밀번호를 다시 확인해 주세요.");
        document.getElementById("relogin-pw")?.focus();
        return;
      }
      setReloginPw("");
      setPwError(null);
      clearSessionExpired();
    } finally {
      reloginSubmittingRef.current = false;
      setReloginSubmitting(false);
    }
  };

  const handleMarkAllRead = async () => {
    if (markingAllReadRef.current) return;
    markingAllReadRef.current = true;
    setMarkingAllRead(true);
    try {
      await markAllNotificationsRead();
    } finally {
      markingAllReadRef.current = false;
      setMarkingAllRead(false);
    }
  };

  const handleLogout = async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    manualLogoutRef.current = true;
    setNotifOpen(false);
    setJobsOpen(false);
    resetPasswordForm();
    try {
      await logout();
      router.replace("/login");
    } finally {
      loggingOutRef.current = false;
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F8FA] text-[#0F172A]">
      {/* KWCAG 2.2 반복 영역 건너뛰기 링크 */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[80] focus:rounded-lg focus:bg-[#0F3D75] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
      >
        본문 바로가기
      </a>

      {!isFocusStudio && (
        <header className="sticky top-0 z-30 border-b hairline bg-white/95 backdrop-blur-sm">
          <div className="portal-container flex h-14 items-center justify-between gap-2 max-[380px]:gap-1">
            {/* Brand + Single-Row Responsive Nav */}
            <div className="flex min-w-0 items-center gap-2 max-[380px]:gap-1 sm:gap-3 lg:gap-3 xl:gap-6">
              <Link
                href="/"
                aria-label={`${PORTAL_META.universityName} 입시 홍보영상 홈`}
                className="flex min-w-0 items-center gap-1.5 whitespace-nowrap sm:gap-2.5"
              >
                <CnsuLogo className="h-7 w-7 shrink-0 sm:h-8 sm:w-8" />
                <div className="min-w-0 leading-tight">
                  <div className="truncate text-[13px] font-bold tracking-tight text-[#0F172A] sm:text-sm xl:text-[0.9375rem]">
                    <span className="hidden min-[420px]:inline xl:hidden">충남도립대</span>
                    <span className="hidden xl:inline">{PORTAL_META.universityName}</span>
                  </div>
                  <div className="hidden whitespace-nowrap text-[0.6875rem] text-[#475569] xl:block">
                    입시 홍보영상
                  </div>
                </div>
              </Link>

              <nav aria-label="주 메뉴" className="hidden items-center gap-0.5 lg:flex xl:gap-1">
                {navItems.map((item) => {
                  const active = item.match(pathname);
                  return (
                    <Link
                      key={item.label}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "relative flex h-14 shrink-0 items-center gap-1.5 whitespace-nowrap px-2 text-sm transition-colors xl:px-3",
                        active
                          ? "font-semibold text-[#0F3D75]"
                          : "font-medium text-[#475569] hover:text-[#0F172A]",
                      )}
                    >
                      <span>{item.label}</span>
                      {typeof item.badge === "number" && item.badge > 0 && (
                        <span className="tnum shrink-0 rounded-md bg-amber-100 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-amber-900">
                          {item.badge}
                        </span>
                      )}
                      {active && (
                        <span className="absolute right-2.5 bottom-0 left-2.5 h-[2.5px] rounded-t bg-[#0F3D75]" />
                      )}
                    </Link>
                  );
                })}
              </nav>
            </div>

            {/* Right Utilities */}
            <div className="flex shrink-0 items-center gap-1 max-[380px]:gap-0.5 sm:gap-1.5">
              <button
                id="cmd-trigger"
                type="button"
                onClick={() => setCmdOpen(true)}
                aria-label="통합 검색 열기 (Ctrl+K)"
                className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg border hairline-strong bg-[#F8FAFC] text-[0.8125rem] text-[#475569] transition hover:bg-[#EEF2F6] lg:h-9 lg:w-9 xl:w-auto xl:px-3"
              >
                <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="hidden xl:inline">검색</span>
                <kbd className="tnum hidden rounded border hairline bg-white px-1.5 py-0.5 font-sans text-[0.6875rem] font-medium text-[#475569] xl:inline">
                  Ctrl K
                </kbd>
              </button>

              {/* 만드는 중 상태 배지: 768px(md) 이상부터 노출 */}
              {generatingList.length === 1 && (
                <Link
                  href={`/requests/${generatingList[0].id}/progress`}
                  className="hidden h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#EEF2F6] px-2.5 text-xs font-medium text-[#0F172A] transition hover:bg-[#E2E8F0] md:inline-flex"
                >
                  <span aria-hidden="true" className="dot-pulse h-2 w-2 shrink-0 rounded-full bg-[#0F3D75]" />
                  <span className="tnum lg:hidden">제작중 1</span>
                  <span className="tnum hidden lg:inline">만드는 중 1</span>
                </Link>
              )}

              {generatingList.length > 1 && (
                <PopoverPrimitive.Root open={jobsOpen} onOpenChange={setJobsOpen}>
                  <PopoverPrimitive.Trigger asChild>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      className="hidden h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#EEF2F6] px-2.5 text-xs font-medium text-[#0F172A] transition hover:bg-[#E2E8F0] md:inline-flex"
                    >
                      <span aria-hidden="true" className="dot-pulse h-2 w-2 shrink-0 rounded-full bg-[#0F3D75]" />
                      <span className="tnum lg:hidden">제작중 {generatingList.length}</span>
                      <span className="tnum hidden lg:inline">만드는 중 {generatingList.length}</span>
                      <ChevronDown
                        aria-hidden="true"
                        className={cn(
                          "h-3.5 w-3.5 text-[#475569] transition-transform",
                          jobsOpen && "rotate-180",
                        )}
                      />
                    </button>
                  </PopoverPrimitive.Trigger>
                  <PopoverPrimitive.Portal>
                    <PopoverPrimitive.Content
                      role="dialog"
                      aria-label="진행 중인 제작 작업 목록"
                      align="end"
                      sideOffset={8}
                      collisionPadding={12}
                      className="radix-popover-content z-50 w-80 max-w-[calc(100vw-24px)] overflow-hidden rounded-xl border hairline-strong bg-white shadow-xl outline-none"
                    >
                      <div className="flex items-center justify-between border-b hairline px-4 py-2.5">
                        <span className="text-xs font-bold text-[#0F172A]">
                          진행·대기 중인 제작 ({generatingList.length}건)
                        </span>
                        <Link
                          href="/requests"
                          onClick={() => setJobsOpen(false)}
                          className="text-xs font-semibold text-[#0F3D75] hover:underline"
                        >
                          전체 보기
                        </Link>
                      </div>
                      <div className="max-h-80 divide-y divide-hairline overflow-y-auto">
                        {generatingList.map((job) => {
                          const steps = Array.isArray(job.steps) ? job.steps : [];
                          const doneSteps = steps.filter((s) => s.status === "DONE").length;
                          const pct = Math.round((doneSteps / Math.max(1, steps.length)) * 100);
                          return (
                            <Link
                              key={job.id}
                              href={`/requests/${job.id}/progress`}
                              onClick={() => setJobsOpen(false)}
                              className="block px-4 py-3 transition hover:bg-[#F8FAFC]"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-[0.8125rem] font-semibold text-[#0F172A]">
                                  {job.title}
                                </span>
                                <span className="tnum shrink-0 text-xs font-semibold text-[#0F3D75]">
                                  {job.status === "QUEUED" ? "대기" : `${pct}%`}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center justify-between text-xs text-[#475569]">
                                <span>
                                  {job.dept} · {job.aspectRatio ?? "16:9"}
                                </span>
                                <span className="tnum">
                                  {doneSteps}/{steps.length || 5}단계
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EEF2F6]">
                                <div
                                  className="h-full rounded-full bg-[#0F3D75]"
                                  style={{ width: `${Math.max(12, pct)}%` }}
                                />
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    </PopoverPrimitive.Content>
                  </PopoverPrimitive.Portal>
                </PopoverPrimitive.Root>
              )}

              {/* 알림 팝오버 (Radix Portal + collisionPadding으로 375px 좌측 이탈 원천 차단) */}
              <PopoverPrimitive.Root
                open={notifOpen}
                onOpenChange={(open) => {
                  setNotifOpen(open);
                  if (open && !isMockMode) {
                    void refreshNotifications();
                  }
                }}
              >
                <PopoverPrimitive.Trigger asChild>
                  <button
                    type="button"
                    aria-label={unreadCount > 0 ? `읽지 않은 알림 ${unreadCount}건` : "알림"}
                    aria-haspopup="dialog"
                    className="relative flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#475569] transition hover:bg-[#EEF2F6] hover:text-[#0F172A] md:h-9 md:w-9"
                  >
                    <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
                    {unreadCount > 0 && (
                      <span
                        aria-hidden="true"
                        className="absolute top-2.5 right-2.5 h-2 w-2 rounded-full bg-[#C81E1E] md:top-1.5 md:right-1.5"
                      />
                    )}
                  </button>
                </PopoverPrimitive.Trigger>
                <PopoverPrimitive.Portal>
                  <PopoverPrimitive.Content
                    role="dialog"
                    aria-label="알림 목록"
                    align="end"
                    sideOffset={8}
                    collisionPadding={12}
                    className="radix-popover-content z-50 w-[min(22rem,calc(100vw-24px))] overflow-hidden rounded-xl border hairline-strong bg-white shadow-xl outline-none"
                  >
                    <div className="flex items-center justify-between border-b hairline px-4 py-2 text-[0.8125rem]">
                      <span className="font-semibold text-[#0F172A]">
                        알림 {unreadCount > 0 ? `(${unreadCount})` : ""}
                      </span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          disabled={markingAllRead}
                          onClick={() => void handleMarkAllRead()}
                          className="inline-flex min-h-[44px] cursor-pointer items-center px-2 font-medium text-[#0F3D75] hover:underline disabled:opacity-45 md:min-h-[32px]"
                        >
                          {markingAllRead ? "처리 중…" : "모두 읽음"}
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 divide-y divide-hairline overflow-y-auto text-[0.8125rem]">
                      {notifications.length === 0 ? (
                        <div className="px-4 py-8 text-center text-[#475569]">
                          새로운 알림이 없습니다.
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              const safeUrl = sanitizeInternalPath(n.targetUrl, "/");
                              const reqMatch = /^\/requests\/(\d+)(\/|$)/.exec(safeUrl);
                              let dest = safeUrl;
                              if (reqMatch) {
                                const targetId = Number(reqMatch[1]);
                                const targetReq = requests.find((r) => r.id === targetId);
                                if (targetReq) {
                                  dest = getSmartRequestRoute(targetReq, currentUser.role, policy, currentUser.id);
                                } else if (isMockMode) {
                                  showToast("삭제되었거나 찾을 수 없는 요청입니다.", {
                                    type: "warning",
                                  });
                                  dest = "/requests";
                                }
                              }
                              setNotifOpen(false);
                              if (!canNavigateTo(dest)) return;
                              void markNotificationRead(n.id);
                              router.push(dest);
                            }}
                            className={cn(
                              "flex w-full cursor-pointer items-start gap-2.5 px-4 py-3 text-left transition hover:bg-[#F8FAFC]",
                              !n.read && "bg-[#0F3D75]/[0.04]",
                            )}
                          >
                            <span
                              aria-hidden="true"
                              className={cn(
                                "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                                n.read ? "bg-transparent" : "bg-[#0F3D75]",
                              )}
                            />
                            <div className="min-w-0 flex-1">
                              {!n.read && <span className="sr-only">읽지 않음: </span>}
                              <div className="font-medium text-[#0F172A]">{n.message}</div>
                              <div className="tnum mt-1 text-xs text-[#475569]">{n.createdAt}</div>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </PopoverPrimitive.Content>
                </PopoverPrimitive.Portal>
              </PopoverPrimitive.Root>

              {/* 사용자 메뉴 (Radix DropdownMenu — modal={false} + rAF 모달 전환으로 닫힘 후 무반응 원천 차단) */}
              <DropdownMenu.Root modal={false}>
                <DropdownMenu.Trigger asChild>
                  <button
                    id="user-menu-trigger"
                    type="button"
                    aria-label={`${currentUser.name} (${ROLE_LABEL[currentUser.role]}) 계정 메뉴`}
                    className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-0.5 whitespace-nowrap rounded-lg px-2 text-[0.8125rem] font-medium text-[#0F172A] transition hover:bg-[#EEF2F6] max-[380px]:px-1.5 sm:gap-1 sm:px-2.5 md:h-9 md:gap-1.5"
                  >
                    <span className="font-semibold text-[#0F172A] xl:hidden">
                      {ROLE_LABEL[currentUser.role]}
                    </span>
                    <span className="hidden whitespace-nowrap xl:inline">
                      <span className="font-semibold text-[#0F172A]">{currentUser.name}</span>{" "}
                      <span className="text-xs text-[#475569]">
                        ({ROLE_LABEL[currentUser.role]})
                      </span>
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#475569]" aria-hidden="true" />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={8}
                    collisionPadding={12}
                    className="radix-popover-content z-50 w-64 overflow-hidden rounded-xl border hairline-strong bg-white p-1.5 text-[0.8125rem] shadow-xl outline-none"
                  >
                    <div className="border-b hairline px-3 py-2.5">
                      <div className="font-semibold text-[#0F172A]">{currentUser.name}</div>
                      <div className="text-xs text-[#475569]">
                        {currentUser.dept} · {ROLE_LABEL[currentUser.role]}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-[#475569]">
                        {currentUser.email}
                      </div>
                    </div>

                    <DropdownMenu.Label className="flex items-center gap-1.5 px-3 pt-2.5 pb-1 text-xs font-medium text-[#475569]">
                      <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>화면 크기 (해상도 맞춤)</span>
                    </DropdownMenu.Label>
                    <DropdownMenu.RadioGroup
                      value={uiScale}
                      onValueChange={(val) => {
                        if (val === "compact" || val === "auto" || val === "large") {
                          applyUiScale(val);
                        }
                      }}
                    >
                      {(
                        [
                          { code: "compact", label: "작게" },
                          { code: "auto", label: "자동 (기본)" },
                          { code: "large", label: "크게" },
                        ] as const
                      ).map((opt) => (
                        <DropdownMenu.RadioItem
                          key={opt.code}
                          value={opt.code}
                          className="flex cursor-pointer items-center justify-between rounded-md px-3 py-1.5 text-xs font-medium text-[#0F172A] outline-none select-none data-[highlighted]:bg-[#EEF2F6] data-[state=checked]:font-semibold data-[state=checked]:text-[#0F3D75]"
                        >
                          <span>{opt.label}</span>
                          <DropdownMenu.ItemIndicator>
                            <Check className="h-3.5 w-3.5 text-[#0F3D75]" aria-hidden="true" />
                          </DropdownMenu.ItemIndicator>
                        </DropdownMenu.RadioItem>
                      ))}
                    </DropdownMenu.RadioGroup>

                    {IS_DEMO_MODE && (
                      <>
                        <DropdownMenu.Separator className="my-1 h-px bg-[var(--hairline)]" />
                        <DropdownMenu.Label className="px-3 py-1 text-xs font-medium text-[#475569]">
                          개발자 역할 전환
                        </DropdownMenu.Label>
                        {(["REQUESTER", "REVIEWER", "ADMIN"] as UserRole[]).map((role) => (
                          <DropdownMenu.Item
                            key={role}
                            onSelect={() => quickLoginAsRole(role)}
                            className={cn(
                              "flex cursor-pointer items-center justify-between rounded-md px-3 py-2 text-left outline-none select-none data-[highlighted]:bg-[#EEF2F6]",
                              currentUser.role === role && "font-semibold text-[#0F3D75]",
                            )}
                          >
                            <span>{ROLE_LABEL[role]}</span>
                            {currentUser.role === role && (
                              <Check className="h-3.5 w-3.5 text-[#0F3D75]" aria-hidden="true" />
                            )}
                          </DropdownMenu.Item>
                        ))}
                      </>
                    )}

                    <DropdownMenu.Separator className="my-1 h-px bg-[var(--hairline)]" />
                    <DropdownMenu.Item
                      onSelect={() => {
                        resetPasswordForm();
                        window.requestAnimationFrame(() => setPwModalOpen(true));
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 font-medium text-[#0F172A] outline-none select-none data-[highlighted]:bg-[#EEF2F6]"
                    >
                      <KeyRound className="h-4 w-4 text-[#475569]" aria-hidden="true" />
                      <span>비밀번호 변경</span>
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => {
                        void handleLogout();
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 font-medium text-[#C81E1E] outline-none select-none data-[highlighted]:bg-red-50"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      <span>로그아웃</span>
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>

              {canCreateRequest && (
                <Link
                  href="/requests/new"
                  className="inline-flex h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-[#0F3D75]/35 bg-[#0F3D75]/[0.05] px-2.5 text-xs font-semibold text-[#0F3D75] transition hover:border-[#0F3D75]/60 hover:bg-[#0F3D75]/10 active:scale-[0.98] max-[380px]:px-2 sm:px-3 lg:h-9 lg:gap-1.5 lg:px-3.5 lg:text-[0.8125rem]"
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>새 영상</span>
                </Link>
              )}
            </div>
          </div>

          {/* Mobile & Tablet (<1024px) Sub Navigation — 360px~768px에서도 5개 탭이 잘리지 않는 축약 라벨 + 언더라인 통일 */}
          <div className="border-t hairline bg-white lg:hidden">
            <nav
              aria-label="모바일 주 메뉴"
              className="flex items-center justify-between gap-0.5 overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {navItems.map((item) => {
                const active = item.match(pathname);
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative inline-flex min-h-[44px] flex-1 shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2 py-2 text-[0.8125rem] transition",
                      active
                        ? "font-bold text-[#0F3D75]"
                        : "font-medium text-[#475569] hover:text-[#0F172A]",
                    )}
                  >
                    <span>{item.mobileLabel}</span>
                    {typeof item.badge === "number" && item.badge > 0 && (
                      <span className="tnum rounded-full bg-amber-100 px-1.5 py-0.25 text-[0.6875rem] font-semibold text-amber-900">
                        {item.badge}
                      </span>
                    )}
                    {active && (
                      <span className="absolute right-2 bottom-0 left-2 h-[2.5px] rounded-t bg-[#0F3D75]" />
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>
        </header>
      )}

      {/* 보안 가드: 초기/임시 비밀번호 변경 전에는 하위 업무 DOM을 렌더링하지 않음 */}
      <main
        id="main-content"
        tabIndex={-1}
        className={
          isFocusStudio
            ? "flex-1 outline-none"
            : "portal-container flex-1 pt-6 pb-20 outline-none lg:pt-7"
        }
      >
        {mustForceChangePw ? (
          <div className="mx-auto max-w-md py-16 text-center">
            <h1 className="text-lg font-bold text-[#0F172A]">초기 비밀번호 변경이 필요합니다</h1>
            <p className="mt-2 text-sm text-[#475569]">
              계정 보안을 위해 새 비밀번호를 설정한 뒤 포털을 이용할 수 있습니다.
            </p>
          </div>
        ) : (
          <Fragment key={currentUser.id}>{children}</Fragment>
        )}
      </main>

      {!isFocusStudio && (
        <footer className="border-t hairline bg-white/80">
          <div className="portal-container flex flex-wrap items-center justify-between gap-2 py-4 text-xs text-[#475569] md:pr-20">
            <div>
              {PORTAL_META.universityName} {PORTAL_META.departmentName} · {PORTAL_META.address} ·
              문의{" "}
              <a
                href={`tel:${PORTAL_META.phone}`}
                className="whitespace-nowrap font-medium text-[#0F172A] hover:underline"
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
        open={(pwModalOpen || mustForceChangePw) && !sessionExpired}
        onClose={() => {
          if (!mustForceChangePw && !pwSubmittingRef.current) {
            resetPasswordForm();
            setPwModalOpen(false);
          }
        }}
        preventClose={mustForceChangePw || pwSubmitting}
        returnFocusSelector="#user-menu-trigger"
        title={mustForceChangePw ? "초기 비밀번호 변경 안내" : "비밀번호 변경"}
        description={
          mustForceChangePw
            ? "보안 정책상 초기·임시 비밀번호로 첫 로그인한 경우 새 비밀번호를 설정해야 포털을 이용할 수 있습니다."
            : "영문과 숫자 또는 특수문자를 조합해 8자 이상으로 설정해 주세요."
        }
      >
        <form noValidate onSubmit={handlePasswordSubmit} className="space-y-4 text-sm">
          <div>
            <label
              htmlFor="pw-current"
              className="mb-1.5 block text-[0.8125rem] font-semibold text-[#334155]"
            >
              현재 비밀번호
            </label>
            <div className="relative">
              <input
                id="pw-current"
                type={showPw ? "text" : "password"}
                required
                aria-required="true"
                maxLength={100}
                aria-invalid={Boolean(pwError)}
                aria-describedby={pwError ? "pw-form-error" : undefined}
                value={curPw}
                onChange={(e) => {
                  setCurPw(e.target.value);
                  if (pwError) setPwError(null);
                }}
                placeholder="현재 비밀번호 입력"
                className="h-10 w-full rounded-lg border hairline-strong pr-10 pl-3.5 focus:border-[#0F3D75]"
              />
              <button
                type="button"
                aria-label={showPw ? "입력한 비밀번호 숨기기" : "입력한 비밀번호 보기"}
                aria-pressed={showPw}
                onClick={() => setShowPw((v) => !v)}
                className="absolute top-1/2 right-1 inline-flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[#475569] hover:text-[#0F172A]"
              >
                {showPw ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
              </button>
            </div>
          </div>
          <div>
            <label
              htmlFor="pw-new"
              className="mb-1.5 block text-[0.8125rem] font-semibold text-[#334155]"
            >
              새 비밀번호
            </label>
            <input
              id="pw-new"
              type={showPw ? "text" : "password"}
              required
              aria-required="true"
              minLength={8}
              maxLength={72}
              aria-invalid={Boolean(pwError)}
              aria-describedby={pwError ? "pw-form-error" : undefined}
              value={newPw}
              onChange={(e) => {
                setNewPw(e.target.value);
                if (pwError) setPwError(null);
              }}
              placeholder="영문 + 숫자·특수문자 8자 이상 (공백 제외)"
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 focus:border-[#0F3D75]"
            />
          </div>
          <div>
            <label
              htmlFor="pw-confirm"
              className="mb-1.5 block text-[0.8125rem] font-semibold text-[#334155]"
            >
              새 비밀번호 확인
            </label>
            <input
              id="pw-confirm"
              type={showPw ? "text" : "password"}
              required
              aria-required="true"
              minLength={8}
              maxLength={72}
              aria-invalid={Boolean(pwError)}
              aria-describedby={pwError ? "pw-form-error" : undefined}
              value={confirmPw}
              onChange={(e) => {
                setConfirmPw(e.target.value);
                if (pwError) setPwError(null);
              }}
              placeholder="새 비밀번호 다시 입력"
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 focus:border-[#0F3D75]"
            />
          </div>

          {pwError && (
            <div
              id="pw-form-error"
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-[0.8125rem] font-medium text-[#991B1B]"
            >
              {pwError}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-2">
            {mustForceChangePw ? (
              <button
                type="button"
                disabled={pwSubmitting}
                onClick={() => void handleLogout()}
                className="h-10 cursor-pointer rounded-lg border hairline-strong px-4 font-semibold text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-45"
              >
                로그아웃
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              {!mustForceChangePw && (
                <button
                  type="button"
                  disabled={pwSubmitting}
                  onClick={() => {
                    if (pwSubmittingRef.current) return;
                    resetPasswordForm();
                    setPwModalOpen(false);
                  }}
                  className="h-10 cursor-pointer rounded-lg border hairline-strong px-4 font-semibold hover:bg-[#F8FAFC] disabled:opacity-45"
                >
                  취소
                </button>
              )}
              <button
                type="submit"
                disabled={pwSubmitting}
                className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] disabled:opacity-45"
              >
                {pwSubmitting ? "저장 중…" : "비밀번호 저장"}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* 401 세션 만료 재로그인 모달 */}
      <Modal
        open={sessionExpired}
        onClose={clearSessionExpired}
        preventClose
        title="로그인 세션이 만료되었습니다"
        description="작업 중인 내용을 잃지 않도록 비밀번호를 다시 입력해 세션을 연장해 주세요."
      >
        <form noValidate onSubmit={handleReloginSubmit} className="space-y-4 text-sm">
          <div className="surface-inset px-3.5 py-2.5 text-[0.8125rem] text-[#475569]">
            계정: <strong className="text-[#111827]">{currentUser.email}</strong>
          </div>
          <div>
            <label
              htmlFor="relogin-pw"
              className="mb-1.5 block text-[0.8125rem] font-semibold text-[#334155]"
            >
              비밀번호
            </label>
            <input
              id="relogin-pw"
              type="password"
              required
              aria-required="true"
              maxLength={100}
              aria-invalid={Boolean(reloginError)}
              aria-describedby={reloginError ? "relogin-error" : undefined}
              value={reloginPw}
              onChange={(e) => {
                setReloginPw(e.target.value);
                if (reloginError) setReloginError(null);
              }}
              placeholder="비밀번호 입력"
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 focus:border-[#0F3D75]"
            />
          </div>
          {reloginError && (
            <div
              id="relogin-error"
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-[0.8125rem] font-medium text-[#991B1B]"
            >
              {reloginError}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={reloginSubmitting}
              onClick={() => void handleLogout()}
              className="h-10 cursor-pointer rounded-lg border hairline-strong px-4 font-semibold disabled:opacity-45"
            >
              로그아웃
            </button>
            <button
              type="submit"
              disabled={reloginSubmitting}
              className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white disabled:opacity-45"
            >
              {reloginSubmitting ? "확인 중…" : "세션 연장"}
            </button>
          </div>
        </form>
      </Modal>

      <CommandPalette
        open={cmdOpen && !mustForceChangePw && !sessionExpired}
        onClose={() => setCmdOpen(false)}
      />
      {!isFocusStudio && <ScrollToTopButton offsetBottomClass="bottom-16" />}
      <ToastViewport />
    </div>
  );
}
