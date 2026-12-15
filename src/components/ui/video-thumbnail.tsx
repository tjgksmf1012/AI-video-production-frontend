"use client";

import { Play } from "lucide-react";
import { useState } from "react";

import { resolveMediaUrl } from "@/lib/config";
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
  /** @deprecated 카드 본문 보조 텍스트로 이동해 썸네일 시각 과밀을 방지합니다. */
  titlePreview?: string;
  aspectRatio?: AspectRatioCode;
  /** true일 때 9:16 세로 컨테이너 자체로 렌더링 (스튜디오 3단계 컷 카드 등) */
  verticalFrame?: boolean;
}

/**
 * 캠퍼스/키프레임 이미지를 깔끔한 포스터 스타일로 표현하는 썸네일 컴포넌트
 * - 과도한 오버레이·장식 바 제거로 사진 시인성 확보
 * - 9:16 세로 영상은 일반 16:9 그리드에서도 중앙 세로 프레임 가이드로 비율을 직관적으로 구분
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
  aspectRatio = "16:9",
  verticalFrame = false,
}: VideoThumbnailProps) {
  const resolvedImageUrl = resolveMediaUrl(imageUrl);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const effectiveImageUrl =
    resolvedImageUrl && failedUrl !== resolvedImageUrl ? resolvedImageUrl : null;
  const timeText = formatDurationTimecode(durationSec);
  const variant = seed % 3;
  const isVertical = aspectRatio === "9:16";
  const aspectClass = isVertical && verticalFrame ? "aspect-[9/16]" : "aspect-video";
  const showVerticalGuide = isVertical && !verticalFrame && !compact;

  return (
    <div
      className={`relative ${aspectClass} w-full overflow-hidden bg-[#0B0F17] select-none`}
      style={
        effectiveImageUrl
          ? undefined
          : {
              background: `linear-gradient(135deg, ${baseColor} 0%, #0B0F17 100%)`,
            }
      }
    >
      {effectiveImageUrl ? (
        showVerticalGuide ? (
          <>
            {/* 9:16 세로형 영상임을 한눈에 구분할 수 있는 블러 배경 + 중앙 세로 프레임 */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={effectiveImageUrl}
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              onError={() => setFailedUrl(effectiveImageUrl)}
              className="h-full w-full scale-110 object-cover opacity-35 blur-xs"
            />
            <div className="absolute inset-0 z-[1] flex items-center justify-center">
              <div className="relative aspect-[9/16] h-full overflow-hidden shadow-lg ring-1 ring-white/25">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={effectiveImageUrl}
                  alt={dept ? `${dept} 세로형 영상 썸네일` : "세로형 영상 썸네일"}
                  loading="lazy"
                  decoding="async"
                  onError={() => setFailedUrl(effectiveImageUrl)}
                  className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                />
              </div>
            </div>
          </>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={effectiveImageUrl}
            alt={
              dept
                ? `${dept} ${isVertical ? "세로형 " : ""}영상 썸네일`
                : isVertical
                  ? "세로형 영상 썸네일"
                  : "영상 썸네일"
            }
            loading="lazy"
            decoding="async"
            onError={() => setFailedUrl(effectiveImageUrl)}
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
        )
      ) : (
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

      {/* Subtle Bottom Scrim for crisp badge contrast */}
      <div className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-t from-black/70 via-transparent to-black/25" />

      {/* Center Play Affordance (Hover / Focus-Visible Only) */}
      {!compact && (
        <div className="pointer-events-none absolute inset-0 z-[3] flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
          <span className="flex h-11 w-11 scale-95 items-center justify-center rounded-full bg-[#0F3D75]/90 text-white shadow-lg ring-1 ring-white/40 backdrop-blur-xs transition duration-200 group-hover:scale-100">
            <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
          </span>
        </div>
      )}

      {/* Top Left Dept + Aspect Badge */}
      {!compact && (dept || isVertical) && (
        <div className="absolute top-2.5 left-2.5 z-[3] flex items-center gap-1.5">
          {dept && (
            <span className="rounded-md bg-black/65 px-2 py-0.5 text-[0.6875rem] font-medium text-white backdrop-blur-xs">
              {dept}
            </span>
          )}
          {isVertical && (
            <span className="tnum rounded-md bg-[#0F3D75]/95 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-white">
              9:16
            </span>
          )}
        </div>
      )}

      {/* Bottom Right Timecode + Version */}
      {!compact && (
        <div className="tnum absolute right-2.5 bottom-2.5 z-[3] flex items-center gap-1">
          {version && version > 1 && (
            <span className="rounded bg-black/70 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-white">
              v{version}
            </span>
          )}
          <span className="rounded bg-black/75 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-white">
            {timeText}
          </span>
        </div>
      )}

      {/* Optional Scene Overlay */}
      {labelOverlay && (
        <span className="absolute bottom-2.5 left-3 z-[3] rounded-md bg-black/70 px-2.5 py-0.5 text-xs font-medium text-white backdrop-blur-xs">
          {labelOverlay}
        </span>
      )}
    </div>
  );
}
