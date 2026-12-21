"use client";

/**
 * [공용 확인·경고 다이얼로그 (`alertdialog`)]
 * - 역할: 삭제, 배포 취소, 미저장 이탈 확인 등 사용자의 명시적 동의가 필요한 작업을
 *   안전하게 확인받는 공용 확인창입니다.
 * - 연결: `Modal`(`src/components/ui/modal.tsx`)을 래핑하며 스튜디오·검수실·배포실·관리자 화면 전반에서 사용됩니다.
 * - UX/접근성 핵심:
 *   1) `role="alertdialog"` + `aria-describedby`로 스크린리더가 제목과 본문 경고 문구를 즉시 안내합니다.
 *   2) `pendingRef` + `pending` 이중 가드로 비동기 작업 중 더블클릭 중복 제출과 ESC/배경 닫기를 동시에 차단합니다.
 */

import { useId, useRef, useState, type ReactNode } from "react";

import { Modal } from "@/components/ui/modal";

interface ConfirmDialogProps {
  /** 다이얼로그 열림 여부 */
  open: boolean;
  /** 닫기(취소) 콜백 — 비동기 처리(`pending`) 중에는 호출이 차단됩니다. */
  onClose: () => void;
  /** 상단 제목 */
  title: string;
  /** 본문 안내 문구(줄바꿈 문자열 또는 ReactNode 허용) */
  message: ReactNode;
  /** 주 확인 버튼 라벨 (기본값: "확인") */
  confirmLabel?: string;
  /** 선택적 보조 액션 버튼 라벨 (예: "임시저장 후 이동") */
  secondaryLabel?: string;
  /** 취소 버튼 라벨 (기본값: "취소") */
  cancelLabel?: string;
  /** true이면 삭제·취소 등 파괴적 작업임을 알리는 빨간색(#C81E1E) 버튼 적용 */
  danger?: boolean;
  /** 주 확인 액션 핸들러 (동기/비동기 모두 지원) */
  onConfirm: () => void | Promise<void>;
  /** 보조 액션 핸들러 (`secondaryLabel`과 함께 전달 시 버튼 노출) */
  onSecondary?: () => void | Promise<void>;
  /** 닫힌 뒤 초점을 강제 복귀시킬 CSS 선택자(원래 트리거가 DOM에서 사라지는 삭제 시나리오용) */
  returnFocusSelector?: string;
}

/** 비동기 중복 실행 방지와 `alertdialog` 접근성을 내장한 공용 확인 다이얼로그 */
export function ConfirmDialog({
  open,
  onClose,
  title,
  message,
  confirmLabel = "확인",
  secondaryLabel,
  cancelLabel = "취소",
  danger = false,
  onConfirm,
  onSecondary,
  returnFocusSelector,
}: ConfirmDialogProps) {
  // 버튼 비활성화 UI용 state와, React 리렌더 전 초고속 연타를 즉시 막기 위한 동기 Ref를 병행합니다.
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const descId = useId();

  /** 확인/보조 액션을 단일 비행(in-flight)으로 보호하며 실행합니다. */
  const runAction = async (fn: () => void | Promise<void>) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    try {
      await fn();
    } catch {
      // 호출측에서 이미 토스트·오류 상태를 처리하며, 미처리 프로미스 거부(UnhandledRejection)를 방지
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  return (
    <Modal
      open={open}
      // 처리 중에는 onClose와 preventClose를 모두 잠가 중간 이탈로 인한 상태 꼬임을 막습니다.
      onClose={pending ? () => {} : onClose}
      title={title}
      maxWidthClass="max-w-md"
      preventClose={pending}
      returnFocusSelector={returnFocusSelector}
      role="alertdialog"
      ariaDescribedBy={descId}
    >
      <div className="space-y-5">
        <div id={descId} className="whitespace-pre-line text-sm leading-relaxed text-[#475569]">
          {message}
        </div>
        {/* 하단 액션 바: 취소 → [선택적 보조 액션] → 주 확인(일반/위험) */}
        <div className="flex flex-wrap justify-end gap-2 pt-1 text-sm">
          <button
            type="button"
            disabled={pending}
            onClick={onClose}
            className="min-h-11 sm:min-h-10 cursor-pointer rounded-lg border hairline-strong bg-white px-4 font-semibold text-[#111827] hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {cancelLabel}
          </button>
          {secondaryLabel && onSecondary && (
            <button
              type="button"
              disabled={pending}
              onClick={() => void runAction(onSecondary)}
              className="min-h-11 sm:min-h-10 cursor-pointer rounded-lg border border-[#0F3D75] bg-white px-4 font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/5 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {secondaryLabel}
            </button>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={() => void runAction(onConfirm)}
            className={`min-h-11 sm:min-h-10 cursor-pointer rounded-lg px-5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45 ${
              danger
                ? "bg-[#C81E1E] hover:bg-[#A61717]"
                : "bg-[#0F3D75] hover:bg-[#0A2E5C]"
            }`}
          >
            {pending ? "처리 중…" : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
