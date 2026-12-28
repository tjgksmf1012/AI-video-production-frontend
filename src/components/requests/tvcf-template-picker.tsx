"use client";

/**
 * [TVCF 모션 스타일 선택기 & 실시간 한글 키네틱 타이포 미리보기 (v2.0)]
 * - 역할: 제작 스튜디오(S03)와 검수실(S06 $0 즉시 재합성)에서 5종 TVCF 모션 템플릿
 *   (`none`, `neon_pop`, `studio_frame`, `relay_game`, `cinema_trailer`)을 선택하고
 *   내장 한글 폰트(Black Han Sans · Gowun Batang · Pretendard Black)로 실시간 느낌을 확인합니다.
 */

import { Layers, Sparkles } from "lucide-react";

import { cn } from "@/lib/utils/cn";
import { TVCF_TEMPLATES, type TvcfTemplateCode } from "@/types/domain";

interface TvcfTemplatePickerProps {
  value: TvcfTemplateCode;
  onChange: (next: TvcfTemplateCode) => void;
  disabled?: boolean;
  compact?: boolean;
}

export function TvcfTemplatePicker({
  value,
  onChange,
  disabled = false,
  compact = false,
}: TvcfTemplatePickerProps) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
          <Sparkles className="h-3.5 w-3.5 text-[#0F3D75]" />
          모션 타이틀 스타일
        </span>
        <span className="text-[0.6875rem] text-[#475569]">
          완성 후 검수실에서 무료 변경 가능
        </span>
      </div>
      <div className={cn("grid gap-1.5", compact ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2")}>
        {TVCF_TEMPLATES.map((tpl) => {
          const active = value === tpl.code;
          return (
            <button
              key={tpl.code}
              type="button"
              disabled={disabled}
              onClick={() => onChange(tpl.code)}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-xl border text-left transition disabled:cursor-not-allowed disabled:opacity-50",
                compact ? "p-2" : "p-2.5",
                active
                  ? "border-[#0F3D75] bg-[#EFF4FA]/70 ring-1 ring-[#0F3D75]/25"
                  : "border-slate-200 bg-white hover:border-slate-300 hover:bg-[#F8FAFC]",
              )}
            >
              {/* 미니 WYSIWYG 비주얼 썸네일 */}
              <div
                aria-hidden="true"
                className={cn(
                  "relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#0B0F17] text-center",
                  compact ? "h-10 w-16" : "h-12 w-20",
                )}
              >
                {tpl.code === "neon_pop" && (
                  <div className="-rotate-6 leading-none">
                    <div
                      style={{ fontFamily: "'Black Han Sans', sans-serif", color: "#B4FF00" }}
                      className="text-sm tracking-tight"
                    >
                      등록금0원
                    </div>
                    <div className="mt-0.5 text-[7px] font-bold tracking-wider text-white/80">
                      CNSU · POP
                    </div>
                  </div>
                )}
                {tpl.code === "studio_frame" && (
                  <div className="flex h-9 w-16 flex-col items-center justify-center rounded-md border border-white/65 bg-slate-900/40">
                    <span className="text-[9px] font-black text-white">충남도립대</span>
                    <span className="text-[7px] font-bold text-[#38BDF8]">STUDIO</span>
                  </div>
                )}
                {tpl.code === "relay_game" && (
                  <div className="flex flex-col items-center">
                    <div className="absolute top-0 right-0 left-0 h-1 bg-gradient-to-r from-[#38BDF8] to-[#F59E0B]" />
                    <span
                      style={{ fontFamily: "'Black Han Sans', sans-serif" }}
                      className="rounded border border-white/90 bg-gradient-to-r from-[#0F2744] to-[#F59E0B] px-1.5 py-0.5 text-[9px] text-white"
                    >
                      STAGE 1
                    </span>
                  </div>
                )}
                {tpl.code === "cinema_trailer" && (
                  <div className="flex h-full w-full flex-col justify-between bg-[#0B0F17]">
                    <div className="h-2 bg-black" />
                    <span
                      style={{ fontFamily: "'Gowun Batang', serif" }}
                      className="text-[10px] tracking-[0.16em] text-[#E8D28A]"
                    >
                      시네마 톤
                    </span>
                    <div className="h-2 bg-black" />
                  </div>
                )}
                {tpl.code === "none" && (
                  <span className="text-[10px] font-semibold text-slate-300">원본 집중</span>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-[#0F172A]">{tpl.label}</span>
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[0.625rem] font-bold",
                      active ? "bg-[#0F3D75] text-white" : "bg-slate-100 text-[#475569]",
                    )}
                  >
                    {tpl.badge}
                  </span>
                  {tpl.usesRvm && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[0.625rem] font-semibold text-emerald-700">
                      <Layers className="h-2.5 w-2.5" /> 인물 자동 맞춤
                    </span>
                  )}
                </div>
                <p className="mt-0.5 line-clamp-1 text-[0.6875rem] text-[#475569]">{tpl.desc}</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
