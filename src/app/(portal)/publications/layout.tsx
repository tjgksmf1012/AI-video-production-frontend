import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "배포 관리" };

export default function PublicationsLayout({ children }: { children: ReactNode }) {
  return children;
}
