"use client";

/**
 * [자막 스타일 시각 미리보기 셀렉트박스]
 * - 역할: 제작 스튜디오(S02) 및 검수실(S05)에서 영상 하단에 합성(FFmpeg burn-in)되는
 *   4가지 자막 스타일(`clean_white`, `highlight_yellow`, `navy_bar`, `none`)을 선택합니다.
 * - UX 설계: 텍스트 이름만 나열하면 실제 출력 색감을 직관적으로 알기 어렵기 때문에,
 *   트리거 버튼과 드롭다운 각 항목에 실제 자막 배색을 재현한 미니 칩("가나다" / "없음")을 함께 표시합니다.
 */

import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils/cn";
import type { SubtitleStyleCode } from "@/types/domain";

// ==========================================================================
// 1. 자막 스타일 옵션 정의 (백엔드 FFmpeg 자막 프리셋 코드와 1:1 매핑)
// ==========================================================================
interface SubtitleStyleOption {
  /** 백엔드 API 및 도메인에서 사용하는 자막 스타일 코드 */
  code: SubtitleStyleCode;
  /** 사용자에게 표시할 스타일 명칭 */
  label: string;
  /** 드롭다운 내 1줄 특징 안내 */
  hint: string;
  /** 미리보기 칩 안에 렌더링할 예시 글자 */
  sampleText: string;
  /** 실제 영상 합성 색감(배경바·글자색)을 재현하는 Tailwind 칩 스타일 */
  chipClass: string;
}

/** 4종 자막 스타일 프리셋 메타데이터 (순서가 드롭다운 표시 순서) */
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
    hint: "영상만 출력 · 추후 무료 추가 가능",
    sampleText: "없음",
    chipClass: "border border-dashed border-slate-300 bg-[#F8FAFC] text-[#475569]",
  },
] as const;

interface SubtitleStyleSelectProps {
  /** 연결 `<label htmlFor>`용 요소 ID */
  id?: string;
  /** 스크린리더용 직접 라벨 */
  ariaLabel?: string;
  /** 스크린리더용 외부 라벨 요소 ID */
  ariaLabelledBy?: string;
  /** 현재 선택된 자막 스타일 코드 */
  value: SubtitleStyleCode;
  /** 스타일 변경 콜백 */
  onChange: (next: SubtitleStyleCode) => void;
  /** 비활성화 여부 */
  disabled?: boolean;
  /** 트리거 버튼 추가 클래스 */
  className?: string;
}

// ==========================================================================
// 2. SubtitleStyleSelect 컴포넌트 본체
// ==========================================================================
/**
 * 실제 영상에 합성되는 자막 색·배경 미리보기 칩이 포함된 커스텀 셀렉트박스 (v2.32).
 * - 닫혀 있을 때도 선택된 스타일의 실제 미니 배지를 바로 보여줍니다.
 * - 열면 4가지 스타일을 실제 출력 느낌 그대로 비교·선택할 수 있습니다.
 */
export function SubtitleStyleSelect({
  id,
  ariaLabel,
  ariaLabelledBy,
  value,
  onChange,
  disabled = false,
  className,
}: SubtitleStyleSelectProps) {
  // 예기치 않은 코드가 들어와도 UI가 깨지지 않도록 기본 스타일(clean_white)로 안전 폴백합니다.
  const current =
    SUBTITLE_STYLE_OPTIONS.find((opt) => opt.code === value) ?? SUBTITLE_STYLE_OPTIONS[0];

  return (
    <SelectPrimitive.Root
      value={value}
      disabled={disabled}
      onValueChange={(v) => onChange(v as SubtitleStyleCode)}
    >
      {/* 트리거 버튼: 닫힌 상태에서도 현재 선택된 자막 스타일의 시각 배지 + 라벨을 즉시 확인 가능 */}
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

      {/* 드롭다운 목록: z-[100]으로 스튜디오 툴바·모달 위에서 안정적으로 렌더링 */}
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          align="end"
          onEscapeKeyDown={(e) => e.stopPropagation()}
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
                        "inline-flex w-13 shrink-0 items-center justify-center rounded-md px-2 py-1 text-[0.6875rem] leading-none font-bold shadow-2xs",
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
