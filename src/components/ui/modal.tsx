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
  role?: "dialog" | "alertdialog";
  ariaDescribedBy?: string;
}

const AUTOFOCUS_SELECTOR = '[data-autofocus]:not([disabled])';
const INPUT_FOCUS_SELECTOR =
  'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), [role="combobox"]:not([disabled]), button:not([disabled])';

function isVisibleFocusable(el: HTMLElement): boolean {
  if (el.getClientRects().length === 0) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none";
}

function findInitialFocusTarget(container: HTMLElement | null): HTMLElement | null {
  if (!container) return null;
  const autoTargets = container.querySelectorAll<HTMLElement>(AUTOFOCUS_SELECTOR);
  for (const el of autoTargets) {
    if (isVisibleFocusable(el)) return el;
  }
  const fallbackTargets = container.querySelectorAll<HTMLElement>(INPUT_FOCUS_SELECTOR);
  for (const el of fallbackTargets) {
    if (isVisibleFocusable(el)) return el;
  }
  return null;
}

/**
 * Radix Dialog 기반 KWCAG 2.2 준수 공용 모달
 * - 타이핑 중 리렌더링 시 포커스 탈취 0건
 * - ESC·닫기 시 원래 트리거(또는 returnFocusSelector)로 초점 복귀 단일 경로 보장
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
  role,
  ariaDescribedBy,
}: ModalProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open && typeof document !== "undefined") {
      const active = document.activeElement;
      if (
        !openerRef.current &&
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== document.documentElement &&
        !contentRef.current?.contains(active) &&
        !bodyRef.current?.contains(active)
      ) {
        openerRef.current = active;
      }
    }
  }, [open]);

  const isUsableReturnTarget = (el: HTMLElement | null): el is HTMLElement =>
    Boolean(
      el &&
        el.isConnected &&
        el !== document.body &&
        el !== document.documentElement &&
        !el.hasAttribute("disabled") &&
        el.getAttribute("aria-disabled") !== "true" &&
        isVisibleFocusable(el),
    );

  const resolveReturnFocusTarget = (): HTMLElement | null => {
    const saved = openerRef.current;
    if (isUsableReturnTarget(saved)) {
      return saved;
    }
    if (returnFocusSelector) {
      const explicit = document.querySelector<HTMLElement>(returnFocusSelector);
      if (isUsableReturnTarget(explicit)) {
        return explicit;
      }
    }
    const main = document.getElementById("main-content");
    if (main instanceof HTMLElement && isVisibleFocusable(main)) {
      return main;
    }
    return null;
  };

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
          ref={contentRef}
          role={role ?? "dialog"}
          aria-describedby={ariaDescribedBy}
          onOpenAutoFocus={(e) => {
            if (
              !openerRef.current &&
              document.activeElement instanceof HTMLElement &&
              document.activeElement !== document.body &&
              !contentRef.current?.contains(document.activeElement)
            ) {
              openerRef.current = document.activeElement;
            }
            const firstInBody = findInitialFocusTarget(bodyRef.current);
            if (firstInBody) {
              e.preventDefault();
              firstInBody.focus();
            }
          }}
          onCloseAutoFocus={(e) => {
            const target = resolveReturnFocusTarget();
            openerRef.current = null;
            if (target) {
              e.preventDefault();
              const restore = () => {
                if (!target.isConnected) return;
                const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
                const topDialog = dialogs.length > 0 ? dialogs[dialogs.length - 1] : null;
                if (!topDialog || topDialog.contains(target)) {
                  target.focus({ preventScroll: true });
                }
              };
              queueMicrotask(restore);
              window.requestAnimationFrame(() => {
                if (
                  document.activeElement === document.body ||
                  document.activeElement === document.documentElement
                ) {
                  restore();
                }
              });
            }
          }}
          onInteractOutside={(e) => {
            if (preventClose) e.preventDefault();
          }}
          onEscapeKeyDown={(e) => {
            if (preventClose) e.preventDefault();
          }}
          className={cn(
            "radix-dialog-content fixed inset-0 z-50 m-auto flex h-fit max-h-[90dvh] w-[calc(100vw-2rem)] flex-col rounded-2xl border hairline bg-white shadow-2xl outline-none",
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
                  <DialogPrimitive.Description className="mt-1 text-[0.8125rem] text-[#475569]">
                    {description}
                  </DialogPrimitive.Description>
                )}
              </div>
              {!preventClose && (
                <DialogPrimitive.Close
                  aria-label="창 닫기"
                  className="flex h-[44px] w-[44px] min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#475569] transition hover:bg-[#EEF2F6] hover:text-[#0F172A] lg:h-9 lg:w-9 lg:min-h-0 lg:min-w-0"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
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
