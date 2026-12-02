"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface InfoTipProps {
  text: string;
  align?: "left" | "right";
}

/**
 * 클릭·호버 충돌 없이 ESC/재클릭으로 즉시 닫히고,
 * 뷰포트 여백에 따라 위/아래 자동 배치되는 접근성 InfoTip
 */
export function InfoTip({ text, align = "left" }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [suppressed, setSuppressed] = useState(false);
  const [placement, setPlacement] = useState<"bottom" | "top">("bottom");
  const wrapRef = useRef<HTMLSpanElement>(null);

  const visible = open || (hovered && !suppressed);

  const computePlacement = useCallback(() => {
    if (!wrapRef.current || typeof window === "undefined") return;
    const rect = wrapRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    setPlacement(spaceBelow < 150 && rect.top > 150 ? "top" : "bottom");
  }, []);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setHovered(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        setHovered(false);
        setSuppressed(true);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, []);

  return (
    <span
      ref={wrapRef}
      className="relative inline-flex items-center"
      onMouseEnter={() => {
        computePlacement();
        setSuppressed(false);
        setHovered(true);
      }}
      onMouseLeave={() => {
        setHovered(false);
        setSuppressed(false);
      }}
    >
      <button
        type="button"
        aria-label="상세 안내"
        aria-expanded={visible}
        onClick={(e) => {
          e.stopPropagation();
          computePlacement();
          if (visible) {
            setOpen(false);
            setHovered(false);
            setSuppressed(true);
          } else {
            setSuppressed(false);
            setOpen(true);
          }
        }}
        className="inline-flex h-[18px] w-[18px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-slate-900/25 text-[11px] font-bold leading-none text-[#525965] transition hover:border-[#0F3D75] hover:bg-[#0F3D75]/5 hover:text-[#0F3D75] focus:outline-none focus:ring-2 focus:ring-[#0F3D75]/30"
      >
        i
      </button>
      {visible && (
        <span
          role="tooltip"
          className={`break-keep absolute z-50 w-64 max-w-[82vw] rounded-lg bg-[#181B20] px-3.5 py-2.5 text-[13px] font-normal leading-relaxed text-slate-100 shadow-xl ${
            placement === "top" ? "bottom-[calc(100%+8px)]" : "top-[calc(100%+8px)]"
          } ${align === "right" ? "right-0" : "left-0"}`}
        >
          {text}
        </span>
      )}
    </span>
  );
}
