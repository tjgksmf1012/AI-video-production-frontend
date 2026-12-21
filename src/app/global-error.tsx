"use client";

/**
 * [최상위 전역 에러 바운더리]
 * - 역할: 일반 `error.tsx`가 잡지 못하는 `RootLayout`(`layout.tsx`) 및 `Providers`
 *   초기화 단계의 치명적 예외까지 포착하는 최후 방어선입니다 (v2.25).
 * - 주의사항:
 *   1) Next.js App Router 규약상 루트 레이아웃이 대체되므로 자체 `<html><body>`를 반드시 렌더링해야 합니다.
 *   2) `globals.css`/Tailwind가 로드되지 않은 상태일 수 있으므로 외부 CSS 의존 없이 인라인 스타일만으로 구성합니다.
 *   3) 운영 환경에서는 내부 에러 메시지 노출을 차단하고 `error.digest` 코드만 표시합니다.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // 개발 환경에서만 원문 에러 메시지를 표시해 운영 환경 정보 유출을 방지합니다.
  const isDev = process.env.NODE_ENV !== "production";
  return (
    <html lang="ko">
      <body
        style={{
          margin: 0,
          boxSizing: "border-box",
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#F6F8FA",
          color: "#0F172A",
          fontFamily: "'Pretendard', -apple-system, BlinkMacSystemFont, 'Malgun Gothic', sans-serif",
          padding: "24px",
        }}
      >
        {/* 중앙 오류 안내 카드 (외부 CSS 실패 대비 인라인 스타일 사용) */}
        <div
          style={{
            boxSizing: "border-box",
            width: "100%",
            maxWidth: "420px",
            backgroundColor: "#FFFFFF",
            border: "1px solid #E2E8F0",
            borderRadius: "16px",
            padding: "32px 24px",
            textAlign: "center",
            boxShadow: "0 4px 20px rgba(15, 23, 42, 0.06)",
          }}
        >
          <div
            style={{
              width: "48px",
              height: "48px",
              margin: "0 auto 16px",
              borderRadius: "12px",
              backgroundColor: "rgba(200, 30, 30, 0.1)",
              color: "#C81E1E",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "20px",
              fontWeight: 700,
            }}
          >
            !
          </div>
          <h1 style={{ margin: "0 0 8px", fontSize: "20px", fontWeight: 700 }}>
            일시적인 오류가 발생했습니다
          </h1>
          <p style={{ margin: "0 0 16px", fontSize: "14px", lineHeight: 1.6, color: "#475569" }}>
            포털 화면을 불러오는 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.
          </p>
          {/* 개발 환경 전용 에러 메시지 및 서버 로그 추적용 digest 코드 */}
          {isDev && error.message && (
            <p
              style={{
                margin: "0 0 12px",
                padding: "8px 12px",
                borderRadius: "8px",
                backgroundColor: "#F8FAFC",
                fontSize: "12px",
                color: "#475569",
                wordBreak: "break-word",
              }}
            >
              {error.message}
            </p>
          )}
          {error.digest && (
            <p
              style={{
                margin: "0 0 16px",
                padding: "6px 10px",
                borderRadius: "8px",
                backgroundColor: "#F8FAFC",
                fontSize: "11px",
                fontFamily: "monospace",
                color: "#64748B",
              }}
            >
              오류 코드: {error.digest}
            </p>
          )}
          {/* 복구 액션: 세그먼트 재시도 또는 전체 페이지 새로고침 홈 이동 */}
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "10px" }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                height: "44px",
                padding: "0 20px",
                borderRadius: "8px",
                border: "none",
                backgroundColor: "#0F3D75",
                color: "#FFFFFF",
                fontSize: "14px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              다시 시도
            </button>
            {/* 루트 레이아웃 복구 시 전체 문서를 새로 로드해야 하므로 의도적으로 네이티브 <a> 이동 사용 */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                height: "44px",
                padding: "0 20px",
                borderRadius: "8px",
                border: "1px solid #CBD5E1",
                backgroundColor: "#FFFFFF",
                color: "#0F172A",
                fontSize: "14px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              홈으로 이동
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
