"use client";

/**
 * [KWCAG 2.2 준수 포커스-트랩 공용 모달]
 * - 역할: Radix Dialog Primitive 위에 초기 초점 탐색, 닫힘 시 안전한 초점 복귀,
 *   중첩 다이얼로그 보호, 비동기 처리 중 닫기 잠금(`preventClose`)을 통합한 포털 표준 모달입니다.
 * - 연결: `ConfirmDialog` 및 각 페이지(스튜디오·검수실·배포실·관리자)의 모든 팝업/상세 모달 기반입니다.
 * - 핵심 접근성 설계:
 *   1) 열릴 때 닫기(X) 버튼 대신 본문 안의 `data-autofocus` 요소 또는 첫 입력 컨트롤로 초점을 이동합니다.
 *   2) 닫힐 때 원래 트리거(`openerRef`) → `returnFocusSelector` → `#main-content` 3단계 폴백으로
 *      초점이 `document.body`로 유실되는 현상을 차단합니다.
 */

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

// ==========================================================================
// 1. Props 타입 & 초기 초점 탐색 유틸리티
// ==========================================================================
interface ModalProps {
  /** 모달 열림 여부 */
  open: boolean;
  /** 닫기 콜백 (`preventClose`가 true이면 호출되지 않음) */
  onClose: () => void;
  /** 모달 제목 (`hideHeader=true`일 때도 스크린리더용 `sr-only`로 유지됨) */
  title: string;
  /** 제목 하단 보조 설명 문구 */
  description?: string;
  children: ReactNode;
  /** 최대 너비 Tailwind 클래스 (기본값: `max-w-md`) */
  maxWidthClass?: string;
  /** true이면 헤더와 본문 기본 패딩을 숨겨 커스텀 풀블리드 모달 구성 가능 */
  hideHeader?: boolean;
  /** true이면 X 버튼·ESC 키·바깥 클릭 닫기를 모두 차단 (저장/생성 중 보호용) */
  preventClose?: boolean;
  /** 원래 트리거 요소가 DOM에서 제거됐을 때 대신 초점을 보낼 CSS 선택자 */
  returnFocusSelector?: string;
  /** 일반 대화상자("dialog") 또는 중요 확인/경고("alertdialog") */
  role?: "dialog" | "alertdialog";
  /** 외부 본문 설명 요소 ID (`aria-describedby` 명시 연결용) */
  ariaDescribedBy?: string;
}

const AUTOFOCUS_SELECTOR = '[data-autofocus]:not([disabled])';
const INPUT_FOCUS_SELECTOR =
  'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), [role="combobox"]:not([disabled]), button:not([disabled])';

/** 요소가 실제로 화면에 보이고(렌더 박스 존재) 숨김 스타일이 아닌지 판별합니다. */
function isVisibleFocusable(el: HTMLElement): boolean {
  if (el.getClientRects().length === 0) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none";
}

/**
 * 모달 본문(`bodyRef`)에서 최초 초점을 받을 최적의 요소를 찾습니다.
 * `data-autofocus` 지정 요소를 최우선으로 하고, 없으면 첫 번째 가시 입력/버튼 컨트롤을 선택합니다.
 */
function findInitialFocusTarget(container: HTMLElement | null): HTMLElement | null {
  if (!container) return null;
  const autoTargets = container.querySelectorAll<HTMLElement>(AUTOFOCUS_SELECTOR);
  for (const el of autoTargets) {
    if (isVisibleFocusable(el)) return el;
  }
  const fallbackTargets = container.querySelectorAll<HTMLElement>(INPUT_FOCUS_SELECTOR);
  for (const el of fallbackTargets) {
    if (isVisibleFocusable(el)) return el;
  }
  return null;
}

