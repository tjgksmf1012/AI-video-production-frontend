"use client";

/**
 * [영상 길이 5초 단위 스냅 슬라이더]
 * - 역할: 제작 스튜디오(S02)에서 AI 홍보영상 총 길이(10·15·20·25·30초)를 선택합니다.
 *   Kling 영상 생성 모델이 5초 클립 단위로 컷을 합성하므로 5초 배수(2~6장면)만 허용합니다.
 * - 연결: `VIDEO_DURATIONS`, `getCutCountForDuration`(`src/types/domain.ts`)과 동기화됩니다.
 * - UX/접근성 구조:
 *   투명한 네이티브 `<input type="range">`를 최상단(`z-10 opacity-0`)에 겹쳐 브라우저 기본 드래그·
 *   키보드 화살표·스크린리더(`aria-valuetext`)를 100% 유지하면서, 그 아래에 커스텀 트랙·눈금 점·원형 썸을 그립니다.
 */

import { getCutCountForDuration, VIDEO_DURATIONS, type VideoDurationSec } from "@/types/domain";

interface DurationSliderProps {
  /** 현재 선택된 영상 길이(초): 10 | 15 | 20 | 25 | 30 */
  value: VideoDurationSec;
  /** 길이 변경 콜백 */
  onChange: (next: VideoDurationSec) => void;
  /** 생성 진행 중 등 조작 잠금 여부 */
  disabled?: boolean;
}

// ==========================================================================
// 1. 스냅 범위 상수 (Kling 5초 클립 규격: 최소 2컷 10초 ~ 최대 6컷 30초)
// ==========================================================================
const MIN_SEC = 10;
const MAX_SEC = 30;
const STEP_SEC = 5;

/**
 * 10·15·20·25·30초 5초 간격 스냅 가로 슬라이더 (v2.32).
 * - 마우스/터치 드래그, 키보드 좌우 화살표, 하단 눈금 숫자 1클릭 모두 지원합니다.
 */
export function DurationSlider({ value, onChange, disabled = false }: DurationSliderProps) {
  // 선택 길이에 대응하는 5초 장면 수(2~6장면)와 트랙 채움 비율(0~100%) 계산
  const cutCount = getCutCountForDuration(value);
  const pct = Math.max(0, Math.min(100, ((value - MIN_SEC) / (MAX_SEC - MIN_SEC)) * 100));

  /**
   * 네이티브 range 입력값을 가장 가까운 5초 배수로 반올림 스냅하고 [MIN_SEC, MAX_SEC]로 클램핑합니다.
   * 일부 브라우저/보조기술이 step 외 중간 숫자를 전달해도 항상 유효한 `VideoDurationSec`만 방출합니다.
   */
  const handleRangeChange = (raw: number) => {
    const snapped = Math.max(
      MIN_SEC,
      Math.min(MAX_SEC, Math.round(raw / STEP_SEC) * STEP_SEC),
    ) as VideoDurationSec;
    if (snapped !== value) onChange(snapped);
  };

  return (
    <div className="space-y-2">
      {/* 상단 라벨 + 선택 길이/장면 수 배지 (10초 티저·30초 권장 보조 태그) */}
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor="studio-duration-slider"
          className="text-[0.8125rem] font-medium text-[#334155]"
        >
          영상 길이
        </label>
        <div className="flex items-center gap-1.5">
          {value === 10 && (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[0.6875rem] font-medium text-[#475569]">
              짧은 티저
            </span>
          )}
          {value === 30 && (
            <span className="rounded bg-[#E8EFF8] px-1.5 py-0.5 text-[0.6875rem] font-semibold text-[#0F3D75]">
              권장
            </span>
          )}
          <span className="tnum rounded-md bg-[#0F3D75]/10 px-2 py-0.5 text-xs font-bold text-[#0F3D75]">
            {`${value}초 · 5초×${cutCount}장면`}
          </span>
        </div>
      </div>

      {/* 가로 스냅 슬라이더: 접근성용 투명 네이티브 range + 시각용 커스텀 트랙/눈금/썸 */}
      <div className={`relative flex h-11 items-center px-1 sm:h-8 ${disabled ? "opacity-55" : ""}`}>
        <input
          id="studio-duration-slider"
          type="range"
          min={MIN_SEC}
          max={MAX_SEC}
          step={STEP_SEC}
          value={value}
          disabled={disabled}
          aria-label="영상 길이 선택 (10초~30초, 5초 간격)"
          aria-valuetext={`${value}초 (5초×${cutCount}장면)`}
          onChange={(e) => handleRangeChange(Number(e.target.value))}
          className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />

        {/* 배경 레일 (peer-focus-visible로 키보드 초점 시 고대비 포커스 링 표시) */}
        <div
          aria-hidden="true"
          className="pointer-events-none relative h-1.5 w-full rounded-full bg-[#E2E8F0] peer-focus-visible:ring-2 peer-focus-visible:ring-[#0F3D75] peer-focus-visible:ring-offset-4"
        >
          {/* 선택 구간까지 채워지는 진행 바 */}
          <div
            className="h-full rounded-full bg-[#0F3D75] transition-[width] duration-150"
            style={{ width: `${pct}%` }}
          />
          {/* 5초 간격(10·15·20·25·30초) 눈금 포인트 점 */}
          {VIDEO_DURATIONS.map((d) => {
            const dotPct = ((d - MIN_SEC) / (MAX_SEC - MIN_SEC)) * 100;
            const passed = d <= value;
            return (
              <span
                key={d}
                className={`absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-colors ${
                  passed ? "bg-[#0F3D75]" : "bg-[#CBD5E1]"
                }`}
                style={{ left: `${dotPct}%` }}
              />
            );
          })}
          {/* 현재 위치 커스텀 원형 손잡이(Thumb) */}
          <span
            className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0F3D75] bg-white shadow-sm transition-[left,box-shadow] duration-150 sm:h-4.5 sm:w-4.5"
            style={{ left: `${pct}%` }}
          />
        </div>
      </div>

      {/* 하단 5단계 원클릭 선택 눈금 버튼 (드래그가 불편한 모바일/행정 PC 마우스 클릭 편의성 보완) */}
      <div role="group" aria-label="영상 길이 빠른 선택" className="grid grid-cols-5 gap-1">
        {VIDEO_DURATIONS.map((d) => {
          const active = value === d;
          return (
            <button
              key={d}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => onChange(d)}
              className={`tnum min-h-11 cursor-pointer rounded-md py-1 text-center text-xs transition lg:min-h-8 ${
                active
                  ? "bg-[#0F3D75]/10 font-bold text-[#0F3D75]"
                  : "font-medium text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              } disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {`${d}초`}
            </button>
          );
        })}
      </div>
    </div>
  );
}
