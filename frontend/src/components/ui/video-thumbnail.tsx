import { Play } from "lucide-react";

import { formatDurationTimecode } from "@/lib/utils/date";

interface VideoThumbnailProps {
  seed: number;
  baseColor: string;
  durationSec: number;
  version?: number;
  dept?: string;
  imageUrl?: string | null;
  compact?: boolean;
  labelOverlay?: string;
  titlePreview?: string;
}

/**
 * 실제 캠퍼스/키프레임 이미지를 선명하게 표현하고,
 * 이미지가 없는 요청에도 깔끔한 슬라이드 프리뷰를 제공하는 16:9 썸네일 컴포넌트
 */
export function VideoThumbnail({
  seed,
  baseColor,
  durationSec,
  version,
  dept,
  imageUrl,
  compact = false,
  labelOverlay,
  titlePreview,
}: VideoThumbnailProps) {
  const timeText = formatDurationTimecode(durationSec);
  const variant = seed % 3;

  return (
    <div
      className="relative aspect-video w-full overflow-hidden bg-[#0F172A] select-none"
      style={
        imageUrl
          ? undefined
          : {
              background: `linear-gradient(135deg, ${baseColor} 0%, #0D1420 100%)`,
            }
      }
    >
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageUrl}
          alt={dept ? `${dept} 영상 썸네일` : "영상 썸네일"}
          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
        />
      ) : (
        /* 이미지 미지정 시 모던 슬라이드 스타일 프리뷰 */
        <div className="absolute inset-0 flex flex-col justify-between p-3 text-white">
          <div
            className="pointer-events-none absolute -top-10 -right-10 h-32 w-32 rounded-full opacity-25 blur-xl"
            style={{
              backgroundColor:
                variant === 0 ? "#60A5FA" : variant === 1 ? "#34D399" : "#FBBF24",
            }}
          />
          {!compact && titlePreview && (
            <div className="relative z-10 mt-auto mb-5 line-clamp-2 text-xs font-semibold text-white/90">
              {titlePreview}
            </div>
          )}
        </div>
      )}

      {/* Clean Editorial Scrim for crisp contrast on badges */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-black/25" />

      {/* Center Play Affordance */}
      {!compact && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white ring-1 ring-white/35 backdrop-blur-xs transition duration-200 group-hover:scale-105 group-hover:bg-[#0F3D75]/95">
            <Play className="ml-0.5 h-4 w-4 fill-current" />
          </span>
        </div>
      )}

      {/* Top Left Dept Pill */}
      {!compact && dept && (
        <span className="absolute top-3 left-3 rounded-md bg-black/55 px-2.5 py-0.5 text-xs font-semibold text-white backdrop-blur-xs">
          {dept}
        </span>
      )}

      {/* Bottom Right Timecode + Version */}
      {!compact && (
        <div className="tnum absolute right-3 bottom-3 flex items-center gap-1.5">
          {version && version > 1 && (
            <span className="rounded bg-white/25 px-1.5 py-0.5 text-[11px] font-bold text-white backdrop-blur-xs">
              v{version}
            </span>
          )}
          <span className="rounded bg-black/75 px-2 py-0.5 text-xs font-semibold text-white">
            {timeText}
          </span>
        </div>
      )}

      {/* Optional Scene Overlay */}
      {labelOverlay && (
        <span className="absolute bottom-2.5 left-3 rounded-md bg-black/65 px-2.5 py-0.5 text-xs font-semibold text-white backdrop-blur-xs">
          {labelOverlay}
        </span>
      )}

      {/* Thin 4-scene filmstrip division bar */}
      {!compact && (
        <div className="absolute right-0 bottom-0 left-0 grid grid-cols-4 gap-px opacity-55">
          <span className="h-[3px] bg-white/80" />
          <span className="h-[3px] bg-white/45" />
          <span className="h-[3px] bg-white/45" />
          <span className="h-[3px] bg-white/45" />
        </div>
      )}
    </div>
  );
}