// ==========================================================================
// 2. Modal 컴포넌트 본체
// ==========================================================================
/**
 * Radix Dialog 기반 KWCAG 2.2 준수 공용 모달
 * - 타이핑 중 리렌더링 시 포커스 탈취 0건
 * - ESC·닫기 시 원래 트리거(또는 returnFocusSelector)로 초점 복귀 단일 경로 보장
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  maxWidthClass = "max-w-md",
  hideHeader = false,
  preventClose = false,
  returnFocusSelector,
  role,
  ariaDescribedBy,
}: ModalProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  // 모달이 열리기 직전 포커스를 갖고 있던 호출 트리거(버튼 등)를 기억해 닫힐 때 복귀시킵니다.
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open && typeof document !== "undefined") {
      const active = document.activeElement;
      if (
        !openerRef.current &&
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== document.documentElement &&
        !contentRef.current?.contains(active) &&
        !bodyRef.current?.contains(active)
      ) {
        openerRef.current = active;
      }
    }
  }, [open]);

  /** 닫힘 후 초점을 되돌려줄 대상이 아직 DOM에 연결되어 있고 비활성화/숨김 상태가 아닌지 확인합니다. */
  const isUsableReturnTarget = (el: HTMLElement | null): el is HTMLElement =>
    Boolean(
      el &&
        el.isConnected &&
        el !== document.body &&
        el !== document.documentElement &&
        !el.hasAttribute("disabled") &&
        el.getAttribute("aria-disabled") !== "true" &&
        isVisibleFocusable(el),
    );

  /**
   * 3단계 초점 복귀 대상 결정:
   * 1) 원래 트리거(`openerRef`) → 2) 호출부가 지정한 `returnFocusSelector` → 3) 본문 랜드마크(`#main-content`)
   */
  const resolveReturnFocusTarget = (): HTMLElement | null => {
    const saved = openerRef.current;
    if (isUsableReturnTarget(saved)) {
      return saved;
    }
    if (returnFocusSelector) {
      const explicit = document.querySelector<HTMLElement>(returnFocusSelector);
      if (isUsableReturnTarget(explicit)) {
        return explicit;
      }
    }
    const main = document.getElementById("main-content");
    if (main instanceof HTMLElement && isVisibleFocusable(main)) {
      return main;
    }
    return null;
  };

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !preventClose) {
          onClose();
        }
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="radix-overlay fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px]" />
        <DialogPrimitive.Content
          ref={contentRef}
          role={role ?? "dialog"}
          aria-describedby={ariaDescribedBy}
          onOpenAutoFocus={(e) => {
            // useEffect보다 onOpenAutoFocus가 먼저 실행되는 케이스를 보완해 openerRef를 한 번 더 안전 캡처합니다.
            if (
              !openerRef.current &&
              document.activeElement instanceof HTMLElement &&
              document.activeElement !== document.body &&
              !contentRef.current?.contains(document.activeElement)
            ) {
              openerRef.current = document.activeElement;
            }
            const firstInBody = findInitialFocusTarget(bodyRef.current);
            if (firstInBody) {
              // Radix 기본값(헤더 X 버튼 초점) 대신 본문 내 첫 입력/지정 요소로 바로 포커스를 이동합니다.
              e.preventDefault();
              firstInBody.focus();
            }
          }}
          onCloseAutoFocus={(e) => {
            const target = resolveReturnFocusTarget();
            openerRef.current = null;
            if (target) {
              e.preventDefault();
              const restore = () => {
                if (!target.isConnected) return;
                // 다른 상위 모달이 아직 열려 있다면 그 모달 밖으로 포커스를 빼지 않도록 보호합니다.
                const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
                const topDialog = dialogs.length > 0 ? dialogs[dialogs.length - 1] : null;
                if (!topDialog || topDialog.contains(target)) {
                  target.focus({ preventScroll: true });
                }
              };
              // Portal 언마운트·inert 해제 타이밍과 브라우저 레이아웃 반영 사이 포커스가 body로 떨어지는 현상을
              // microtask + 다음 애니메이션 프레임 2중 복구로 확실하게 막습니다.
              queueMicrotask(restore);
              window.requestAnimationFrame(() => {
                if (
                  document.activeElement === document.body ||
                  document.activeElement === document.documentElement
                ) {
                  restore();
                }
              });
            }
          }}
          onInteractOutside={(e) => {
            if (preventClose) e.preventDefault();
          }}
          onEscapeKeyDown={(e) => {
            if (preventClose) e.preventDefault();
          }}
          className={cn(
            "radix-dialog-content fixed inset-0 z-50 m-auto flex h-fit max-h-[90dvh] w-[calc(100vw-2rem)] flex-col rounded-2xl border hairline bg-white shadow-2xl outline-none",
            maxWidthClass,
          )}
        >
          {/* 헤더 영역: hideHeader=true여도 Radix/ARIA 규약 충족을 위해 sr-only 제목·설명은 항상 유지 */}
          {hideHeader ? (
            <>
              <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
              {description && (
                <DialogPrimitive.Description className="sr-only">
                  {description}
                </DialogPrimitive.Description>
              )}
            </>
          ) : (
            <div className="flex shrink-0 items-start justify-between gap-4 border-b hairline px-6 py-4 [@media(orientation:landscape)_and_(max-height:500px)]:px-4 [@media(orientation:landscape)_and_(max-height:500px)]:py-2.5">
              <div>
                <DialogPrimitive.Title className="text-lg font-bold tracking-tight text-[#111827]">
                  {title}
                </DialogPrimitive.Title>
                {description && (
                  <DialogPrimitive.Description className="mt-1 text-[0.8125rem] text-[#475569]">
                    {description}
                  </DialogPrimitive.Description>
                )}
              </div>
              {!preventClose && (
                <DialogPrimitive.Close
                  aria-label="창 닫기"
                  className="flex h-[44px] w-[44px] min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#475569] transition hover:bg-[#EEF2F6] hover:text-[#0F172A] lg:h-9 lg:w-9 lg:min-h-0 lg:min-w-0"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </DialogPrimitive.Close>
              )}
            </div>
          )}

          {/* 스크롤 가능한 모달 본문 컨테이너 (`bodyRef`가 초기 초점 탐색 범위로 사용됨) */}
          <div
            ref={bodyRef}
            className={cn(
              "overflow-y-auto",
              hideHeader
                ? ""
                : "p-6 [@media(orientation:landscape)_and_(max-height:500px)]:p-4",
            )}
          >
            {children}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
