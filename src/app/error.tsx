"use client";

import Link from "next/link";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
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
          {isDev && error.message && (
            <p className="rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs text-[#475569]">
              {error.message}
            </p>
          )}
          {error.digest && (
            <p className="rounded-lg bg-[#F8FAFC] px-3 py-1.5 font-mono text-[11px] text-[#64748B]">
              오류 코드: {error.digest}
            </p>
          )}
        </div>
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
