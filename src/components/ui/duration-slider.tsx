"use client";

import { getCutCountForDuration, VIDEO_DURATIONS, type VideoDurationSec } from "@/types/domain";

interface DurationSliderProps {
  value: VideoDurationSec;
  onChange: (next: VideoDurationSec) => void;
  disabled?: boolean;
}

const MIN_SEC = 10;
const MAX_SEC = 30;
const STEP_SEC = 5;

/**
 * 10·15·20·25·30초 5초 간격 스냅 가로 슬라이더 (v2.32).
 * - 마우스/터치 드래그, 키보드 좌우 화살표, 하단 눈금 숫자 1클릭 모두 지원합니다.
 */
export function DurationSlider({ value, onChange, disabled = false }: DurationSliderProps) {
  const cutCount = getCutCountForDuration(value);
  const pct = Math.max(0, Math.min(100, ((value - MIN_SEC) / (MAX_SEC - MIN_SEC)) * 100));

  const handleRangeChange = (raw: number) => {
    const snapped = Math.max(
      MIN_SEC,
      Math.min(MAX_SEC, Math.round(raw / STEP_SEC) * STEP_SEC),
    ) as VideoDurationSec;
    if (snapped !== value) onChange(snapped);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor="studio-duration-slider"
          className="text-[13px] font-medium text-[#334155]"
        >
          영상 길이
        </label>
        <div className="flex items-center gap-1.5">
          {value === 10 && (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-[#475569]">
              짧은 티저
            </span>
          )}
          {value === 30 && (
            <span className="rounded bg-[#E8EFF8] px-1.5 py-0.5 text-[11px] font-semibold text-[#0F3D75]">
              권장
            </span>
          )}
          <span className="tnum rounded-md bg-[#0F3D75]/10 px-2 py-0.5 text-xs font-bold text-[#0F3D75]">
            {value}초 · 5초×{cutCount}장면
          </span>
        </div>
      </div>

      {/* Horizontal snap slider track + accessible native range input */}
      <div className={`relative flex h-7 items-center px-1 ${disabled ? "opacity-55" : ""}`}>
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

        {/* Background rail */}
        <div
          aria-hidden="true"
          className="pointer-events-none relative h-1.5 w-full rounded-full bg-[#E2E8F0] peer-focus-visible:ring-2 peer-focus-visible:ring-[#0F3D75]/25 peer-focus-visible:ring-offset-2"
        >
          {/* Active filled track */}
          <div
            className="h-full rounded-full bg-[#0F3D75] transition-[width] duration-150"
            style={{ width: `${pct}%` }}
          />
          {/* Step dots on rail */}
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
          {/* Crisp custom circular thumb */}
          <span
            className="absolute top-1/2 h-4.5 w-4.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0F3D75] bg-white shadow-sm transition-[left,box-shadow] duration-150"
            style={{ left: `${pct}%` }}
          />
        </div>
      </div>

      {/* Clickable 5-step tick labels underneath */}
      <div className="grid grid-cols-5 gap-1">
        {VIDEO_DURATIONS.map((d) => {
          const active = value === d;
          return (
            <button
              key={d}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => onChange(d)}
              className={`tnum min-h-9 cursor-pointer rounded-md py-1 text-center text-xs transition sm:min-h-0 ${
                active
                  ? "bg-[#0F3D75]/10 font-bold text-[#0F3D75]"
                  : "font-medium text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              } disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {d}초
            </button>
          );
        })}
      </div>
    </div>
  );
}
