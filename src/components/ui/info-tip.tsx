"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";
import { useState } from "react";

interface InfoTipProps {
  text: string;
  label?: string;
  align?: "left" | "right";
  side?: "top" | "bottom";
}

/**
 * Radix Popover 기반 KWCAG 2.2 준수 상세 안내(i) 컴포넌트
 * - 고유 label 지원으로 스크린리더에서 항목별 도움말을 명확히 구분
 * - ESC 1회로 즉시 닫힘 및 3:1 이상 비텍스트 대비(#64748B) 보장
 */
export function InfoTip({ text, label, align = "left", side = "top" }: InfoTipProps) {
  const [open, setOpen] = useState(false);

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={label ? `${label} 상세 안내 보기` : "상세 안내 보기"}
          onClick={(e) => e.stopPropagation()}
          className="group/tip inline-flex h-[24px] w-[24px] min-h-[24px] min-w-[24px] shrink-0 cursor-pointer items-center justify-center rounded-full text-[#475569] transition hover:bg-[#0F3D75]/10 hover:text-[#0F3D75] data-[state=open]:bg-[#0F3D75]/12 data-[state=open]:text-[#0F3D75]"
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
          side={side}
          align={align === "right" ? "end" : "start"}
          sideOffset={8}
          collisionPadding={12}
          onEscapeKeyDown={() => setOpen(false)}
          onClick={(e) => e.stopPropagation()}
          className="radix-popover-content break-keep z-[70] w-68 max-w-[85vw] rounded-xl bg-[#181B20] px-3.5 py-2.5 text-[0.8125rem] font-normal leading-relaxed text-slate-100 shadow-xl outline-none"
        >
          {text}
          <PopoverPrimitive.Arrow className="fill-[#181B20]" width={10} height={5} />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
