/**
 * [Tailwind CSS 클래스 병합 유틸리티]
 * - 역할: 조건부 클래스 조합(`clsx`)과 충돌하는 Tailwind 유틸리티 클래스 우선순위 정리
 *   (`tailwind-merge`, 예: `px-4` 뒤에 `px-6`이 오면 `px-6`만 유지)를 한 번에 처리합니다.
 * - 사용처: `src/components/ui/*` 공용 컴포넌트 및 모든 페이지 컴포넌트의 `className` 합성.
 */
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** 가변 개수의 클래스 조건값들을 안전하게 병합해 단일 className 문자열로 반환합니다. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
