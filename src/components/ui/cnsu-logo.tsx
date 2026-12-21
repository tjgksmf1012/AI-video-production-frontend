/**
 * [충남도립대학교(CNSU) 기관 심볼 로고]
 * - 역할: 외부 이미지 파일 의존 없이 인라인 SVG로 선명하게 렌더링되는 공용 교표 컴포넌트입니다.
 * - 사용처: 상단 내비게이션 헤더, 로그인 페이지, 공개 영상 뷰어(`/shorts/[id]`), 404 안내 화면 등.
 * - 접근성: 인접 텍스트("충남도립대학교")와 함께 쓰이는 장식 요소이므로 `aria-hidden="true"`를 부여합니다.
 */
import { cn } from "@/lib/utils/cn";

interface CnsuLogoProps {
  /** 크기·여백 오버라이드용 Tailwind 클래스 (기본값: `h-9 w-9`) */
  className?: string;
  /** true이면 어두운 배경(#0F3D75 등) 위에서 쓰기 좋은 흰색 바탕·네이비 선 반전 모드로 렌더링 */
  inverted?: boolean;
}

/**
 * 충남도립대학교(CNSU) 기관 포털용 기하학적 교표 심볼
 * - 칠갑산 능선(상단 아치) + 공립대학 방패 + 열린 학문의 책 실루엣
 */
export function CnsuLogo({ className, inverted = false }: CnsuLogoProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg shadow-xs",
        inverted ? "bg-white text-[#0F3D75]" : "bg-[#0F3D75] text-white",
        className ?? "h-9 w-9",
      )}
    >
      <svg viewBox="0 0 36 36" fill="none" className="h-[72%] w-[72%]">
        {/* 외곽 공립대학 방패 프레임 */}
        <path
          d="M18 3.5L30 7.8V17.4C30 24.4 24.9 30.1 18 32.5C11.1 30.1 6 24.4 6 17.4V7.8L18 3.5Z"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        {/* 청양 칠갑산 능선 실루엣 */}
        <path
          d="M10.5 21.2L15.6 14.5L19.4 18.8L22.3 15.6L25.6 21.2"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* 하단 열린 책(학문·배움의 기반) 곡선 */}
        <path
          d="M11.2 24.2C13.6 23.2 15.9 23.5 18 25.1C20.1 23.5 22.4 23.2 24.8 24.2"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        {/* 상단 떠오르는 태양(미래 비전) 포인트 */}
        <circle cx="18" cy="10.2" r="1.6" fill="currentColor" />
      </svg>
    </span>
  );
}
