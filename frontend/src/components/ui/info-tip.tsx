"use client";

import { useEffect, useRef, useState } from "react";

interface InfoTipProps {
  text: string;
  align?: "left" | "right";
}

export function InfoTip({ text, align = "left" }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, []);

  const visible = open || hovered;

  return (
    <span
      ref={wrapRef}
      className="relative inline-flex items-center"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        aria-label="상세 안내"
        aria-expanded={visible}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="inline-flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-full border border-slate-900/25 text-[11px] font-bold leading-none text-[#525965] transition hover:border-[#0F3D75] hover:bg-[#0F3D75]/5 hover:text-[#0F3D75] focus:outline-none focus:ring-2 focus:ring-[#0F3D75]/30"
      >
        i
      </button>
      {visible && (
        <span
          role="tooltip"
          className={`absolute top-[calc(100%+8px)] z-50 w-64 rounded-lg bg-[#181B20] px-3.5 py-2.5 text-[13px] font-normal leading-relaxed text-slate-100 shadow-xl ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {text}
        </span>
      )}
    </span>
  );
}
