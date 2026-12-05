import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "새 영상 만들기" };

export default function NewRequestLayout({ children }: { children: ReactNode }) {
  return children;
}
