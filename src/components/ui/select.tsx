"use client";

/**
 * [네이티브 `<select>` 호환 Radix Select 공용 컴포넌트]
 * - 역할: 기존 HTML `<select><option>...</option></select>` 마크업을 그대로 전달받아
 *   Portal 기반 커스텀 드롭다운 UI와 KWCAG 2.2 키보드/스크린리더 접근성을 제공합니다.
 * - 사용처: 제작 스튜디오, 제작 현황 필터, 검수실, 배포실, 관리자 설정 폼 전역.
 * - 핵심 설계 포인트:
 *   1) Radix Select는 빈 문자열(`""`)을 `Select.Item`의 `value`로 허용하지 않으므로
 *      내부적으로 `EMPTY_SENTINEL`로 치환했다가 `onChange` 시 다시 `""`로 복원합니다.
 *   2) `<SelectPrimitive.Portal>`로 렌더링해 `overflow-hidden` 모달·테이블 안에서도 드롭다운이 잘리지 않습니다.
 *   3) ESC 키 닫힘 시 `e.stopPropagation()`으로 상위 모달까지 연쇄 닫히는 문제를 방지합니다.
 */

import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import {
  Children,
  forwardRef,
  isValidElement,
  useMemo,
  type ChangeEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";

import { cn } from "@/lib/utils/cn";

// ==========================================================================
// 1. Props 타입 & 빈 값 센티널 / `<option>` 자식 파서
// ==========================================================================
export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  /** 바깥 `<div>` 래퍼에 적용할 너비·배치 클래스 (예: `w-full`) */
  wrapperClassName?: string;
  /** true이면 필터 바·테이블 툴바용 조밀한 높이(`sm:h-9`) 적용 */
  compact?: boolean;
  /** `Modal` 초기 초점 탐색(`AUTOFOCUS_SELECTOR`) 연동용 속성 */
  "data-autofocus"?: boolean | string;
}

interface ParsedOption {
  value: string;
  label: string;
  disabled: boolean;
}

/** Radix Select가 `value=""` 항목을 금지하므로 "전체/선택 안 함" 옵션에 사용하는 내부 치환 토큰 */
const EMPTY_SENTINEL = "__CNSU_EMPTY_OPTION__";

/** 외부 값(`""` 포함)을 Radix Select 내부 안전 문자열로 변환합니다. */
function toRadixVal(v: string): string {
  return v === "" ? EMPTY_SENTINEL : v;
}

/** Radix Select 내부 값을 호출부가 기대하는 원래 문자열(`""` 복원)로 되돌립니다. */
function fromRadixVal(v: string): string {
  return v === EMPTY_SENTINEL ? "" : v;
}

/** `<option>` 내부에 문자열·숫자·배열·중첩 엘리먼트가 섞여 있어도 표시용 평문 라벨을 안전하게 추출합니다. */
function extractText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return "";
}

/**
 * React children 트리에서 `<option>` 요소들을 재귀적으로 추출합니다.
 * Fragment나 조건부 래퍼로 감싸인 `<option>` 목록도 누락 없이 수집합니다.
 */
function parseOptions(children: ReactNode): ParsedOption[] {
  const out: ParsedOption[] = [];
  Children.forEach(children, (child) => {
    if (
      !isValidElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>(child)
    ) {
      return;
    }
    if (child.type === "option") {
      const label = extractText(child.props.children);
      const value =
        child.props.value !== undefined && child.props.value !== null
          ? String(child.props.value)
          : label;
      out.push({ value, label, disabled: Boolean(child.props.disabled) });
    } else if (child.props.children) {
      out.push(...parseOptions(child.props.children));
    }
  });
  return out;
}

// ==========================================================================
// 2. Select 컴포넌트 본체
// ==========================================================================
/**
 * Radix Select 기반 Portal 공용 Select 컴포넌트
 * - Portal 렌더링으로 모달 내부에서도 드롭다운 목록이 잘리지 않음
 * - aria-invalid / aria-describedby / aria-required / aria-labelledby KWCAG 2.2 속성 완전 전달
 */
