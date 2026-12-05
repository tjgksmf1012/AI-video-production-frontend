import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "시스템 설정" };

export default function AdminSettingsLayout({ children }: { children: ReactNode }) {
  return children;
}
