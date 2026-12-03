"use client";

import { Toaster } from "sonner";

/**
 * Sonner 기반 스택형 알림 토스트
 * - 상단 헤더(56px) 바로 아래 top-center 배치로 푸터·페이지네이션·모바일 하단 CTA 바와 겹침 원천 차단
 * - 성공/경고/오류 시맨틱 아이콘, Undo 액션, 호버 시 자동 일시정지 기본 지원
 */
export function ToastViewport() {
  return (
    <Toaster
      position="top-center"
      offset={{ top: 68 }}
      mobileOffset={{ top: 64 }}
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
