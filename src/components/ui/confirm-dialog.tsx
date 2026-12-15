"use client";

import { useId, useRef, useState, type ReactNode } from "react";

import { Modal } from "@/components/ui/modal";

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  secondaryLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
  onSecondary?: () => void | Promise<void>;
  returnFocusSelector?: string;
}

export function ConfirmDialog({
  open,
  onClose,
  title,
  message,
  confirmLabel = "확인",
  secondaryLabel,
  cancelLabel = "취소",
  danger = false,
  onConfirm,
  onSecondary,
  returnFocusSelector,
}: ConfirmDialogProps) {
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const descId = useId();

  const runAction = async (fn: () => void | Promise<void>) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    try {
      await fn();
    } catch {
      // 호출측에서 이미 토스트·오류 상태를 처리하며, 미처리 프로미스 거부(UnhandledRejection)를 방지
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={pending ? () => {} : onClose}
      title={title}
      maxWidthClass="max-w-md"
      preventClose={pending}
      returnFocusSelector={returnFocusSelector}
      role="alertdialog"
      ariaDescribedBy={descId}
    >
      <div className="space-y-5">
        <div id={descId} className="whitespace-pre-line text-sm leading-relaxed text-[#475569]">
          {message}
        </div>
        <div className="flex flex-wrap justify-end gap-2 pt-1 text-sm">
          <button
            type="button"
            disabled={pending}
            onClick={onClose}
            className="min-h-11 sm:min-h-10 cursor-pointer rounded-lg border hairline-strong bg-white px-4 font-semibold text-[#111827] hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {cancelLabel}
          </button>
          {secondaryLabel && onSecondary && (
            <button
              type="button"
              disabled={pending}
              onClick={() => void runAction(onSecondary)}
              className="min-h-11 sm:min-h-10 cursor-pointer rounded-lg border border-[#0F3D75] bg-white px-4 font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/5 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {secondaryLabel}
            </button>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={() => void runAction(onConfirm)}
            className={`min-h-11 sm:min-h-10 cursor-pointer rounded-lg px-5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45 ${
              danger
                ? "bg-[#C81E1E] hover:bg-[#A61717]"
                : "bg-[#0F3D75] hover:bg-[#0A2E5C]"
            }`}
          >
            {pending ? "처리 중…" : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
