"use client";

/**
 * [영상 포스터 썸네일 카드 컴포넌트]
 * - 역할: 대시보드·제작 현황·배포실·스튜디오 컷 카드 등에서 홍보영상의 대표 이미지를
 *   일관된 비율·배지(학과, 9:16, 버전, 재생 길이)·호버 재생 아이콘과 함께 표시합니다.
 * - 연결: `resolveMediaUrl`(`src/lib/config.ts`)로 상대/절대 미디어 URL을 정규화하고,
 *   `formatDurationTimecode`(`src/lib/utils/date.ts`)로 `00:30` 형식 타임코드를 표기합니다.
 * - 핵심 UX/안정성:
 *   1) 이미지 로드 실패 시 `failedUrl` 상태로 해당 URL만 우아하게 폴백해 깨진 아이콘 대신
 *      `baseColor` + `seed` 기반 그라데이션 포스터를 표시합니다.
 *   2) 16:9 그리드 안에 9:16 세로(쇼츠) 영상이 섞일 때는 블러 배경 + 중앙 9:16 프레임 가이드로
 *      가로/세로 포맷을 한눈에 구분할 수 있게 합니다.
 */

import { Play } from "lucide-react";
import { useState } from "react";

import { resolveMediaUrl } from "@/lib/config";
import { formatDurationTimecode } from "@/lib/utils/date";
import type { AspectRatioCode } from "@/types/domain";

// ==========================================================================
// 1. Props 정의
// ==========================================================================
interface VideoThumbnailProps {
  /** 이미지 없을 때 폴백 글로우 색상을 결정론적으로 고르기 위한 시드(주로 요청 ID) */
  seed: number;
  /** 폴백 그라데이션 시작 색상(학과 테마 컬러 등) */
  baseColor: string;
  /** 영상 전체 길이(초) — 우하단 타임코드 배지용 */
  durationSec: number;
  /** 검수/재생성 버전 번호 (2 이상일 때만 `v2` 배지 노출) */
  version?: number;
  /** 좌상단 학과명 배지 텍스트 */
  dept?: string;
  /** 백엔드 썸네일 이미지 경로 또는 외부 URL */
  imageUrl?: string | null;
  /** true이면 테이블 소형 미리보기처럼 모든 오버레이 배지·재생 아이콘을 숨김 */
  compact?: boolean;
  /** 좌하단 선택적 장면 라벨 오버레이 (예: "컷 1 · 오프닝") */
  labelOverlay?: string;
  /** @deprecated 카드 본문 보조 텍스트로 이동해 썸네일 시각 과밀을 방지합니다. */
  titlePreview?: string;
  /** 영상 화면비 ("16:9" | "9:16") */
  aspectRatio?: AspectRatioCode;
  /** true일 때 9:16 세로 컨테이너 자체로 렌더링 (스튜디오 3단계 컷 카드 등) */
  verticalFrame?: boolean;
}

// ==========================================================================
// 2. VideoThumbnail 컴포넌트 본체
// ==========================================================================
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
  // 직전 실패한 URL을 기억해 URL이 새로 바뀌었을 때는 자동으로 재시도되도록 처리합니다.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const effectiveImageUrl =
    resolvedImageUrl && failedUrl !== resolvedImageUrl ? resolvedImageUrl : null;
  const timeText = formatDurationTimecode(durationSec);
  const variant = seed % 3;
  const isVertical = aspectRatio === "9:16";
  const aspectClass = isVertical && verticalFrame ? "aspect-[9/16]" : "aspect-video";
  // 일반 16:9 카드 그리드에 9:16 영상이 들어올 때(소형 compact 제외) 중앙 세로 가이드를 활성화합니다.
  const showVerticalGuide = isVertical && !verticalFrame && !compact;

  return (
    <div
      className={`relative ${aspectClass} w-full overflow-hidden bg-gradient-to-br from-[#0F3D75] via-[#173660] to-[#1E293B] select-none`}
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
            loading={compact ? "eager" : "lazy"}
            decoding="async"
            onError={() => setFailedUrl(effectiveImageUrl)}
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
        )
      ) : (
        /* 이미지 미존재/로드 실패 시 폴백 포스터 장식 글로우 */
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

      {/* 상·하단 배지 글자 명도 대비 확보를 위한 미세 그라데이션 스크림 */}
      <div className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-t from-black/70 via-transparent to-black/25" />

      {/* 중앙 재생 어포던스 아이콘 (부모 카드 hover 또는 키보드 focus-visible 시에만 노출) */}
      {!compact && (
        <div className="pointer-events-none absolute inset-0 z-[3] flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
          <span className="flex h-11 w-11 scale-95 items-center justify-center rounded-full bg-[#0F3D75]/90 text-white shadow-lg ring-1 ring-white/40 backdrop-blur-xs transition duration-200 group-hover:scale-100">
            <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
          </span>
        </div>
      )}

      {/* 좌상단 학과명 + 9:16 세로형 배지 */}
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

      {/* 우하단 버전(v2+) + 재생 시간 타임코드 배지 */}
      {!compact && (
        <div className="tnum absolute right-2.5 bottom-2.5 z-[3] flex items-center gap-1">
          {version && version > 1 && (
            <span className="rounded bg-black/70 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-white">
              {`${version}차본`}
            </span>
          )}
          <span className="rounded bg-black/75 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-white">
            {timeText}
          </span>
        </div>
      )}

      {/* 좌하단 선택적 장면 라벨 오버레이 */}
      {labelOverlay && (
        <span className="absolute bottom-2.5 left-3 z-[3] rounded-md bg-black/70 px-2.5 py-0.5 text-xs font-medium text-white backdrop-blur-xs">
          {labelOverlay}
        </span>
      )}
    </div>
  );
}
