"use client";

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

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  wrapperClassName?: string;
  compact?: boolean;
}

interface ParsedOption {
  value: string;
  label: string;
  disabled: boolean;
}

const EMPTY_SENTINEL = "__CNSU_EMPTY_OPTION__";

function toRadixVal(v: string): string {
  return v === "" ? EMPTY_SENTINEL : v;
}

function fromRadixVal(v: string): string {
  return v === EMPTY_SENTINEL ? "" : v;
}

function extractText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return "";
}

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

/**
 * Radix Select 기반 Portal 공용 Select 컴포넌트
 * - Portal 렌더링으로 모달 내부에서도 드롭다운 목록이 절대 잘리지 않음
 * - 기존 <Select value onChange><option /></Select> 인터페이스 100% 호환
 */
export const Select = forwardRef<HTMLButtonElement, SelectProps>(
  (
    {
      id,
      className,
      wrapperClassName,
      compact = false,
      disabled = false,
      value,
      defaultValue,
      onChange,
      children,
      "aria-label": ariaLabel,
    },
    ref,
  ) => {
    const options = useMemo(() => parseOptions(children), [children]);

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
          value={controlledValue}
          defaultValue={controlledValue === undefined ? initialDefault : undefined}
          disabled={disabled}
          onValueChange={(nextRadixVal) => {
            if (!onChange) return;
            const realVal = fromRadixVal(nextRadixVal);
            const synthetic = {
              target: { value: realVal },
              currentTarget: { value: realVal },
            } as unknown as ChangeEvent<HTMLSelectElement>;
            onChange(synthetic);
          }}
        >
          <SelectPrimitive.Trigger
            ref={ref}
            id={id}
            aria-label={ariaLabel}
            className={cn(
              "flex w-full cursor-pointer items-center justify-between gap-2 whitespace-nowrap rounded-lg border hairline-strong bg-white text-left text-[#111827] outline-none transition hover:border-slate-400 focus-visible:border-[#0F3D75] focus-visible:ring-2 focus-visible:ring-[#0F3D75]/20 disabled:cursor-not-allowed disabled:bg-[#F7F7F4] disabled:text-[#9CA3AF]",
              compact
                ? "h-9 px-3 text-[13px] font-medium"
                : "h-10 px-3.5 text-sm font-medium",
              className,
            )}
          >
            <span className="truncate">
              <SelectPrimitive.Value />
            </span>
            <SelectPrimitive.Icon asChild>
              <ChevronDown
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-[#4B5563]"
              />
            </SelectPrimitive.Icon>
          </SelectPrimitive.Trigger>

          <SelectPrimitive.Portal>
            <SelectPrimitive.Content
              position="popper"
              sideOffset={6}
              collisionPadding={12}
              className="radix-popover-content z-[60] max-h-64 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl border hairline-strong bg-white shadow-xl"
            >
              <SelectPrimitive.Viewport className="p-1">
                {options.map((opt, idx) => (
                  <SelectPrimitive.Item
                    key={`${opt.value}-${idx}`}
                    value={toRadixVal(opt.value)}
                    disabled={opt.disabled}
                    className="relative flex cursor-pointer items-center justify-between gap-2 rounded-lg py-2 pr-8 pl-3 text-[13px] text-[#111827] outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-40 data-[highlighted]:bg-[#ECEBE5] data-[state=checked]:bg-[#0F3D75]/10 data-[state=checked]:font-semibold data-[state=checked]:text-[#0F3D75]"
                  >
                    <SelectPrimitive.ItemText>{opt.label}</SelectPrimitive.ItemText>
                    <SelectPrimitive.ItemIndicator className="absolute right-2.5 inline-flex items-center text-[#0F3D75]">
                      <Check className="h-3.5 w-3.5" />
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
