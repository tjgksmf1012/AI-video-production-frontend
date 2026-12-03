"use client";

import { ArrowUp } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils/cn";

/** 스크롤 280px 이상 내려갔을 때만 등장하는 최상단 이동 버튼 */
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
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-label="맨 위로 이동"
      title="맨 위로"
      className={cn(
        "fixed right-6 z-30 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-[#0F172A] text-white shadow-lg transition hover:bg-[#0F3D75] focus:outline-none focus:ring-2 focus:ring-[#0F3D75]/40",
        offsetBottomClass,
      )}
    >
      <ArrowUp className="h-4 w-4" />
    </button>
  );
}
