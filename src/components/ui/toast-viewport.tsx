"use client";

import { Toaster } from "sonner";

/**
 * Sonner 기반 스택형 알림 토스트
 * - 우측 상단 버튼·유저 메뉴 및 우측 하단 ScrollToTop과 충돌하지 않는 bottom-center 배치
 * - 성공/경고/오류 시맨틱 아이콘, Undo 액션, 호버 시 자동 일시정지 기본 지원
 */
export function ToastViewport() {
  return (
    <Toaster
      position="bottom-center"
      richColors
      closeButton
      expand={false}
      duration={4500}
      toastOptions={{
        classNames: {
          toast:
            "!rounded-xl !border !border-slate-900/10 !shadow-xl !font-sans !text-[13px]",
          actionButton: "!bg-[#0F3D75] !text-white !font-semibold !rounded-md",
        },
      }}
    />
  );
}
