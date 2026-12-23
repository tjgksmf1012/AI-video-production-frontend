"use client";

/**
 * [9종 시네마·TVCF 자막 시각 미리보기 셀렉트박스 (v2.0)]
 * - 역할: 제작 스튜디오(S03) 및 검수실(S06)에서 FFmpeg ASS v4+ 내장 한글 폰트
 *   (Pretendard · Gowun Batang · Black Han Sans)로 소각되는 9종 자막 프리셋을
 *   실제 출력 느낌 그대로 비교·선택합니다.
 */

import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils/cn";
import { normalizeSubtitleStyleCode, type SubtitleStyleCode } from "@/types/domain";

interface SubtitleStyleOption {
  code: SubtitleStyleCode;
  label: string;
  hint: string;
  sampleText: string;
  chipClass: string;
  fontFamily?: string;
}

export const SUBTITLE_STYLE_OPTIONS: readonly SubtitleStyleOption[] = [
  {
    code: "cinema_white",
    label: "시네마 화이트",
    hint: "넷플릭스·살목지급 순백 Pretendard + 소프트 섀도",
    sampleText: "가나다",
    chipClass: "bg-[#0B0F17] text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.95)]",
  },
  {
    code: "cinema_serif",
    label: "시네마 명조",
    hint: "살목지 예고편 감성 고운바탕 + 넓은 자간",
    sampleText: "가나다",
    chipClass: "bg-[#0F172A] text-[#F8FAFC] tracking-[0.14em]",
    fontFamily: "'Gowun Batang', serif",
  },
  {
    code: "cinema_gradient",
    label: "시네마 그라데이션",
    hint: "하단 시네마 다크 스크림 + 선명한 화이트 자막",
    sampleText: "가나다",
    chipClass: "bg-gradient-to-t from-black/95 via-black/65 to-slate-700/40 text-white",
  },
  {
    code: "glass_pill",
    label: "글래스 필",
    hint: "Apple TV+ 스타일 반투명 다크 라운드 필",
    sampleText: "가나다",
    chipClass: "rounded-full border border-white/25 bg-[#0F172A]/80 text-white",
  },
  {
    code: "cnsu_badge",
    label: "충남도립대 공식",
    hint: "공식 네이비 라운드 카드 + 스카이블루 포인트 바",
    sampleText: "가나다",
    chipClass: "border-l-[3px] border-l-[#38BDF8] bg-[#0F2744] text-white",
  },
  {
    code: "shorts_pop",
    label: "쇼츠 팝 강조",
    hint: "Black Han Sans + 팝 애니메이션 · 숫자 골드 강조",
    sampleText: "0원!",
    chipClass: "bg-[#111827] text-[#FDE047] font-normal tracking-tight",
    fontFamily: "'Black Han Sans', sans-serif",
  },
  {
    code: "highlight_yellow",
    label: "옐로 하이라이트",
    hint: "둥근 골드 옐로 필 + 딥 네이비 볼드 텍스트",
    sampleText: "가나다",
    chipClass: "rounded-full bg-[#FACC15] text-[#111827]",
  },
  {
    code: "dual_speaker",
    label: "2인 대화 뱃지",
    hint: "수험생(블루) · 선배(에메랄드) 화자 컬러 구분",
    sampleText: "A·B",
    chipClass: "bg-[#0284C7] text-white ring-1 ring-[#10B981]",
  },
  {
    code: "none",
    label: "자막 없음",
    hint: "영상만 출력 · 검수실서 무료($0) 추가 가능",
    sampleText: "없음",
    chipClass: "border border-dashed border-slate-300 bg-[#F8FAFC] text-[#475569]",
  },
] as const;

interface SubtitleStyleSelectProps {
  id?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  value: SubtitleStyleCode;
  onChange: (next: SubtitleStyleCode) => void;
  disabled?: boolean;
  className?: string;
}

export function SubtitleStyleSelect({
  id,
  ariaLabel,
  ariaLabelledBy,
  value,
  onChange,
  disabled = false,
  className,
}: SubtitleStyleSelectProps) {
  const canonicalValue = normalizeSubtitleStyleCode(value);
  const current =
    SUBTITLE_STYLE_OPTIONS.find((opt) => opt.code === canonicalValue) ?? SUBTITLE_STYLE_OPTIONS[0];

  return (
    <SelectPrimitive.Root
      value={canonicalValue}
      disabled={disabled}
      onValueChange={(v) => onChange(v as SubtitleStyleCode)}
    >
      <SelectPrimitive.Trigger
        id={id}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        className={cn(
          "inline-flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border hairline-strong bg-white px-2.5 py-1.5 text-[0.8125rem] font-medium text-[#0F172A] transition hover:border-[#94A3B8] focus:border-[#0F3D75] focus-visible:ring-2 focus-visible:ring-[#0F3D75]/35 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9",
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            style={current.fontFamily ? { fontFamily: current.fontFamily } : undefined}
            className={cn(
              "inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[0.6875rem] leading-none font-bold",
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
          onEscapeKeyDown={(e) => e.stopPropagation()}
          className="z-[100] max-h-[26rem] w-[min(20rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-[#CBD5E1] bg-white p-1.5 shadow-xl"
        >
          <SelectPrimitive.Viewport className="space-y-0.5">
            {SUBTITLE_STYLE_OPTIONS.map((opt) => {
              const selected = opt.code === canonicalValue;
              return (
                <SelectPrimitive.Item
                  key={opt.code}
                  value={opt.code}
                  className={cn(
                    "relative flex min-h-11 cursor-pointer items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left outline-none select-none transition-colors sm:min-h-0",
                    selected ? "bg-[#EFF4FA]" : "hover:bg-[#F8FAFC] focus:bg-[#F1F5F9]",
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      style={opt.fontFamily ? { fontFamily: opt.fontFamily } : undefined}
                      className={cn(
                        "inline-flex w-14 shrink-0 items-center justify-center rounded-md px-2 py-1 text-[0.6875rem] leading-none font-bold shadow-2xs",
                        opt.chipClass,
                      )}
                    >
                      {opt.sampleText}
                    </span>
                    <div className="min-w-0">
                      <SelectPrimitive.ItemText>
                        <span className="block text-[0.8125rem] font-semibold text-[#0F172A]">
                          {opt.label}
                        </span>
                      </SelectPrimitive.ItemText>
                      <span className="block truncate text-[0.6875rem] text-[#475569]">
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
