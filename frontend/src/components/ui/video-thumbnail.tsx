import { Play } from "lucide-react";

interface VideoThumbnailProps {
  seed: number;
  baseColor: string;
  durationSec: number;
  version?: number;
  dept?: string;
  compact?: boolean;
  labelOverlay?: string;
}

/**
 * 단색 네모 박스를 대체하는 시네마틱 16:9 영상 스틸컷 프리뷰 컴포넌트
 */
export function VideoThumbnail({
  seed,
  baseColor,
  durationSec,
  version,
  dept,
  compact = false,
  labelOverlay,
}: VideoThumbnailProps) {
  const variant = seed % 4;
  const timeText = `00:${String(durationSec).padStart(2, "0")}`;

  return (
    <div
      className="relative aspect-video w-full overflow-hidden select-none"
      style={{
        background: `linear-gradient(135deg, ${baseColor} 0%, #0D1420 100%)`,
      }}
    >
      {/* Subtle Architectural / Campus Abstract Film Layer */}
      <svg
        viewBox="0 0 320 180"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-30"
        aria-hidden="true"
      >
        {variant === 0 && (
          <>
            <circle cx="265" cy="40" r="88" fill="#60A5FA" fillOpacity="0.22" />
            <path d="M0 142 Q95 104 190 132 T320 116 L320 180 L0 180 Z" fill="#FFFFFF" fillOpacity="0.12" />
            <rect x="28" y="88" width="44" height="58" rx="2" fill="#FFFFFF" fillOpacity="0.16" />
            <rect x="80" y="66" width="58" height="80" rx="2" fill="#FFFFFF" fillOpacity="0.22" />
            <rect x="146" y="96" width="38" height="50" rx="2" fill="#FFFFFF" fillOpacity="0.13" />
          </>
        )}
        {variant === 1 && (
          <>
            <circle cx="60" cy="36" r="78" fill="#34D399" fillOpacity="0.2" />
            <path d="M0 130 L110 88 L210 120 L320 74 L320 180 L0 180 Z" fill="#FFFFFF" fillOpacity="0.12" />
            <line x1="24" y1="36" x2="296" y2="36" stroke="#FFFFFF" strokeOpacity="0.12" />
            <line x1="24" y1="144" x2="296" y2="144" stroke="#FFFFFF" strokeOpacity="0.12" />
          </>
        )}
        {variant === 2 && (
          <>
            <circle cx="240" cy="128" r="96" fill="#93C5FD" fillOpacity="0.18" />
            <rect x="34" y="42" width="124" height="74" rx="4" fill="none" stroke="#FFFFFF" strokeOpacity="0.24" strokeWidth="1.5" />
            <rect x="174" y="58" width="112" height="62" rx="4" fill="#FFFFFF" fillOpacity="0.1" />
          </>
        )}
        {variant === 3 && (
          <>
            <circle cx="160" cy="90" r="82" fill="#FBBF24" fillOpacity="0.16" />
            <path d="M0 148 C70 118, 140 154, 220 122 C265 104, 295 112, 320 100 L320 180 L0 180 Z" fill="#FFFFFF" fillOpacity="0.14" />
          </>
        )}
      </svg>

      {/* Subtle Bottom Vignette */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/20" />

      {/* Center Play Affordance (reveals softly on card hover) */}
      {!compact && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white ring-1 ring-white/30 backdrop-blur-xs transition duration-200 group-hover:scale-105 group-hover:bg-[#0F3D75]/90">
            <Play className="ml-0.5 h-4 w-4 fill-current" />
          </span>
        </div>
      )}

      {/* Top Left Dept Pill */}
      {!compact && dept && (
        <span className="absolute top-3 left-3 rounded bg-black/45 px-2 py-0.5 text-xs font-medium text-white/90 backdrop-blur-xs">
          {dept}
        </span>
      )}

      {/* Bottom Right Timecode + Version */}
      {!compact && (
        <div className="tnum absolute right-3 bottom-3 flex items-center gap-1.5">
          {version && version > 1 && (
            <span className="rounded bg-white/20 px-1.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
              v{version}
            </span>
          )}
          <span className="rounded bg-black/70 px-2 py-0.5 text-xs font-semibold text-white">
            {timeText}
          </span>
        </div>
      )}

      {/* Optional Scene Overlay */}
      {labelOverlay && (
        <span className="absolute bottom-2.5 left-3 rounded bg-black/55 px-2 py-0.5 text-xs font-medium text-white">
          {labelOverlay}
        </span>
      )}

      {/* Thin 4-scene filmstrip division bar */}
      {!compact && (
        <div className="absolute right-0 bottom-0 left-0 grid grid-cols-4 gap-px opacity-50">
          <span className="h-[3px] bg-white/70" />
          <span className="h-[3px] bg-white/45" />
          <span className="h-[3px] bg-white/45" />
          <span className="h-[3px] bg-white/45" />
        </div>
      )}
    </div>
  );
}
