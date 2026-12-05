import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "검수실" };

export default function ReviewRequestLayout({ children }: { children: ReactNode }) {
  return children;
}
