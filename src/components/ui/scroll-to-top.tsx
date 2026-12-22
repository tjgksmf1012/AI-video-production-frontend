"use client";

/**
 * [최상단 이동 플로팅 버튼]
 * - 역할: 리스트가 긴 페이지(홈·제작 현황·관리자 설정 등)에서 일정 거리(280px) 이상
 *   스크롤했을 때 우하단에 나타나 한 번의 클릭으로 문서 맨 위로 복귀시켜 줍니다.
 * - UX/접근성:
 *   1) 모바일(`md` 미만)에서는 하단 고정 CTA 버튼과 겹치지 않도록 숨깁니다(`hidden md:flex`).
 *   2) `{ passive: true }` 스크롤 리스너로 스크롤 성능을 유지하고,
 *      OS의 움직임 저감(`prefers-reduced-motion: reduce`) 설정 시 즉시 이동(`behavior: "auto"`)으로 전환합니다.
 */

import { ArrowUp } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils/cn";

/** 스크롤 280px 이상 내려갔을 때 데스크톱/태블릿에서만 노출되는 최상단 이동 버튼 (모바일 CTA·액션 버튼 충돌 방지) */
export function ScrollToTopButton({
  /** 페이지 하단 고정 바가 있을 때 겹침을 피하기 위한 Tailwind `bottom-*` 오프셋 클래스 */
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
        // KWCAG 2.2 움직임 저감 설정 존중: 부드러운 스크롤 애니메이션이 어지러움을 유발하는 사용자는 즉시 이동
        const reduced =
          typeof window !== "undefined" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
      }}
      aria-label="맨 위로 이동"
      title="맨 위로"
      className={cn(
        "fixed right-6 z-30 hidden h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-[#0F172A] text-white shadow-lg transition hover:bg-[#0F3D75] md:flex [@media(orientation:landscape)_and_(max-height:500px)]:hidden",
        offsetBottomClass,
      )}
    >
      <ArrowUp className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}
