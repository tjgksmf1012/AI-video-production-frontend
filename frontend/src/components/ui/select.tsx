"use client";

import { Check, ChevronDown } from "lucide-react";
import {
  Children,
  forwardRef,
  isValidElement,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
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
    if (!isValidElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>(child)) {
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
 * 모든 브라우저·OS에서 동일한 40px/36px 높이, 수직 중앙 정렬, 단일 화살표를 보장하는
 * 접근성 공용 Select 컴포넌트 (role="combobox" + listbox + 키보드 탐색)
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
    const listboxId = useId();
    const wrapRef = useRef<HTMLDivElement>(null);
    const options = useMemo(() => parseOptions(children), [children]);

    const isControlled = value !== undefined;
    const [internalValue, setInternalValue] = useState<string>(
      defaultValue !== undefined ? String(defaultValue) : (options[0]?.value ?? ""),
    );
    const currentValue = isControlled ? String(value) : internalValue;

    const [open, setOpen] = useState(false);
    const [openUpward, setOpenUpward] = useState(false);
    const [highlightIdx, setHighlightIdx] = useState(0);

    const selectedOption =
      options.find((o) => o.value === currentValue) ?? options[0] ?? { value: "", label: "" };

    useEffect(() => {
      if (!open) return;
      const onOutside = (e: MouseEvent) => {
        if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
          setOpen(false);
        }
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          setOpen(false);
        }
      };
      document.addEventListener("mousedown", onOutside);
      document.addEventListener("keydown", onKey);
      return () => {
        document.removeEventListener("mousedown", onOutside);
        document.removeEventListener("keydown", onKey);
      };
    }, [open]);

    const commitValue = (nextVal: string) => {
      if (!isControlled) setInternalValue(nextVal);
      if (onChange) {
        const synthetic = {
          target: { value: nextVal },
          currentTarget: { value: nextVal },
        } as unknown as ChangeEvent<HTMLSelectElement>;
        onChange(synthetic);
      }
      setOpen(false);
    };

    const toggleOpen = () => {
      if (disabled) return;
      if (!open && wrapRef.current && typeof window !== "undefined") {
        const rect = wrapRef.current.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        setOpenUpward(spaceBelow < 220 && rect.top > 220);
        const curIdx = Math.max(
          0,
          options.findIndex((o) => o.value === currentValue),
        );
        setHighlightIdx(curIdx);
      }
      setOpen((v) => !v);
    };

    return (
      <div ref={wrapRef} className={cn("relative inline-block", wrapperClassName)}>
        <button
          ref={ref}
          id={id}
          type="button"
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={listboxId}
          disabled={disabled}
          onClick={toggleOpen}
          onKeyDown={(e) => {
            if (disabled) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              if (!open) {
                toggleOpen();
              } else {
                setHighlightIdx((i) => (options.length ? (i + 1) % options.length : 0));
              }
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              if (!open) {
                toggleOpen();
              } else {
                setHighlightIdx((i) =>
                  options.length ? (i - 1 + options.length) % options.length : 0,
                );
              }
            } else if (e.key === "Enter" || e.key === " ") {
              if (open && options[highlightIdx] && !options[highlightIdx].disabled) {
                e.preventDefault();
                commitValue(options[highlightIdx].value);
              }
            }
          }}
          className={cn(
            "flex w-full cursor-pointer items-center justify-between gap-2 whitespace-nowrap rounded-lg border hairline-strong bg-white text-left text-[#111418] outline-none transition hover:border-slate-400 focus:border-[#0F3D75] focus:ring-2 focus:ring-[#0F3D75]/15 disabled:cursor-not-allowed disabled:bg-[#F7F7F4] disabled:text-[#9CA3AF]",
            compact
              ? "h-9 px-3 text-[13px] font-medium"
              : "h-10 px-3.5 text-sm font-medium",
            className,
          )}
        >
          <span className="truncate">{selectedOption.label}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "h-4 w-4 shrink-0 text-[#525965] transition-transform duration-150",
              open && "rotate-180",
            )}
          />
        </button>

        {open && (
          <ul
            id={listboxId}
            role="listbox"
            className={cn(
              "absolute left-0 z-50 max-h-60 min-w-full overflow-y-auto rounded-xl border hairline-strong bg-white p-1 shadow-xl",
              openUpward ? "bottom-[calc(100%+6px)]" : "top-[calc(100%+6px)]",
            )}
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === currentValue;
              const isHighlighted = idx === highlightIdx;
              return (
                <li key={`${opt.value}-${idx}`} role="presentation">
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onClick={() => {
                      if (!opt.disabled) commitValue(opt.value);
                    }}
                    className={cn(
                      "flex w-full cursor-pointer items-center justify-between gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-[13px] transition disabled:cursor-not-allowed disabled:opacity-40",
                      isSelected
                        ? "bg-[#0F3D75]/10 font-semibold text-[#0F3D75]"
                        : isHighlighted
                          ? "bg-[#ECEBE5] text-[#111418]"
                          : "text-[#111418] hover:bg-[#FAF9F7]",
                    )}
                  >
                    <span className="truncate">{opt.label}</span>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#0F3D75]" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  },
);

Select.displayName = "Select";
