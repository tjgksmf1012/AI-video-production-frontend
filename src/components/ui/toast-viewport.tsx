"use client";

import { Toaster } from "sonner";

/**
 * Sonner 기반 스택형 알림 토스트
 * - 상단 헤더(56px) 바로 아래 top-center 배치
 * - KWCAG 2.2 명도 대비 4.5:1 이상을 보장하는 커스텀 시맨틱 팔레트 + 한국어 접근성 라벨 적용
 */
export function ToastViewport() {
  return (
    <Toaster
      position="bottom-right"
      offset={{ bottom: 20, right: 20 }}
      mobileOffset={{ bottom: 84, right: 12, left: 12 }}
      closeButton
      expand={false}
      duration={4500}
      containerAriaLabel="알림 메시지"
      toastOptions={{
        closeButtonAriaLabel: "알림 닫기",
        classNames: {
          toast:
            "!rounded-xl !border !border-slate-900/15 !bg-white !text-[#0F172A] !shadow-xl !font-sans !text-[0.8125rem]",
          success: "!bg-[#ECFDF5] !border-[#A7F3D0] !text-[#065F46]",
          error: "!bg-[#FEF2F2] !border-[#FECACA] !text-[#991B1B]",
          warning: "!bg-[#FFFBEB] !border-[#FDE68A] !text-[#92400E]",
          info: "!bg-[#EFF6FF] !border-[#BFDBFE] !text-[#1E3A8A]",
          actionButton: "!bg-[#0F3D75] !text-white !font-semibold !rounded-md",
          closeButton: "!h-6 !w-6 !bg-white !border-slate-300 !text-[#334155]",
        },
      }}
    />
  );
}
