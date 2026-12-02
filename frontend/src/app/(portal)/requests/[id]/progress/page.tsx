"use client";

import { ChevronDown, ChevronRight, FastForward, Play, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { StatusBadge } from "@/components/requests/status-badge";
import { InfoTip } from "@/components/ui/info-tip";
import { useAppStore } from "@/lib/mock-store";
import { playVoicePreview } from "@/lib/utils/audio-preview";
import { PIPELINE_STEPS, TTS_VOICES } from "@/types/domain";

export default function RequestProgressPage() {
  const params = useParams<{ id: string }>();
  const { currentUser, requests, policy, advanceRequestStep, retryFailedJob } = useAppStore();
  const [logsOpen, setLogsOpen] = useState(false);

  const req = requests.find((r) => String(r.id) === params.id);

  // 5초 주기 자동 폴링 (QUEUED / GENERATING일 때만 활성)
  useEffect(() => {
    if (!req) return;
    if (req.status !== "GENERATING" && req.status !== "QUEUED") return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        advanceRequestStep(req.id);
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [req, advanceRequestStep]);

  if (!req) {
    return (
      <div className="surface-panel p-10 text-center text-sm">
        <div className="font-bold">요청을 찾을 수 없어요.</div>
        <Link href="/requests" className="mt-3 inline-block text-xs font-semibold text-[#0F3D75] underline">
          목록으로
        </Link>
      </div>
    );
  }

  const runningStep = req.steps.find((s) => s.status === "RUNNING");
  const failedStep = req.steps.find((s) => s.status === "FAILED");
  const doneCount = req.steps.filter((s) => s.status === "DONE").length;
  const estRemainingSec =
    req.status === "GENERATING" || req.status === "QUEUED" ? Math.max(10, (5 - doneCount) * 28) : 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#525866]">
            <Link href="/requests" className="hover:text-[#111315]">
              제작 현황
            </Link>
            <span>/</span>
            <span className="tnum">#{req.id}</span>
          </div>
          <h1 className="mt-1 text-xl font-bold tracking-tight">{req.title}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="tnum rounded-md bg-[#F0EFEA] px-3 py-1.5 font-semibold text-[#111315]">
            비용 ${req.totalCostUsd.toFixed(2)} / ${policy.costLimitUsd.toFixed(2)}
          </span>
          {(req.status === "GENERATING" || req.status === "QUEUED") && (
            <button
              type="button"
              onClick={() => advanceRequestStep(req.id)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border hairline-strong bg-white px-3 py-1.5 font-semibold hover:bg-[#F0EFEA]"
            >
              <FastForward className="h-3.5 w-3.5 text-[#0F3D75]" />
              다음 단계 (테스트)
            </button>
          )}
          {req.status === "FAILED" && currentUser?.role === "ADMIN" && (
            <button
              type="button"
              onClick={() => retryFailedJob(req.id)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-[#0F3D75] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0A2E5C]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              실패 단계 재시도
            </button>
          )}
          {(req.status === "REVIEW_PENDING" ||
            req.status === "PUBLISH_PENDING" ||
            req.status === "PUBLISHED") && (
            <Link
              href={`/requests/${req.id}/review`}
              className="rounded-md bg-[#0F3D75] px-4 py-1.5 font-semibold text-white hover:bg-[#0A2E5C]"
            >
              검수실에서 보기 →
            </Link>
          )}
        </div>
      </div>

      {/* Live Status Summary Strip */}
      <div className="surface-panel flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <StatusBadge status={req.status} extra={`${doneCount}/5`} />
            {(req.status === "GENERATING" || req.status === "QUEUED") && (
              <span className="tnum text-xs text-[#525866]">· 약 {estRemainingSec}초 남음</span>
            )}
          </div>
          <div className="text-sm font-bold text-[#111315]">
            {failedStep
              ? `${PIPELINE_STEPS.find((p) => p.key === failedStep.step)?.label} 단계에서 실패했어요`
              : runningStep
                ? `${PIPELINE_STEPS.find((p) => p.key === runningStep.step)?.label} 진행 중`
                : "영상 제작이 완료되었어요"}
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-[#525866]">
          <span>5초 자동 갱신</span>
          <InfoTip
            align="right"
            text="다른 화면으로 이동해도 상단 바에서 진행 상태를 확인할 수 있습니다. 단계 실패 시 1회 자동 재시도 후 관리자에게 알림이 발송됩니다."
          />
        </div>
      </div>

      {/* 5-Step Pipeline Track */}
      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-5">
        {PIPELINE_STEPS.map((meta, idx) => {
          const st = req.steps[idx];
          const isDone = st?.status === "DONE";
          const isRun = st?.status === "RUNNING";
          const isFail = st?.status === "FAILED";
          return (
            <li
              key={meta.key}
              className="surface-panel space-y-2 p-4 text-xs"
              style={{
                borderColor: isFail
                  ? "#C81E1E"
                  : isRun
                    ? "#0F3D75"
                    : isDone
                      ? "#157347"
                      : "rgba(17,24,39,0.08)",
              }}
            >
              <div className="flex items-center justify-between">
                <span
                  className="inline-flex items-center gap-1.5 font-semibold"
                  style={{
                    color: isFail
                      ? "#C81E1E"
                      : isRun
                        ? "#0F3D75"
                        : isDone
                          ? "#157347"
                          : "#525866",
                  }}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${isRun ? "dot-pulse" : ""}`}
                    style={{
                      backgroundColor: isFail
                        ? "#C81E1E"
                        : isRun
                          ? "#0F3D75"
                          : isDone
                            ? "#157347"
                            : "#CBD5E1",
                    }}
                  />
                  {isFail ? "실패" : isRun ? "진행 중" : isDone ? "완료" : "대기"}
                </span>
                {st && st.costUsd > 0 && (
                  <span className="tnum text-[11px] text-[#525866]">${st.costUsd.toFixed(2)}</span>
                )}
              </div>
              <div className="text-sm font-bold text-[#111315]">{meta.label}</div>
              <div className="text-[#525866]">{st?.error ?? st?.log}</div>
            </li>
          );
        })}
      </ol>

      {/* Progressive Reveal: Intermediate Outputs Available While Waiting */}
      <section className="surface-panel space-y-3 p-5">
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <span>중간 결과물</span>
          <InfoTip text="완료된 단계의 대본과 음성은 전체 영상이 끝나기 전에도 미리 확인할 수 있습니다." />
        </div>

        <div className="space-y-2 text-xs">
          {req.steps
            .filter((s) => s.status === "DONE" && s.previewText)
            .map((s) => {
              const meta = PIPELINE_STEPS.find((p) => p.key === s.step);
              return (
                <div
                  key={s.step}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border hairline bg-[#F7F7F5] px-3.5 py-2.5"
                >
                  <div>
                    <strong className="text-[#0F3D75]">{meta?.short}</strong>
                    <span className="ml-2 text-[#111315]">{s.previewText}</span>
                  </div>
                  {s.step === "TTS" && (
                    <button
                      type="button"
                      onClick={() => {
                        const v = TTS_VOICES.find((x) => x.code === req.ttsVoice) ?? TTS_VOICES[0];
                        playVoicePreview(v.freq, v.name);
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#0F3D75] hover:underline"
                    >
                      <Play className="h-3 w-3" />
                      미리듣기
                    </button>
                  )}
                </div>
              );
            })}
          {doneCount === 0 && (
            <div className="py-4 text-center text-[#525866]">첫 번째 단계가 끝나면 여기에 표시됩니다.</div>
          )}
        </div>
      </section>

      {/* Collapsible Step Logs */}
      <section className="surface-panel overflow-hidden">
        <button
          type="button"
          onClick={() => setLogsOpen((v) => !v)}
          className="flex w-full cursor-pointer items-center justify-between px-5 py-3.5 text-xs font-bold hover:bg-[#F7F7F5]"
        >
          <span>단계별 로그</span>
          {logsOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
        {logsOpen && (
          <div className="divide-y hairline border-t hairline px-5 py-2 font-mono text-xs">
            {req.steps.map((s) => (
              <div key={s.step} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  [{s.step}] {s.status} (시도 {s.attempts}회) — {s.error ?? s.log}
                </span>
                <span className="tnum text-[#525866]">${s.costUsd.toFixed(3)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
