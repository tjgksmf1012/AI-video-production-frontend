"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";

interface InfoTipProps {
  text: string;
  align?: "left" | "right";
  side?: "top" | "bottom";
}

/**
 * Radix Popover 기반 KWCAG 2.2 준수 상세 안내(i) 컴포넌트
 * - 클릭 시 호버 충돌 없이 확실하게 열리고 닫힘
 * - Portal + collisionPadding으로 화면 경계 잘림 자동 회피
 * - ESC 닫기 및 키보드 Tab/Enter/Space 완벽 지원
 */
export function InfoTip({ text, align = "left", side = "top" }: InfoTipProps) {
  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label="상세 안내 보기"
          onClick={(e) => e.stopPropagation()}
          className="group/tip inline-flex h-[24px] w-[24px] min-h-[24px] min-w-[24px] shrink-0 cursor-pointer items-center justify-center rounded-full text-[#475569] transition hover:bg-[#0F3D75]/10 hover:text-[#0F3D75] data-[state=open]:bg-[#0F3D75]/12 data-[state=open]:text-[#0F3D75]"
        >
          <span
            aria-hidden="true"
            className="flex h-[18px] w-[18px] items-center justify-center rounded-full border border-slate-900/25 text-[11px] font-semibold leading-none transition group-hover/tip:border-[#0F3D75] group-data-[state=open]/tip:border-[#0F3D75] group-data-[state=open]/tip:bg-[#0F3D75] group-data-[state=open]/tip:text-white"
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
          onClick={(e) => e.stopPropagation()}
          className="radix-popover-content break-keep z-[70] w-68 max-w-[85vw] rounded-xl bg-[#181B20] px-3.5 py-2.5 text-[13px] font-normal leading-relaxed text-slate-100 shadow-xl outline-none"
        >
          {text}
          <PopoverPrimitive.Arrow className="fill-[#181B20]" width={10} height={5} />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
