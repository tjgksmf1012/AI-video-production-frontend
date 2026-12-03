import { cn } from "@/lib/utils/cn";

interface CnsuLogoProps {
  className?: string;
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
        {/* Shield frame */}
        <path
          d="M18 3.5L30 7.8V17.4C30 24.4 24.9 30.1 18 32.5C11.1 30.1 6 24.4 6 17.4V7.8L18 3.5Z"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        {/* Chilgapsan ridge & sunrise arc */}
        <path
          d="M10.5 21.2L15.6 14.5L19.4 18.8L22.3 15.6L25.6 21.2"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Open book / knowledge base */}
        <path
          d="M11.2 24.2C13.6 23.2 15.9 23.5 18 25.1C20.1 23.5 22.4 23.2 24.8 24.2"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <circle cx="18" cy="10.2" r="1.6" fill="currentColor" />
      </svg>
    </span>
  );
}
