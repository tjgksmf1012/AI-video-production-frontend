"use client";

/**
 * [상단 헤더 알림 벨 · 팝오버 (`NotificationBell`)]
 *
 * - `PortalShell`에서 알림 상태 구독(`useNotifications`)을 완전히 분리한 독립 컴포넌트입니다.
 * - 알림 목록 폴링·읽음 처리 시 `PortalShell` 및 하위 업무 페이지(`{children}`)가 불필요하게
 *   리렌더되지 않도록 성능을 격리합니다.
 * - 접근성: 팝오버 열림 시 다이얼로그 컨테이너에 포커스를 이동(마우스 클릭 시 외곽선 억제,
 *   키보드 진입 시 스크린리더 알림 및 `Escape` 즉시 닫힘·벨 버튼 복귀 보장).
 */

import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Bell } from "lucide-react";
import { useRouter } from "next/navigation";
import { memo, useEffect, useMemo, useRef, useState } from "react";

import { getSmartRequestRoute } from "@/components/layout/command-palette";
import { sanitizeInternalPath } from "@/lib/config";
import {
  useAppActions,
  useAuthPolicy,
  useNotifications,
  useRequestsStore,
  useToast,
} from "@/lib/mock-store";
import { cn } from "@/lib/utils/cn";
import { canNavigateTo } from "@/lib/utils/nav-guard";

export const NotificationBell = memo(function NotificationBell({
  forceClosed = false,
}: {
  /** 세션 만료 모달 표시 또는 로그아웃 전환 시 열려 있던 팝오버를 즉시 닫는다. */
  forceClosed?: boolean;
}) {
  const router = useRouter();
  const { isMockMode, currentUser, policy } = useAuthPolicy();
  const { notifications } = useNotifications();
  const { requests } = useRequestsStore();
  const { refreshNotifications, markNotificationRead, markAllNotificationsRead } = useAppActions();
  const { showToast } = useToast();

  const [open, setOpen] = useState(false);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const markingAllReadRef = useRef(false);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const effectiveOpen = forceClosed ? false : open;

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  // 어느 요소에 포커스가 있든 팝오버 열림 상태에서 Escape로 즉시 닫히도록 보장
  useEffect(() => {
    if (!effectiveOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [effectiveOpen]);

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

  if (!currentUser) return null;

  return (
    <PopoverPrimitive.Root
      open={effectiveOpen}
      onOpenChange={(next) => {
        setOpen(next);
        if (next && !isMockMode) {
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
          ref={contentRef}
          tabIndex={-1}
          role="dialog"
          aria-label="알림 목록"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          onOpenAutoFocus={(e) => {
            // '모두 읽음' 버튼에 거슬리는 자동 포커스 테두리가 뜨지 않으면서도
            // 스크린리더·키보드 탐색이 다이얼로그 내부로 정상 진입하도록 컨테이너에 초점을 이동한다.
            e.preventDefault();
            contentRef.current?.focus({ preventScroll: true });
          }}
          onEscapeKeyDown={() => setOpen(false)}
          className="radix-popover-content z-50 w-[min(22rem,calc(100vw-24px))] overflow-hidden rounded-xl border hairline-strong bg-white shadow-xl outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D75]/40"
        >
          <div className="flex items-center justify-between border-b hairline px-4 py-2 text-[0.8125rem]">
            <span className="font-semibold text-[#0F172A]">
              {unreadCount > 0 ? `알림 (${unreadCount})` : "알림"}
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
          <div className="max-h-[340px] divide-y divide-hairline overflow-y-auto pb-2 text-[0.8125rem]">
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
                        dest = getSmartRequestRoute(
                          targetReq,
                          currentUser.role,
                          policy,
                          currentUser.id,
                        );
                      } else if (isMockMode) {
                        showToast("삭제되었거나 찾을 수 없는 요청입니다.", {
                          type: "warning",
                        });
                        dest = "/requests";
                      }
                    }
                    setOpen(false);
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
                    <div className="break-words font-medium text-[#0F172A]">{n.message}</div>
                    <div className="tnum mt-1 text-xs text-[#475569]">{n.createdAt}</div>
                  </div>
                </button>
              ))
            )}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
});
