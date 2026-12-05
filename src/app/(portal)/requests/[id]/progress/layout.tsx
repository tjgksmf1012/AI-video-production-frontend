import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "제작 진행 현황" };

export default function ProgressRequestLayout({ children }: { children: ReactNode }) {
  return children;
}
