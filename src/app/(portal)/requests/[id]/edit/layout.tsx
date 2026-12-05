import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "영상 요청 수정" };

export default function EditRequestLayout({ children }: { children: ReactNode }) {
  return children;
}
