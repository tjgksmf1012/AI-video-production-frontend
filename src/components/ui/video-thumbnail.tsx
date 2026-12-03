import { Play } from "lucide-react";

import { formatDurationTimecode } from "@/lib/utils/date";
import type { AspectRatioCode } from "@/types/domain";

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
  aspectRatio?: AspectRatioCode;
  /** true일 때 9:16 세로 컨테이너 자체로 렌더링 (스튜디오 3단계 컷 카드 등) */
  verticalFrame?: boolean;
}

/**
 * 실제 캠퍼스/키프레임 이미지를 미니 포스터 스타일로 표현하는 썸네일 컴포넌트
 * - 호버 시에만 중앙 재생 버튼이 나타나 기본 그리드의 시각적 소음을 제거
 * - 16:9 가로형 및 9:16 세로형 쇼츠 비율 모두 지원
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
  aspectRatio = "16:9",
  verticalFrame = false,
}: VideoThumbnailProps) {
  const timeText = formatDurationTimecode(durationSec);
  const variant = seed % 3;
  const isVertical = aspectRatio === "9:16";
  const aspectClass = isVertical && verticalFrame ? "aspect-[9/16]" : "aspect-video";

  return (
    <div
      className={`relative ${aspectClass} w-full overflow-hidden bg-[#0B0F17] select-none`}
      style={
        imageUrl
          ? undefined
          : {
              background: `linear-gradient(135deg, ${baseColor} 0%, #0B0F17 100%)`,
            }
      }
    >
      {imageUrl ? (
        isVertical && !verticalFrame && !compact ? (
          /* 16:9 대형 카드 그리드 안에서 9:16 세로 쇼츠를 필러박스 시네마 프리뷰로 표현 (소형 compact는 object-cover 꽉 채움) */
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageUrl}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-md"
            />
            <div className="relative z-[1] mx-auto h-full aspect-[9/16] overflow-hidden shadow-lg ring-1 ring-white/20">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl}
                alt={dept ? `${dept} 세로형 영상 썸네일` : "세로형 영상 썸네일"}
                className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
              />
            </div>
          </>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl}
            alt={dept ? `${dept} 영상 썸네일` : "영상 썸네일"}
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
        )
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
        </div>
      )}

      {/* Editorial Poster Scrim for crisp contrast on badges & title */}
      <div className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-t from-black/82 via-black/20 to-black/25" />

      {/* Center Play Affordance (Hover / Focus-Visible Only — Clean Resting Grid) */}
      {!compact && (
        <div className="pointer-events-none absolute inset-0 z-[3] flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
          <span className="flex h-11 w-11 scale-95 items-center justify-center rounded-full bg-[#0F3D75]/90 text-white shadow-lg ring-1 ring-white/40 backdrop-blur-xs transition duration-200 group-hover:scale-100">
            <Play className="ml-0.5 h-4 w-4 fill-current" />
          </span>
        </div>
      )}

      {/* Top Left Dept + Aspect Badge */}
      {!compact && (dept || isVertical) && (
        <div className="absolute top-2.5 left-2.5 z-[3] flex items-center gap-1.5">
          {dept && (
            <span className="rounded-md bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
              {dept}
            </span>
          )}
          {isVertical && (
            <span className="tnum rounded-md bg-[#0F3D75]/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              9:16
            </span>
          )}
        </div>
      )}

      {/* Mini Poster Title Caption (Distinguishes cards sharing campus photography) */}
      {!compact && titlePreview && !labelOverlay && (
        <div className="pointer-events-none absolute right-18 bottom-2.5 left-3 z-[3]">
          <div className="line-clamp-1 text-xs font-semibold text-white/95 drop-shadow-xs">
            {titlePreview}
          </div>
        </div>
      )}

      {/* Bottom Right Timecode + Version */}
      {!compact && (
        <div className="tnum absolute right-2.5 bottom-2.5 z-[3] flex items-center gap-1">
          {version && version > 1 && (
            <span className="rounded bg-white/25 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs">
              v{version}
            </span>
          )}
          <span className="rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold text-white">
            {timeText}
          </span>
        </div>
      )}

      {/* Optional Scene Overlay */}
      {labelOverlay && (
        <span className="absolute bottom-2.5 left-3 z-[3] rounded-md bg-black/65 px-2.5 py-0.5 text-xs font-medium text-white backdrop-blur-xs">
          {labelOverlay}
        </span>
      )}

      {/* Thin filmstrip division bar */}
      {!compact && (
        <div className="absolute right-0 bottom-0 left-0 z-[3] grid grid-cols-4 gap-px opacity-50">
          <span className="h-[2.5px] bg-white/85" />
          <span className="h-[2.5px] bg-white/40" />
          <span className="h-[2.5px] bg-white/40" />
          <span className="h-[2.5px] bg-white/40" />
        </div>
      )}
    </div>
  );
}
