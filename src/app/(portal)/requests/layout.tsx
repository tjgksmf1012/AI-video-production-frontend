import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "제작 현황" };

export default function RequestsLayout({ children }: { children: ReactNode }) {
  return children;
}
