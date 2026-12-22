"use client";

/**
 * [전역 알림 토스트 뷰포트 (Sonner)]
 * - 역할: 포털 전역에서 호출되는 `toast.success / error / warning / info` 메시지를
 *   화면 우측 상단에 스택 형태로 렌더링합니다.
 * - 연결: 포털 셸(`AppShell`) 및 최상위 레이아웃에서 한 번 마운트되며,
 *   `mock-store.tsx`와 각 화면의 API 결과 피드백에 사용됩니다.
 * - UX/접근성:
 *   1) 상단 헤더(56px)를 가리지 않도록 `offset.top = 76`으로 여유를 확보합니다.
 *   2) 성공/오류/경고/안내 4종 모두 KWCAG 2.2 명도 대비 4.5:1 이상을 만족하는 고대비 팔레트와
 *      한국어 스크린리더 라벨("알림 메시지", "알림 닫기")을 적용합니다.
 */

import { Toaster } from "sonner";

/**
 * Sonner 기반 스택형 알림 토스트
 * - 상단 헤더(56px) 바로 아래 우측 상단(top-right)에 배치해 내비게이션 클릭을 방해하지 않음
 * - KWCAG 2.2 명도 대비 4.5:1 이상을 보장하는 커스텀 시맨틱 팔레트 + 한국어 접근성 라벨 적용
 */
export function ToastViewport() {
  return (
    <Toaster
      position="top-right"
      offset={{ top: 76, right: 20 }}
      mobileOffset={{ top: 112, right: 12, left: 12 }}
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
          closeButton:
            "!h-7 !w-7 !bg-white !border-slate-300 !text-[#334155] before:absolute before:-inset-2 before:content-['']",
        },
      }}
    />
  );
}
