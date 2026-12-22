"use client";

/**
 * [클라이언트 전역 컨텍스트 브리지]
 * - 역할: Server Component인 `src/app/layout.tsx` 내부에서 클라이언트 전용 React Context
 *   (`AppStoreProvider`)를 안전하게 마운트하기 위한 얇은 클라이언트 경계 컴포넌트입니다.
 * - 연결: `layout.tsx` → `Providers` → `AppStoreProvider`(`src/lib/mock-store.tsx`) 순서로
 *   인증 세션, 제작 요청 목록, 정책·권한, 토스트 알림 상태를 포털 전체에 공급합니다.
 */

import type { ReactNode } from "react";

import { ToastViewport } from "@/components/ui/toast-viewport";
import { AppStoreProvider } from "@/lib/mock-store";

/** 루트 레이아웃 하위 전체 트리에 앱 전역 스토어와 단일 전역 토스트 뷰포트를 제공합니다. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <AppStoreProvider>
      {children}
      <ToastViewport />
    </AppStoreProvider>
  );
}
