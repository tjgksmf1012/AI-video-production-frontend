import type { Metadata } from "next";
import type { ReactNode } from "react";

import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Admission Shorts Studio — 입시 홍보쇼츠 자동 제작 시스템",
  description: "AI기반 입시홍보영상(16:9, 15~30초) 자동 생성·검수·배포 포털",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body className="antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
