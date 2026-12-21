/**
 * @file S08 시스템 설정(`/admin/settings`) 세그먼트 레이아웃.
 *
 * - 하위 `page.tsx`가 `"use client"` 클라이언트 컴포넌트이므로, 브라우저 탭 `<title>` 등
 *   정적 `metadata`를 선언하기 위해 서버 컴포넌트 레이아웃으로 분리해 두었다.
 * - 상위 `(portal)/layout.tsx`의 공통 포털 셸(사이드바·헤더·인증 가드) 안에 중첩되며,
 *   추가 마크업 없이 `page.tsx`(4탭 관리자 설정 콘솔)를 그대로 통과시킨다.
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";

/** 브라우저 탭 제목: 상위 포털 템플릿과 결합되어 "시스템 설정 | ..." 형태로 표시된다. */
export const metadata: Metadata = { title: "시스템 설정" };

/** S08 시스템 설정 경로의 단순 패스스루(pass-through) 레이아웃. */
export default function AdminSettingsLayout({ children }: { children: ReactNode }) {
  return children;
}
