"use client";

import { ChevronDown, ChevronRight, FastForward, Play, RefreshCw, Square } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { StatusBadge } from "@/components/requests/status-badge";
import { InfoTip } from "@/components/ui/info-tip";
import { IS_DEMO_MODE } from "@/lib/config";
import { useAppStore } from "@/lib/mock-store";
import { playVoicePreview, stopVoicePreview } from "@/lib/utils/audio-preview";
import { formatUsd } from "@/lib/utils/date";
import { PIPELINE_STEPS, TTS_VOICES } from "@/types/domain";

export default function RequestProgressPage() {
  const params = useParams<{ id: string }>();
  const { currentUser, requests, policy, advanceRequestStep, retryFailedJob } = useAppStore();
  const [logsOpen, setLogsOpen] = useState(false);
  const [playingVoice, setPlayingVoice] = useState(false);

  const req = requests.find((r) => String(r.id) === params.id);
  const isRunning = req?.status === "GENERATING" || req?.status === "QUEUED";

  // 5초 주기 자동 폴링 (QUEUED / GENERATING일 때만 활성)
  useEffect(() => {
    if (!req || !isRunning) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        advanceRequestStep(req.id);
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [req, isRunning, advanceRequestStep]);

  useEffect(() => {
    return () => stopVoicePreview();
  }, []);

  if (!req) {
    return (
      <div className="surface-panel p-12 text-center text-base">
        <div className="font-bold">요청을 찾을 수 없어요.</div>
        <Link
          href="/requests"
          className="mt-3 inline-block text-sm font-semibold text-[#0F3D75] underline"
        >
          목록으로
        </Link>
      </div>
    );
  }

  const runningStep = req.steps.find((s) => s.status === "RUNNING");
  const failedStep = req.steps.find((s) => s.status === "FAILED");
  const doneCount = req.steps.filter((s) => s.status === "DONE").length;
  const estRemainingSec = isRunning ? Math.max(10, (5 - doneCount) * 28) : 0;

  const handleVoiceToggle = () => {
    if (playingVoice) {
      stopVoicePreview();
      setPlayingVoice(false);
      return;
    }
    const v = TTS_VOICES.find((x) => x.code === req.ttsVoice) ?? TTS_VOICES[0];
    playVoicePreview(v.code, v.name, {
      onStart: () => setPlayingVoice(true),
      onEnd: () => setPlayingVoice(false),
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[13px] text-[#525965]">
            <Link href="/requests" className="hover:text-[#111418]">
              제작 현황
            </Link>
            <span>/</span>
            <span className="tnum">#{req.id}</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#111418]">{req.title}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
          <span className="tnum rounded-lg bg-[#ECEBE5] px-3.5 py-2 font-semibold text-[#111418]">
            비용 {formatUsd(req.totalCostUsd)} / {formatUsd(policy.costLimitUsd)}
          </span>
          {IS_DEMO_MODE && isRunning && (
            <button
              type="button"
              onClick={() => advanceRequestStep(req.id)}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-4 font-semibold hover:bg-[#ECEBE5]"
            >
              <FastForward className="h-4 w-4 text-[#0F3D75]" />
              다음 단계 (개발)
            </button>
          )}
          {req.status === "FAILED" && currentUser?.role === "ADMIN" && (
            <button
              type="button"
              onClick={() => retryFailedJob(req.id)}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-4 font-semibold text-white hover:bg-[#0A2E5C]"
            >
              <RefreshCw className="h-4 w-4" />
              실패 단계 재시도
            </button>
          )}
          {(req.status === "REVIEW_PENDING" ||
            req.status === "PUBLISH_PENDING" ||
            req.status === "PUBLISH_SCHEDULED" ||
            req.status === "PUBLISHED") && (
            <Link
              href={`/requests/${req.id}/review`}
              className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C]"
            >
              검수실에서 보기 →
            </Link>
          )}
        </div>
      </div>

      {/* Live Status Summary Strip */}
      <div className="surface-panel flex flex-wrap items-center justify-between gap-4 p-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <StatusBadge status={req.status} extra={`${doneCount}/5`} />
            {isRunning && (
              <span className="tnum text-[13px] text-[#525965]">· 약 {estRemainingSec}초 남음</span>
            )}
          </div>
          <div className="text-base font-bold text-[#111418]">
            {failedStep
              ? `${PIPELINE_STEPS.find((p) => p.key === failedStep.step)?.label} 단계에서 중단되었습니다`
              : runningStep
                ? `${PIPELINE_STEPS.find((p) => p.key === runningStep.step)?.label} 진행 중`
                : "영상 제작이 완료되었습니다"}
          </div>
        </div>
        {isRunning && (
          <div className="flex items-center gap-2 text-[13px] text-[#525965]">
            <span>5초 자동 갱신</span>
            <InfoTip
              align="right"
              text="다른 화면으로 이동해도 상단 바에서 진행 상태를 확인할 수 있습니다. 단계 실패 시 1회 자동 재시도 후 관리자에게 알림이 발송됩니다."
            />
          </div>
        )}
      </div>

      {/* 5-Step Pipeline Track */}
      <ol className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {PIPELINE_STEPS.map((meta, idx) => {
          const st = req.steps[idx];
          const isDone = st?.status === "DONE";
          const isRun = st?.status === "RUNNING";
          const isFail = st?.status === "FAILED";
          return (
            <li
              key={meta.key}
              className="surface-panel space-y-2.5 p-5 text-[13px]"
              style={{
                borderColor: isFail
                  ? "#C81E1E"
                  : isRun
                    ? "#0F3D75"
                    : isDone
                      ? "#157347"
                      : "rgba(17,24,39,0.1)",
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
                          : "#525965",
                  }}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${isRun ? "dot-pulse" : ""}`}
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
                {st && (isDone || isFail) && (
                  <span className="tnum text-xs text-[#525965]">
                    {st.costUsd > 0 ? formatUsd(st.costUsd) : "무료"}
                  </span>
                )}
              </div>
              <div className="text-[15px] font-bold text-[#111418]">{meta.label}</div>
              <div className="leading-relaxed text-[#525965]">{st?.error ?? st?.log}</div>
            </li>
          );
        })}
      </ol>

      {/* Intermediate Outputs */}
      <section className="surface-panel space-y-4 p-6">
        <div className="flex items-center gap-2 text-base font-bold text-[#111418]">
          <span>중간 결과물</span>
          <InfoTip text="완료된 단계의 대본과 음성은 전체 영상이 끝나기 전에도 미리 확인할 수 있습니다." />
        </div>

        <div className="space-y-2.5 text-sm">
          {req.steps
            .filter((s) => s.status === "DONE" && s.previewText)
            .map((s) => {
              const meta = PIPELINE_STEPS.find((p) => p.key === s.step);
              return (
                <div
                  key={s.step}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border hairline bg-[#FAF9F7] px-4 py-3"
                >
                  <div>
                    <strong className="text-[#0F3D75]">{meta?.short}</strong>
                    <span className="ml-2.5 text-[#111418]">{s.previewText}</span>
                  </div>
                  {s.step === "TTS" && (
                    <button
                      type="button"
                      onClick={handleVoiceToggle}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] font-semibold transition ${
                        playingVoice
                          ? "bg-[#0F3D75] text-white"
                          : "text-[#0F3D75] hover:bg-[#0F3D75]/10"
                      }`}
                    >
                      {playingVoice ? (
                        <>
                          <Square className="h-3.5 w-3.5 fill-current" />
                          <span>재생 중 · 정지</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" />
                          <span>음성 미리듣기</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          {doneCount === 0 && (
            <div className="py-5 text-center text-[#525965]">
              첫 번째 단계가 끝나면 여기에 표시됩니다.
            </div>
          )}
        </div>
      </section>

      {/* Collapsible Step Logs */}
      <section className="surface-panel overflow-hidden">
        <button
          type="button"
          aria-expanded={logsOpen}
          onClick={() => setLogsOpen((v) => !v)}
          className="flex w-full cursor-pointer items-center justify-between px-6 py-4 text-sm font-bold hover:bg-[#FAF9F7]"
        >
          <span>단계별 처리 이력</span>
          {logsOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
        {logsOpen && (
          <div className="divide-y divide-hairline border-t hairline px-6 py-2.5 text-[13px]">
            {req.steps.map((s) => {
              const meta = PIPELINE_STEPS.find((p) => p.key === s.step);
              const stLabel =
                s.status === "DONE"
                  ? "완료"
                  : s.status === "RUNNING"
                    ? "진행 중"
                    : s.status === "FAILED"
                      ? "실패"
                      : "대기";
              return (
                <div key={s.step} className="flex flex-wrap justify-between gap-2 py-2.5">
                  <span>
                    <strong className="text-[#111418]">{meta?.label}</strong> · {stLabel} (시도{" "}
                    {s.attempts}회) — {s.error ?? s.log}
                  </span>
                  <span className="tnum text-[#525965]">
                    {s.costUsd > 0 ? formatUsd(s.costUsd) : "무료"}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
