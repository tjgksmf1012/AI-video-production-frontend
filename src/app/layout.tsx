import type { Metadata } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";

import { Providers } from "@/components/providers";
import { PORTAL_META } from "@/lib/config";
import "./globals.css";

const pretendard = localFont({
  src: "./fonts/PretendardVariable.woff2",
  variable: "--font-pretendard",
  weight: "100 900",
  display: "swap",
});

function resolveMetadataBase(): URL {
  const candidate = (process.env.NEXT_PUBLIC_SITE_URL || PORTAL_META.admissionUrl).trim();
  try {
    return new URL(candidate);
  } catch {
    return new URL("https://ipsi.cnsu.ac.kr");
  }
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: {
    default: "충남도립대학교 — 입시 홍보영상 자동 제작 포털",
    template: "%s | 충남도립대학교 입시 홍보영상 포털",
  },
  description: "충남도립대학교 AI기반 입시홍보영상(16:9·9:16, 15~30초) 자동 생성·검수·배포 포털",
};

const UI_SCALE_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem("cnsu_ui_scale");if(s==="compact"||s==="large"){document.documentElement.setAttribute("data-ui-scale",s);}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="ko"
      data-scroll-behavior="smooth"
      className={pretendard.variable}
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
