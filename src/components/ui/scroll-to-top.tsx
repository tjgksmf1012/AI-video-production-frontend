"use client";

import { ArrowUp } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils/cn";

/** 스크롤 280px 이상 내려갔을 때 데스크톱/태블릿에서만 노출되는 최상단 이동 버튼 (모바일 CTA·액션 버튼 충돌 방지) */
export function ScrollToTopButton({
  offsetBottomClass = "bottom-6",
}: {
  offsetBottomClass?: string;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 280);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      onClick={() => {
        const reduced =
          typeof window !== "undefined" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
      }}
      aria-label="맨 위로 이동"
      title="맨 위로"
      className={cn(
        "fixed right-6 z-30 hidden h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-[#0F172A] text-white shadow-lg transition hover:bg-[#0F3D75] md:flex",
        offsetBottomClass,
      )}
    >
      <ArrowUp className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}
