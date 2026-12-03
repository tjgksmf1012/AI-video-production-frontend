"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  maxWidthClass?: string;
  hideHeader?: boolean;
  preventClose?: boolean;
  returnFocusSelector?: string;
}

const INPUT_FOCUS_SELECTOR =
  '[data-autofocus], input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), [role="combobox"]:not([disabled]), button:not([disabled])';

/**
 * Radix Dialog 기반 KWCAG 2.2 준수 공용 모달
 * - 타이핑 중 리렌더링 시 포커스 탈취 0건
 * - 배경 스크롤 자동 잠금, max-h-[90vh] 내부 스크롤, 포커스 트랩, ESC 닫기 및 직전 요소 초점 복귀
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  maxWidthClass = "max-w-md",
  hideHeader = false,
  preventClose = false,
  returnFocusSelector,
}: ModalProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      return;
    }
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;

    const savedOpener = openerRef.current;
    openerRef.current = null;

    const raf = window.requestAnimationFrame(() => {
      // 다른 모달·확인 다이얼로그가 연이어 열린 경우 초점을 빼앗지 않음
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const active = document.activeElement;
      if (active && active !== document.body && active !== document.documentElement) return;

      if (
        savedOpener &&
        savedOpener.isConnected &&
        savedOpener !== document.body &&
        savedOpener !== document.documentElement
      ) {
        savedOpener.focus();
        return;
      }
      if (returnFocusSelector) {
        const fallback = document.querySelector<HTMLElement>(returnFocusSelector);
        fallback?.focus();
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, returnFocusSelector]);

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !preventClose) {
          onClose();
        }
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="radix-overlay fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px]" />
        <DialogPrimitive.Content
          onOpenAutoFocus={(e) => {
            if (document.activeElement instanceof HTMLElement) {
              openerRef.current = document.activeElement;
            }
            // 닫기(X) 버튼 대신 본문 내 첫 입력 필드나 주요 컨트롤로 초점 이동
            const firstInBody = bodyRef.current?.querySelector<HTMLElement>(INPUT_FOCUS_SELECTOR);
            if (firstInBody) {
              e.preventDefault();
              firstInBody.focus();
            }
          }}
          onCloseAutoFocus={(e) => {
            const target =
              openerRef.current &&
              openerRef.current.isConnected &&
              openerRef.current !== document.body
                ? openerRef.current
                : returnFocusSelector
                  ? document.querySelector<HTMLElement>(returnFocusSelector)
                  : null;
            if (target) {
              e.preventDefault();
              target.focus();
            }
          }}
          onInteractOutside={(e) => {
            if (preventClose) e.preventDefault();
          }}
          onEscapeKeyDown={(e) => {
            if (preventClose) e.preventDefault();
          }}
          className={cn(
            "radix-dialog-content fixed inset-0 z-50 m-auto flex h-fit max-h-[90vh] w-[calc(100vw-2rem)] flex-col rounded-2xl border hairline bg-white shadow-2xl outline-none",
            maxWidthClass,
          )}
        >
          {hideHeader ? (
            <>
              <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
              {description && (
                <DialogPrimitive.Description className="sr-only">
                  {description}
                </DialogPrimitive.Description>
              )}
            </>
          ) : (
            <div className="flex shrink-0 items-start justify-between gap-4 border-b hairline px-6 py-4">
              <div>
                <DialogPrimitive.Title className="text-lg font-bold tracking-tight text-[#111827]">
                  {title}
                </DialogPrimitive.Title>
                {description && (
                  <DialogPrimitive.Description className="mt-1 text-[13px] text-[#4B5563]">
                    {description}
                  </DialogPrimitive.Description>
                )}
              </div>
              {!preventClose && (
                <DialogPrimitive.Close
                  aria-label="창 닫기"
                  className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#475569] transition hover:bg-[#EEF2F6] hover:text-[#0F172A]"
                >
                  <X className="h-4 w-4" />
                </DialogPrimitive.Close>
              )}
            </div>
          )}

          <div
            ref={bodyRef}
            className={cn("overflow-y-auto", hideHeader ? "" : "p-6")}
          >
            {children}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
