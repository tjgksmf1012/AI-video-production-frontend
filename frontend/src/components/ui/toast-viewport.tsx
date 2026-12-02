"use client";

import { useAppStore } from "@/lib/mock-store";

export function ToastViewport() {
  const { toast, dismissToast } = useAppStore();
  if (!toast) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3.5 rounded-xl bg-[#181B20] px-5 py-3 text-sm text-white shadow-2xl"
    >
      <span>{toast.message}</span>
      {toast.onUndo && (
        <button
          type="button"
          onClick={toast.onUndo}
          className="cursor-pointer font-bold text-sky-300 hover:underline"
        >
          {toast.undoLabel ?? "되돌리기"}
        </button>
      )}
      <button
        type="button"
        onClick={dismissToast}
        aria-label="닫기"
        className="ml-1 cursor-pointer text-white/60 hover:text-white"
      >
        ✕
      </button>
    </div>
  );
}
