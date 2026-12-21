"use client";

import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils/cn";
import type { SubtitleStyleCode } from "@/types/domain";

interface SubtitleStyleOption {
  code: SubtitleStyleCode;
  label: string;
  hint: string;
  sampleText: string;
  chipClass: string;
}

const SUBTITLE_STYLE_OPTIONS: readonly SubtitleStyleOption[] = [
  {
    code: "clean_white",
    label: "화이트",
    hint: "검정 반투명 바 · 깔끔한 기본형",
    sampleText: "가나다",
    chipClass: "bg-[#0F172A]/85 text-white",
  },
  {
    code: "highlight_yellow",
    label: "옐로",
    hint: "노란 강조 바 · 핵심 문구 주목",
    sampleText: "가나다",
    chipClass: "bg-[#FACC15] text-[#111827]",
  },
  {
    code: "navy_bar",
    label: "충남 블루",
    hint: "대학 공식 네이비 바 · 신뢰감",
    sampleText: "가나다",
    chipClass: "bg-[#0F3D75] text-white",
  },
  {
    code: "none",
    label: "자막 없음",
    hint: "영상만 출력 · 검수실 무료 추가",
    sampleText: "없음",
    chipClass: "border border-dashed border-slate-300 bg-[#F8FAFC] text-[#64748B]",
  },
] as const;

interface SubtitleStyleSelectProps {
  id?: string;
  value: SubtitleStyleCode;
  onChange: (next: SubtitleStyleCode) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * 실제 영상에 합성되는 자막 색·배경 미리보기 칩이 포함된 커스텀 셀렉트박스 (v2.32).
 * - 닫혀 있을 때도 선택된 스타일의 실제 미니 배지를 바로 보여줍니다.
 * - 열면 4가지 스타일을 실제 출력 느낌 그대로 비교·선택할 수 있습니다.
 */
export function SubtitleStyleSelect({
  id,
  value,
  onChange,
  disabled = false,
  className,
}: SubtitleStyleSelectProps) {
  const current =
    SUBTITLE_STYLE_OPTIONS.find((opt) => opt.code === value) ?? SUBTITLE_STYLE_OPTIONS[0];

  return (
    <SelectPrimitive.Root
      value={value}
      disabled={disabled}
      onValueChange={(v) => onChange(v as SubtitleStyleCode)}
    >
      <SelectPrimitive.Trigger
        id={id}
        className={cn(
          "inline-flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border hairline-strong bg-white px-2.5 text-[13px] font-medium text-[#0F172A] transition hover:border-[#94A3B8] focus:border-[#0F3D75] focus-visible:ring-2 focus-visible:ring-[#0F3D75]/35 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 sm:h-9 sm:min-h-0",
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className={cn(
              "inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] leading-none font-bold",
              current.chipClass,
            )}
          >
            {current.sampleText}
          </span>
          <span className="truncate font-semibold text-[#0F172A]">{current.label}</span>
        </span>
        <SelectPrimitive.Icon asChild>
          <ChevronDown className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>

      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          align="end"
          className="z-[100] w-[min(17.5rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-[#CBD5E1] bg-white p-1.5 shadow-xl"
        >
          <SelectPrimitive.Viewport className="space-y-0.5">
            {SUBTITLE_STYLE_OPTIONS.map((opt) => {
              const selected = opt.code === value;
              return (
                <SelectPrimitive.Item
                  key={opt.code}
                  value={opt.code}
                  className={cn(
                    "relative flex min-h-11 cursor-pointer items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left outline-none select-none transition-colors sm:min-h-0",
                    selected
                      ? "bg-[#EFF4FA]"
                      : "hover:bg-[#F8FAFC] focus:bg-[#F1F5F9]",
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "inline-flex w-13 shrink-0 items-center justify-center rounded-md px-2 py-1 text-[11px] leading-none font-bold shadow-2xs",
                        opt.chipClass,
                      )}
                    >
                      {opt.sampleText}
                    </span>
                    <div className="min-w-0">
                      <SelectPrimitive.ItemText>
                        <span className="block text-[13px] font-semibold text-[#0F172A]">
                          {opt.label}
                        </span>
                      </SelectPrimitive.ItemText>
                      <span className="block truncate text-[11px] text-[#64748B]">
                        {opt.hint}
                      </span>
                    </div>
                  </div>
                  <SelectPrimitive.ItemIndicator className="shrink-0 text-[#0F3D75]">
                    <Check className="h-4 w-4" aria-hidden="true" />
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              );
            })}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
