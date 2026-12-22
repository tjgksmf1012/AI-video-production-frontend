"use client";

/**
 * [라우트 에러 바운더리]
 * - 역할: Next.js App Router 하위 페이지 렌더링 중 발생한 런타임 예외를 포착해
 *   전체 화면이 하얗게 깨지지 않도록 복구 화면을 제공합니다.
 * - 연결: RootLayout(`layout.tsx`)과 전역 스타일(`globals.css`) 내부에서 렌더링되므로
 *   Tailwind/포털 공통 카드(`.surface-panel`) 클래스를 그대로 사용할 수 있습니다.
 * - 보안: 운영 환경(production)에서는 내부 스택/메시지 노출을 막고 Next.js가 발급한
 *   `error.digest`(서버 로그 추적 코드)만 표시합니다.
 */

import Link from "next/link";

/**
 * 개별 라우트 세그먼트 예외 복구 화면.
 * - `reset()`: 오류가 발생한 세그먼트만 다시 렌더링을 시도합니다.
 * - 홈 이동 링크: 복구가 반복 실패할 때 안전 경로(`/`)로 탈출할 수 있는 수단을 제공합니다.
 */
export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // 개발 환경에서만 원문 에러 메시지를 화면에 노출해 디버깅을 돕고, 운영 환경에서는 정보 유출을 방지합니다.
  const isDev = process.env.NODE_ENV !== "production";
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F6F8FA] px-6 py-16 text-[#0F172A]">
      <div className="surface-panel w-full max-w-md space-y-5 p-9 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#C81E1E]/10 text-base font-bold text-[#C81E1E]">
          !
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-bold tracking-tight">일시적인 오류가 발생했습니다</h1>
          <p className="text-sm leading-relaxed text-[#475569]">
            페이지를 불러오는 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.
          </p>
          {/* 개발 모드 전용 상세 오류 메시지 */}
          {isDev && error.message && (
            <p className="rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs text-[#475569]">
              {error.message}
            </p>
          )}
          {/* 서버 컴포넌트 예외 추적용 Next.js digest 식별자 */}
          {error.digest && (
            <p className="rounded-lg bg-[#F8FAFC] px-3 py-1.5 font-mono text-[0.6875rem] text-[#64748B]">
              오류 코드: {error.digest}
            </p>
          )}
        </div>
        {/* 복구 액션: 현재 세그먼트 재시도 또는 포털 홈 이동 */}
        <div className="flex flex-wrap justify-center gap-2.5 pt-1 text-sm">
          <button
            type="button"
            onClick={() => reset()}
            className="min-h-11 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] sm:h-10 sm:min-h-0"
          >
            다시 시도
          </button>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center rounded-lg border hairline-strong bg-white px-5 font-semibold text-[#0F172A] hover:bg-[#F8FAFC] sm:h-10 sm:min-h-0"
          >
            홈으로 이동
          </Link>
        </div>
      </div>
    </div>
  );
}
