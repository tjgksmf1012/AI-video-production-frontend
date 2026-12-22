"use client";

/**
 * [상세 도움말 팝오버 아이콘 (i)]
 * - 역할: 포털 곳곳의 설정 항목·지표·정책 라벨 옆에 배치되어, 클릭/키보드로
 *   간결한 설명 말풍선을 띄우는 공용 도움말 컴포넌트입니다.
 * - 사용처: 스튜디오 설정 옵션, 관리자 권한·예산 정책표, 대시보드 KPI 카드 등.
 * - 접근성/UX 핵심:
 *   1) 모달 내부에서 InfoTip을 연 상태로 ESC를 눌렀을 때 상위 모달까지 같이 닫히지 않도록
 *      캡처 단계에서 최상위 레이어 여부를 검사해 이벤트 전파를 차단합니다.
 *   2) 모바일에서는 `before:-inset-2.5` 가상 요소로 시각 크기는 24px로 유지하되 실제 터치 영역을 44px로 확장합니다.
 */

import * as PopoverPrimitive from "@radix-ui/react-popover";
import { useEffect, useRef, useState } from "react";

interface InfoTipProps {
  /** 팝오버 본문에 표시할 도움말 문구 */
  text: string;
  /** 스크린리더가 항목별 도움말 버튼을 구분하기 위한 항목명 (예: "월 예산 상한") */
  label?: string;
  /** 트리거 기준 팝오버 가로 정렬 (기본값: "left") */
  align?: "left" | "right";
  /** 트리거 기준 팝오버 노출 방향 (기본값: "top") */
  side?: "top" | "bottom";
}

/**
 * Radix Popover 기반 KWCAG 2.2 준수 상세 안내(i) 컴포넌트
 * - 고유 label 지원으로 스크린리더에서 항목별 도움말을 명확히 구분
 * - 데스크톱/모바일 모두 ESC 1회로 즉시 닫힘(최상위 레이어만 닫고 상위 모달 전파 차단) 및 3:1 이상 비텍스트 대비(#64748B) 보장
 */
export function InfoTip({ text, label, align = "left", side = "top" }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement | null>(null);

  // 모달 위에 InfoTip이 중첩 열렸을 때 ESC 키가 상위 Dialog로 전파되어 모달까지 닫히는 현상을 방지합니다.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
      const topDialog = dialogs.length > 0 ? dialogs[dialogs.length - 1] : null;
      if (contentRef.current && topDialog === contentRef.current) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        {/* 카드·행 클릭 핸들러 내부에 배치될 수 있으므로 stopPropagation으로 부모 클릭과 분리합니다. */}
        <button
          type="button"
          aria-label={label ? `${label} 상세 안내 보기` : "상세 안내 보기"}
          onClick={(e) => e.stopPropagation()}
          className="group/tip relative inline-flex h-[24px] w-[24px] min-h-[24px] min-w-[24px] shrink-0 cursor-pointer items-center justify-center rounded-full text-[#475569] transition before:absolute before:-inset-2.5 before:content-[''] [@media(pointer:fine)]:before:inset-0 hover:bg-[#0F3D75]/10 hover:text-[#0F3D75] data-[state=open]:bg-[#0F3D75]/12 data-[state=open]:text-[#0F3D75]"
        >
          <span
            aria-hidden="true"
            className="flex h-[18px] w-[18px] items-center justify-center rounded-full border border-[#64748B] text-[0.6875rem] font-semibold leading-none transition group-hover/tip:border-[#0F3D75] group-data-[state=open]/tip:border-[#0F3D75] group-data-[state=open]/tip:bg-[#0F3D75] group-data-[state=open]/tip:text-white"
          >
            i
          </span>
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        {/* z-[70]: 공용 모달(z-50) 및 Select(z-[60])보다 위에 표시되도록 레이어 우선순위 부여 */}
        <PopoverPrimitive.Content
          ref={contentRef}
          aria-label={label ? `${label} 안내` : "상세 안내"}
          data-surface="dark"
          side={side}
          align={align === "right" ? "end" : "start"}
          sideOffset={8}
          collisionPadding={12}
          onEscapeKeyDown={(e) => {
            e.stopPropagation();
            setOpen(false);
          }}
          onClick={(e) => e.stopPropagation()}
          className="radix-popover-content break-keep z-[70] w-68 max-w-[85vw] rounded-xl bg-[#181B20] px-3.5 py-2.5 text-[0.8125rem] font-normal leading-relaxed text-slate-100 shadow-xl outline-none focus-visible:outline-2 focus-visible:outline-[#93C5FD] focus-visible:outline-offset-2"
        >
          {text}
          <PopoverPrimitive.Arrow className="fill-[#181B20]" width={10} height={5} />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
