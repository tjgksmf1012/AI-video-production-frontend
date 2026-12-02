"use client";

import { ArrowUp } from "lucide-react";
import { useEffect, useState } from "react";

/** 스크롤 240px 이상 내려갔을 때만 부드럽게 등장하는 최상단 이동 버튼 */
export function ScrollToTopButton() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 240);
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
      className="fixed right-6 bottom-6 z-40 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-[#111315] text-white shadow-lg transition hover:bg-[#0F3D75] focus:outline-none focus:ring-2 focus:ring-[#0F3D75]/40"
    >
      <ArrowUp className="h-4 w-4" />
    </button>
  );
}
