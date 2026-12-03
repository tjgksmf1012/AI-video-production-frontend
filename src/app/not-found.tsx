import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F3F3EF] px-6 py-16 text-[#111418]">
      <div className="surface-panel w-full max-w-md space-y-5 p-9 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#0F3D75] text-base font-bold text-white">
          충
        </div>
        <div className="space-y-2">
          <div className="tnum text-xs font-bold tracking-wider text-[#0F3D75]">404 NOT FOUND</div>
          <h1 className="text-2xl font-bold tracking-tight">페이지를 찾을 수 없습니다</h1>
          <p className="text-sm leading-relaxed text-[#525965]">
            입력하신 주소가 잘못되었거나 이동·삭제된 페이지입니다.
            <br />
            홈 화면이나 제작 현황에서 원하는 메뉴로 이동해 주세요.
          </p>
        </div>
        <div className="flex justify-center gap-2.5 pt-1 text-sm">
          <Link
            href="/"
            className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C]"
          >
            홈으로 이동
          </Link>
          <Link
            href="/requests"
            className="inline-flex h-10 items-center rounded-lg border hairline-strong bg-white px-5 font-semibold text-[#111418] hover:bg-[#FAF9F7]"
          >
            제작 현황
          </Link>
        </div>
      </div>
    </div>
  );
}
