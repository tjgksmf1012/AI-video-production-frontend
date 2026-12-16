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
  "data-autofocus"?: boolean | string;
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
                    className="relative flex cursor-pointer items-center justify-between gap-2 rounded-lg py-2 pr-8 pl-3 text-[0.8125rem] text-[#111827] outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-45 data-[highlighted]:bg-[#EEF2F6] data-[state=checked]:bg-[#0F3D75]/10 data-[state=checked]:font-semibold data-[state=checked]:text-[#0F3D75]"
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
