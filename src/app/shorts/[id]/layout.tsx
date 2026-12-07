import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "충남도립대학교 입시 홍보영상",
  description: "충남도립대학교 AI 기반 입시 홍보영상 공식 공개 뷰어 (2026 AI 기본법 준수)",
};

export default function PublicShortsLayout({ children }: { children: ReactNode }) {
  return children;
}
