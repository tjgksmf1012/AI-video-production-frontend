"use client";

import { X } from "lucide-react";

import { useAppStore } from "@/lib/mock-store";

/**
 * 하단 페이지네이션·액션 바를 가리지 않도록 우측 상단에 표시되는 알림 토스트
 */
export function ToastViewport() {
  const { toast, dismissToast } = useAppStore();
  if (!toast) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-20 right-6 z-50 flex max-w-md items-center gap-3 rounded-xl border border-white/10 bg-[#181B20] px-4 py-3 text-sm text-white shadow-2xl"
    >
      <span className="leading-snug">{toast.message}</span>
      {toast.onUndo && (
        <button
          type="button"
          onClick={toast.onUndo}
          className="shrink-0 cursor-pointer font-bold text-sky-300 hover:underline"
        >
          {toast.undoLabel ?? "되돌리기"}
        </button>
      )}
      <button
        type="button"
        onClick={dismissToast}
        aria-label="알림 닫기"
        className="ml-0.5 shrink-0 cursor-pointer rounded p-0.5 text-white/65 hover:bg-white/10 hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
