/**
 * PostCSS 빌드 파이프라인 설정 파일
 *
 * 역할:
 * - Next.js 스타일 번들링 시 `src/app/globals.css`의 Tailwind CSS v4 지시어(`@import "tailwindcss"`,
 *   커스텀 테마 토큰 등)를 최종 브라우저 호환 CSS로 컴파일합니다.
 */
const config = {
  plugins: {
    // Tailwind CSS v4 전용 PostCSS 플러그인
    "@tailwindcss/postcss": {},
  },
};

export default config;
