/**
 * [전역 404 Not Found 페이지]
 * - 역할: 존재하지 않는 URL로 접근하거나 `notFound()`가 호출되었을 때
 *   사용자에게 친절한 한국어 안내와 복귀 동선(홈/로그인)을 제공합니다.
 * - 연결: Next.js App Router가 매칭되지 않는 모든 경로에 자동 렌더링하며,
 *   기관 브랜드 일관성을 위해 공용 `CnsuLogo`와 `.surface-panel` 스타일을 사용합니다.
 */
import Link from "next/link";

import { CnsuLogo } from "@/components/ui/cnsu-logo";

/** 404 안내 화면 컴포넌트 (모바일 터치 영역 최소 44px 보장) */
export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F6F8FA] px-4 py-12 text-[#0F172A] sm:px-6 sm:py-16">
      <div className="surface-panel w-full max-w-md space-y-5 p-6 text-center sm:p-9">
        <div className="flex justify-center">
          <CnsuLogo className="h-12 w-12" />
        </div>
        <div className="space-y-2">
          <div className="tnum text-xs font-semibold tracking-wider text-[#0F3D75]">
            404 NOT FOUND
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            페이지를 찾을 수 없습니다
          </h1>
          <p className="text-sm leading-relaxed text-[#475569]">
            입력하신 주소가 잘못되었거나 이동·삭제된 페이지입니다.
            <br />
            홈 화면으로 이동해 원하는 메뉴를 다시 선택해 주세요.
          </p>
        </div>
        {/* 주요 복귀 경로: 포털 홈 및 로그인 화면 */}
        <div className="flex flex-wrap justify-center gap-2.5 pt-1 text-sm">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-lg bg-[#0F3D75] px-5 font-semibold text-white transition hover:bg-[#0A2E5C]"
          >
            홈으로 이동
          </Link>
          <Link
            href="/login"
            className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-lg border hairline-strong bg-white px-5 font-medium text-[#0F172A] transition hover:bg-[#EEF2F6]"
          >
            로그인 화면
          </Link>
        </div>
      </div>
    </main>
  );
}
