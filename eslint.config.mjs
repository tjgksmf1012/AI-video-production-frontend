/**
 * ESLint 9 Flat Config 정적 분석 설정 파일
 *
 * 역할:
 * - `npm run lint` 실행 시 프론트엔드 소스(`src/**`)의 React/Next.js/TypeScript 코드 품질과
 *   웹 성능·접근성 규칙을 검사합니다.
 * - Next.js 공식 Core Web Vitals 프리셋과 TypeScript ESLint 프리셋을 조합합니다.
 */
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  // Next.js 권장 규칙 + React Hooks / Core Web Vitals(이미지·링크·스크립트 최적화) 규칙
  ...nextVitals,
  // TypeScript 정적 타입 및 문법 안전성 규칙
  ...nextTs,
  // 빌드 산출물 및 Next.js 자동 생성 타입 선언 파일은 린트 대상에서 제외
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);
