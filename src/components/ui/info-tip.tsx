"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";
import { useEffect, useRef, useState } from "react";

interface InfoTipProps {
  text: string;
  label?: string;
  align?: "left" | "right";
  side?: "top" | "bottom";
}

/**
 * Radix Popover 기반 KWCAG 2.2 준수 상세 안내(i) 컴포넌트
 * - 고유 label 지원으로 스크린리더에서 항목별 도움말을 명확히 구분
 * - 데스크톱/모바일 모두 ESC 1회로 즉시 닫힘(최상위 레이어만 닫고 상위 모달 전파 차단) 및 3:1 이상 비텍스트 대비(#64748B) 보장
 */
export function InfoTip({ text, label, align = "left", side = "top" }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
      const topDialog = dialogs.length > 0 ? dialogs[dialogs.length - 1] : null;
      if (contentRef.current && topDialog === contentRef.current) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={label ? `${label} 상세 안내 보기` : "상세 안내 보기"}
          onClick={(e) => e.stopPropagation()}
          className="group/tip relative inline-flex h-[24px] w-[24px] min-h-[24px] min-w-[24px] shrink-0 cursor-pointer items-center justify-center rounded-full text-[#475569] transition before:absolute before:-inset-2.5 before:content-[''] sm:before:inset-0 hover:bg-[#0F3D75]/10 hover:text-[#0F3D75] data-[state=open]:bg-[#0F3D75]/12 data-[state=open]:text-[#0F3D75]"
        >
          <span
            aria-hidden="true"
            className="flex h-[18px] w-[18px] items-center justify-center rounded-full border border-[#64748B] text-[0.6875rem] font-semibold leading-none transition group-hover/tip:border-[#0F3D75] group-data-[state=open]/tip:border-[#0F3D75] group-data-[state=open]/tip:bg-[#0F3D75] group-data-[state=open]/tip:text-white"
          >
            i
          </span>
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          ref={contentRef}
          data-surface="dark"
          side={side}
          align={align === "right" ? "end" : "start"}
          sideOffset={8}
          collisionPadding={12}
          onEscapeKeyDown={(e) => {
            e.stopPropagation();
            setOpen(false);
          }}
          onClick={(e) => e.stopPropagation()}
          className="radix-popover-content break-keep z-[70] w-68 max-w-[85vw] rounded-xl bg-[#181B20] px-3.5 py-2.5 text-[0.8125rem] font-normal leading-relaxed text-slate-100 shadow-xl !outline-none"
        >
          {text}
          <PopoverPrimitive.Arrow className="fill-[#181B20]" width={10} height={5} />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