export const Select = forwardRef<HTMLButtonElement, SelectProps>(
  (
    {
      id,
      name,
      className,
      wrapperClassName,
      compact = false,
      disabled = false,
      required,
      value,
      defaultValue,
      onChange,
      onBlur,
      onFocus,
      tabIndex,
      children,
      "aria-label": ariaLabel,
      "aria-labelledby": ariaLabelledBy,
      "aria-describedby": ariaDescribedBy,
      "aria-invalid": ariaInvalid,
      "aria-required": ariaRequired,
      "data-autofocus": dataAutofocus,
    },
    ref,
  ) => {
    const options = useMemo(() => parseOptions(children), [children]);

    // 제어(value) / 비제어(defaultValue 또는 첫 옵션) 모드에 맞춰 Radix용 센티널 값 계산
    const controlledValue = value !== undefined ? toRadixVal(String(value)) : undefined;
    const initialDefault =
      defaultValue !== undefined
        ? toRadixVal(String(defaultValue))
        : options[0]
          ? toRadixVal(options[0].value)
          : undefined;

    return (
      <div className={cn("inline-block", wrapperClassName)}>
        <SelectPrimitive.Root
          name={name}
          value={controlledValue}
          defaultValue={controlledValue === undefined ? initialDefault : undefined}
          disabled={disabled}
          required={required}
          onValueChange={(nextRadixVal) => {
            if (!onChange) return;
            // 기존 네이티브 `<select onChange={(e) => e.target.value}>` 호출부와 100% 호환되는 합성 이벤트 브리지
            const realVal = fromRadixVal(nextRadixVal);
            const synthetic = {
              target: { value: realVal },
              currentTarget: { value: realVal },
            } as unknown as ChangeEvent<HTMLSelectElement>;
            onChange(synthetic);
          }}
        >
          {/* 선택 트리거 버튼 (모바일 터치 44px 보장, 오류 시 aria-invalid 빨간 테두리 반영) */}
          <SelectPrimitive.Trigger
            ref={ref}
            id={id}
            tabIndex={tabIndex}
            data-autofocus={dataAutofocus ? "" : undefined}
            onBlur={onBlur as unknown as React.FocusEventHandler<HTMLButtonElement> | undefined}
            onFocus={onFocus as unknown as React.FocusEventHandler<HTMLButtonElement> | undefined}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            aria-describedby={ariaDescribedBy}
            aria-invalid={ariaInvalid}
            aria-required={ariaRequired ?? required}
            className={cn(
              "flex w-full cursor-pointer items-center justify-between gap-2 whitespace-nowrap rounded-lg border hairline-strong bg-white text-left text-[#111827] transition hover:border-slate-500 focus-visible:border-[#0F3D75] aria-[invalid=true]:border-[#C81E1E] disabled:cursor-not-allowed disabled:bg-[#F7F7F4] disabled:text-[#64748B]",
              compact
                ? "min-h-11 sm:min-h-9 h-11 sm:h-9 px-3 text-[0.8125rem] font-medium"
                : "min-h-11 sm:min-h-10 h-11 sm:h-10 px-3.5 text-sm font-medium",
              className,
            )}
          >
            <span className="truncate">
              <SelectPrimitive.Value />
            </span>
            <SelectPrimitive.Icon asChild>
              <ChevronDown
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-[#475569]"
              />
            </SelectPrimitive.Icon>
          </SelectPrimitive.Trigger>

          {/* Portal 드롭다운: z-[60]으로 모달(z-50) 위 노출, ESC 전파 차단으로 상위 모달 닫힘 방지 */}
          <SelectPrimitive.Portal>
            <SelectPrimitive.Content
              position="popper"
              sideOffset={6}
              collisionPadding={12}
              onEscapeKeyDown={(e) => e.stopPropagation()}
              className="radix-popover-content z-[60] max-h-[min(16rem,var(--radix-select-content-available-height,16rem))] min-w-[var(--radix-select-trigger-width)] max-w-[min(calc(100vw-24px),var(--radix-select-content-available-width,calc(100vw-24px)))] overflow-hidden rounded-xl border hairline-strong bg-white shadow-xl"
            >
              <SelectPrimitive.Viewport className="p-1">
                {options.map((opt, idx) => (
                  <SelectPrimitive.Item
                    key={`${opt.value}-${idx}`}
                    value={toRadixVal(opt.value)}
                    disabled={opt.disabled}
                    className="relative flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg py-2 pr-8 pl-3 text-[0.8125rem] text-[#111827] outline-none select-none sm:min-h-9 data-[disabled]:pointer-events-none data-[disabled]:opacity-45 data-[highlighted]:bg-[#EEF2F6] data-[state=checked]:bg-[#0F3D75]/10 data-[state=checked]:font-semibold data-[state=checked]:text-[#0F3D75]"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      <SelectPrimitive.ItemText>{opt.label}</SelectPrimitive.ItemText>
                    </span>
                    <SelectPrimitive.ItemIndicator className="absolute right-2.5 inline-flex items-center text-[#0F3D75]">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    </SelectPrimitive.ItemIndicator>
                  </SelectPrimitive.Item>
                ))}
              </SelectPrimitive.Viewport>
            </SelectPrimitive.Content>
          </SelectPrimitive.Portal>
        </SelectPrimitive.Root>
      </div>
    );
  },
);

Select.displayName = "Select";
