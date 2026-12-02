"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  FilePlus2,
  Film,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Send,
  Settings,
} from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

const NAV_ITEMS = [
  { href: "/", label: "대시보드 (S02)", icon: LayoutDashboard },
  { href: "/requests/new", label: "신규 요청 등록 (S03)", icon: FilePlus2 },
  { href: "/requests", label: "요청현황·트리거 (S04)", icon: ListChecks },
  { href: "/publications", label: "배포 관리 (S07)", icon: Send },
  { href: "/admin/settings", label: "시스템 설정 (S08)", icon: Settings },
];

export function PortalShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="flex w-64 flex-col border-r border-slate-200 bg-white">
        <div className="flex h-16 items-center gap-2 border-b border-slate-200 px-5">
          <Film className="h-5 w-5 text-indigo-600" />
          <span className="text-sm font-bold tracking-tight text-slate-900">
            Admission Shorts Studio
          </span>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-indigo-50 text-indigo-700"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3">
          <Link
            href="/login"
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <LogOut className="h-4 w-4" />
            로그인 화면 (S01)
          </Link>
        </div>
      </aside>

      <div className="flex flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-6">
          <div className="text-sm font-medium text-slate-500">
            AI기반 입시홍보영상 자동 생성 포털 (16:9 · 15~30초)
          </div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              aria-label="알림함"
              className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <Bell className="h-4 w-4" />
              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500" />
            </button>
            <div className="flex items-center gap-2 text-sm">
              <span className="rounded bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                ADMIN
              </span>
              <span className="font-medium text-slate-700">개발용 계정</span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
