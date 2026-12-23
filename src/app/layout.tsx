/**
 * [최상위 루트 레이아웃 (Server Component)]
 * - 역할: 모든 페이지의 HTML 뼈대(`<html lang="ko">`), 로컬 Pretendard 가변 글꼴,
 *   전역 CSS(`globals.css`), SEO 메타데이터, 화면 배율 깜빡임 방지 스크립트,
 *   그리고 클라이언트 상태 컨텍스트(`Providers`)를 한 곳에서 조립합니다.
 * - 연결: 하위 모든 라우트(`/(portal)/*`, `/login`, `/shorts/[id]` 등)를 감싸며,
 *   `Providers`를 통해 `AppStoreProvider` 전역 상태를 공급합니다.
 */
import type { Metadata } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";

import { Providers } from "@/components/providers";
import { PORTAL_META } from "@/lib/config";
import "./globals.css";

/** 외부 CDN 장애·폐쇄망 환경에서도 깨지지 않도록 자체 번들된 Pretendard 가변 웹폰트를 로드합니다. */
const pretendard = localFont({
  src: "./fonts/PretendardVariable.woff2",
  variable: "--font-pretendard",
  weight: "100 900",
  display: "swap",
});

/**
 * OpenGraph/메타 태그 상대 경로의 기준 URL(`metadataBase`)을 안전하게 해석합니다.
 * 환경변수 값이 비어 있거나 잘못된 형식이어도 빌드·렌더링이 중단되지 않도록 기본 도메인으로 폴백합니다.
 */
function resolveMetadataBase(): URL {
  const candidate = (process.env.NEXT_PUBLIC_SITE_URL || PORTAL_META.admissionUrl).trim();
  try {
    return new URL(candidate);
  } catch {
    return new URL("https://ipsi.cnsu.ac.kr");
  }
}

/** 포털 공통 SEO 메타데이터 (하위 페이지의 title은 `template` 규칙으로 자동 결합됩니다.) */
export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: {
    default: "충남도립대학교 — 입시 홍보영상 자동 제작 포털",
    template: "%s | 충남도립대학교 입시 홍보영상 포털",
  },
  description: "충남도립대학교 AI기반 입시홍보영상(16:9·9:16, 10~30초) 자동 생성·검수·보관 포털",
};

/**
 * 첫 페인트 전 `localStorage("cnsu_ui_scale")` 값을 읽어 `<html data-ui-scale="...">`를 즉시 반영하는 인라인 스크립트.
 * React 하이드레이션 이후에 적용하면 글꼴 크기가 잠깐 튀는 FOUC가 발생하므로 `<head>`에서 동기 실행합니다.
 * 허용 값("compact" | "large")만 화이트리스트 검증해 임의 속성 주입을 차단합니다.
 */
const UI_SCALE_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem("cnsu_ui_scale");if(s==="compact"||s==="large"){document.documentElement.setAttribute("data-ui-scale",s);}}catch(e){}})();`;

/** Next.js App Router 최상위 레이아웃 컴포넌트 */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="ko"
      data-scroll-behavior="smooth"
      className={pretendard.variable}
      // 위 UI_SCALE_INIT_SCRIPT가 하이드레이션 전 data-ui-scale 속성을 추가하므로 불일치 경고를 억제합니다.
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: UI_SCALE_INIT_SCRIPT }} />
      </head>
      <body className="antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
