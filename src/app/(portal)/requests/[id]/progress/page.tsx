"use client";

import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  FastForward,
  Loader2,
  Play,
  RefreshCw,
  Square,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { StatusBadge } from "@/components/requests/status-badge";
import { InfoTip } from "@/components/ui/info-tip";
import { IS_DEMO_MODE } from "@/lib/config";
import { canEditRequest, canViewRequest, useAppStore } from "@/lib/mock-store";
import { playVoicePreview, stopVoicePreview } from "@/lib/utils/audio-preview";
import { formatKrwApprox, formatKrwWithUsd, formatUsd } from "@/lib/utils/date";
import { PIPELINE_STEPS, TTS_VOICES } from "@/types/domain";

export default function RequestProgressPage() {
  const params = useParams<{ id: string }>();
  const { currentUser, isMockMode, requests, policy, refreshRequest, advanceRequestStep, retryFailedJob } =
    useAppStore();
  const [logsOpen, setLogsOpen] = useState(false);
  const [playingVoice, setPlayingVoice] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const numericId = Number(params.id);
  const req = requests.find((r) => String(r.id) === params.id);
  const [fetching, setFetching] = useState(!isMockMode && !req && Number.isFinite(numericId));
  const reqId = req?.id;
  const isRunning = req?.status === "GENERATING" || req?.status === "QUEUED";

  // 실서버 모드에서 직접 URL 진입 시 단건 최신 데이터 로드
  useEffect(() => {
    if (isMockMode || !Number.isFinite(numericId)) return;
    let active = true;
    (async () => {
      await refreshRequest(numericId);
      if (active) setFetching(false);
    })();
    return () => {
      active = false;
    };
  }, [isMockMode, numericId, refreshRequest]);

  // 5초 주기 자동 폴링 (실서버 모드: GET /requests/{id}/progress, 시연 모드: 단계 진행)
  useEffect(() => {
    if (!reqId || !isRunning) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void advanceRequestStep(reqId);
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [reqId, isRunning, advanceRequestStep]);

  useEffect(() => {
    return () => stopVoicePreview();
  }, []);

  if (fetching) {
    return (
      <div className="space-y-4">
        <div className="h-12 animate-pulse rounded-xl bg-white/80" />
        <div className="h-44 animate-pulse rounded-xl bg-white/80" />
        <div className="h-80 animate-pulse rounded-xl bg-white/80" />
      </div>
    );
  }

  if (!req) {
    return (
      <div className="surface-panel p-12 text-center text-base">
        <div className="font-bold text-[#111827]">요청을 찾을 수 없어요.</div>
        <Link
          href="/requests"
          className="mt-3 inline-block text-sm font-semibold text-[#0F3D75] underline"
        >
          제작 현황으로 이동
        </Link>
      </div>
    );
  }

  if (!canViewRequest(req, currentUser)) {
    return (
      <div className="surface-panel mx-auto max-w-md space-y-4 p-12 text-center">
        <div className="text-lg font-bold text-[#111827]">열람 권한이 없습니다</div>
        <p className="text-sm text-[#4B5563]">
          요청자 계정은 본인이 등록한 영상 요청의 진행 현황만 확인할 수 있습니다.
        </p>
        <Link
          href="/requests"
          className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
        >
          내 요청 목록으로
        </Link>
      </div>
    );
  }

  const runningStep = req.steps.find((s) => s.status === "RUNNING");
  const failedStep = req.steps.find((s) => s.status === "FAILED");
  const doneCount = req.steps.filter((s) => s.status === "DONE").length;
  const estRemainingSec = isRunning ? Math.max(10, (5 - doneCount) * 28) : 0;
  const progressPct = Math.round((doneCount / 5) * 100);
  const canEditThis = canEditRequest(req, currentUser);

  const isCompletedVideo =
    req.status === "REVIEW_PENDING" ||
    req.status === "PUBLISH_PENDING" ||
    req.status === "PUBLISH_SCHEDULED" ||
    req.status === "PUBLISHED";

  let statusHeadline = "영상 제작이 완료되었습니다";
  let statusSubcopy = "최종 MP4와 자막 합성이 끝났습니다. 검수실에서 영상을 확인하세요.";
  if (req.status === "FAILED" || failedStep) {
    const failedLabel =
      PIPELINE_STEPS.find((p) => p.key === failedStep?.step)?.label ?? "영상 제작";
    statusHeadline = `${failedLabel} 단계에서 중단되었습니다`;
    statusSubcopy =
      failedStep?.error ?? "외부 엔진 응답 지연으로 중단되었습니다. 관리자 재시도가 필요합니다.";
  } else if (req.status === "QUEUED") {
    statusHeadline = "제작 대기열에 등록되었습니다";
    statusSubcopy = "순차적으로 AI 제작 파이프라인이 시작됩니다.";
  } else if (req.status === "GENERATING" || runningStep) {
    const runningLabel =
      PIPELINE_STEPS.find((p) => p.key === runningStep?.step)?.label ?? "영상 제작";
    statusHeadline = `${runningLabel} 진행 중`;
    statusSubcopy = "단계가 끝날 때마다 중간 결과물(대본·음성)을 먼저 확인할 수 있습니다.";
  } else if (req.status === "DRAFT") {
    statusHeadline = "작성 중인 초안입니다";
    statusSubcopy = "제작 요청을 완료하면 5단계 AI 영상 파이프라인이 시작됩니다.";
  } else if (req.status === "PROPOSAL_READY") {
    statusHeadline = "AI 시안 3안이 준비되어 선택을 기다리고 있습니다";
    statusSubcopy = "마음에 드는 시안을 선택하면 최종 영상 렌더링이 시작됩니다.";
  } else if (req.status === "CANCELED") {
    statusHeadline = "취소된 요청입니다";
    statusSubcopy = "요청이 취소되어 더 이상 제작이 진행되지 않습니다.";
  } else if (req.status === "REJECTED") {
    statusHeadline = "검수 수정 요청(반려) 상태입니다";
    statusSubcopy = "검수 의견을 반영해 내용을 수정한 뒤 재제출해 주세요.";
  }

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
      {/* Header (min-h 고정으로 폴링 상태 전환 시 스크롤 점프 방지 — BUG-08 수정) */}
      <div className="flex min-h-[64px] flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[13px] text-[#475569]">
            <Link href="/requests" className="hover:text-[#0F172A]">
              제작 현황
            </Link>
            <span>/</span>
            <span className="tnum">#{req.id}</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#0F172A]">{req.title}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
          <span className="tnum rounded-lg bg-[#EEF2F6] px-3.5 py-2 font-semibold text-[#0F172A]">
            추정 비용 {formatKrwApprox(req.totalCostUsd)}{" "}
            <span className="font-normal text-[#475569]">
              ({formatUsd(req.totalCostUsd)} / 상한 {formatUsd(policy.costLimitUsd)})
            </span>
          </span>
          {IS_DEMO_MODE && isRunning && (
            <button
              type="button"
              onClick={() => advanceRequestStep(req.id)}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-4 font-semibold hover:bg-[#EEF2F6]"
            >
              <FastForward className="h-4 w-4 text-[#0F3D75]" />
              다음 단계 (개발)
            </button>
          )}
          {req.status === "FAILED" && currentUser?.role === "ADMIN" && (
            <button
              type="button"
              disabled={retrying}
              onClick={async () => {
                if (retrying) return;
                setRetrying(true);
                try {
                  await retryFailedJob(req.id);
                } finally {
                  setRetrying(false);
                }
              }}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-4 font-semibold text-white hover:bg-[#0A2E5C] disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${retrying ? "animate-spin" : ""}`} />
              {retrying ? "재시도 요청 중…" : "실패 단계 재시도"}
            </button>
          )}
          {(req.status === "DRAFT" || req.status === "REJECTED") && canEditThis && (
            <Link
              href={`/requests/${req.id}/edit`}
              className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C]"
            >
              {req.status === "REJECTED" ? "수정 · 재제출 →" : "이어서 작성하기 →"}
            </Link>
          )}
          {req.status === "PROPOSAL_READY" && canEditThis && (
            <Link
              href={`/requests/${req.id}/edit?step=3`}
              className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C]"
            >
              시안 선택하기 →
            </Link>
          )}
          {isCompletedVideo && (
            <Link
              href={`/requests/${req.id}/review`}
              className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C]"
            >
              검수실에서 보기 →
            </Link>
          )}
        </div>
      </div>

      {/* Live Status Summary + Connected Horizontal 5-Step Stepper (min-h 고정으로 레이아웃 시프트 방지) */}
      <div className="surface-panel space-y-6 p-6 [overflow-anchor:none]">
        <div className="flex min-h-[82px] flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <StatusBadge status={req.status} extra={`${doneCount}/5`} />
              {isRunning && (
                <span className="tnum text-[13px] text-[#4B5563]">
                  · 약 {estRemainingSec}초 남음
                </span>
              )}
            </div>
            <div className="text-lg font-bold text-[#111827]">{statusHeadline}</div>
            <p className="text-[13px] text-[#4B5563]">{statusSubcopy}</p>
          </div>
          {isRunning && (
            <div className="flex items-center gap-2 text-[13px] text-[#4B5563]">
              <span>5초 자동 갱신</span>
              <InfoTip
                align="right"
                text="다른 화면으로 이동해도 상단 바에서 진행 상태를 확인할 수 있습니다. 단계 실패 시 1회 자동 재시도 후 관리자에게 알림이 발송됩니다."
              />
            </div>
          )}
        </div>

        {/* Connected Horizontal 5-Step Stepper */}
        <div
          role="progressbar"
          aria-label="영상 제작 5단계 진행률"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          className="relative pt-1"
        >
          <div
            aria-hidden="true"
            className="absolute top-5 right-6 left-6 h-0.5 bg-[#E5E7EB]"
          />
          <div
            aria-hidden="true"
            className="absolute top-5 left-6 h-0.5 bg-[#0F3D75] transition-all duration-300"
            style={{ width: `calc(${Math.max(0, Math.min(100, (doneCount / 4) * 100))}% - 3rem)` }}
          />
          <ol className="relative grid grid-cols-5 gap-2">
            {PIPELINE_STEPS.map((meta, idx) => {
              const st = req.steps[idx];
              const isDone = st?.status === "DONE";
              const isRun = st?.status === "RUNNING";
              const isFail = st?.status === "FAILED";
              return (
                <li key={meta.key} className="flex flex-col items-center text-center">
                  <div
                    className={`flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-bold transition ${
                      isFail
                        ? "border-[#C81E1E] bg-[#FEF2F2] text-[#C81E1E]"
                        : isRun
                          ? "border-[#0F3D75] bg-[#0F3D75] text-white shadow-xs"
                          : isDone
                            ? "border-[#157347] bg-[#157347] text-white"
                            : "border-[#D1D5DB] bg-white text-[#6B7280]"
                    }`}
                  >
                    {isFail ? (
                      <AlertCircle className="h-4 w-4" />
                    ) : isRun ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : isDone ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <span className="tnum">{idx + 1}</span>
                    )}
                  </div>
                  <span
                    className={`mt-2 text-xs font-semibold ${
                      isFail
                        ? "text-[#C81E1E]"
                        : isRun
                          ? "text-[#0F3D75]"
                          : isDone
                            ? "text-[#111827]"
                            : "text-[#6B7280]"
                    }`}
                  >
                    {meta.short}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </div>

      {/* Vercel / GitHub Actions-Style Vertical Pipeline Timeline */}
      <section className="surface-panel overflow-hidden">
        <div className="flex items-center justify-between border-b hairline px-6 py-4">
          <div className="flex items-center gap-2 text-base font-bold text-[#111827]">
            <span>제작 단계별 진행 내역</span>
            <InfoTip text="완료된 단계의 대본과 음성은 전체 영상이 끝나기 전에도 각 단계 안에서 바로 미리 확인할 수 있습니다." />
          </div>
          <span className="tnum text-xs font-semibold text-[#4B5563]">
            {doneCount} / 5 완료
          </span>
        </div>

        <ol className="divide-y divide-hairline">
          {PIPELINE_STEPS.map((meta, idx) => {
            const st = req.steps[idx];
            const isDone = st?.status === "DONE";
            const isRun = st?.status === "RUNNING";
            const isFail = st?.status === "FAILED";
            const statusText = isFail ? "실패" : isRun ? "진행 중" : isDone ? "완료" : "대기";

            return (
              <li
                key={meta.key}
                className={`px-6 py-4 transition ${
                  isFail
                    ? "bg-[#FEF2F2]/60"
                    : isRun
                      ? "bg-[#0F3D75]/[0.03]"
                      : "bg-white"
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3.5">
                    <div className="mt-0.5 shrink-0">
                      {isFail ? (
                        <AlertCircle className="h-5 w-5 text-[#C81E1E]" />
                      ) : isRun ? (
                        <Loader2 className="h-5 w-5 animate-spin text-[#0F3D75]" />
                      ) : isDone ? (
                        <CheckCircle2 className="h-5 w-5 text-[#157347]" />
                      ) : (
                        <Circle className="h-5 w-5 text-[#CBD5E1]" />
                      )}
                    </div>

                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="tnum text-xs font-bold text-[#6B7280]">
                          STEP {idx + 1}
                        </span>
                        <span className="text-[15px] font-bold text-[#111827]">{meta.label}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            isFail
                              ? "bg-[#FEE2E2] text-[#B91C1C]"
                              : isRun
                                ? "bg-[#EBF2FB] text-[#0F3D75]"
                                : isDone
                                  ? "bg-[#E7F5EE] text-[#157347]"
                                  : "bg-[#F3F4F6] text-[#6B7280]"
                          }`}
                        >
                          {statusText}
                        </span>
                      </div>

                      <p
                        className={`text-[13px] leading-relaxed ${
                          isFail ? "font-medium text-[#B91C1C]" : "text-[#4B5563]"
                        }`}
                      >
                        {st?.error ?? st?.log ?? "대기 중"}
                      </p>

                      {/* Inline Intermediate Preview Output */}
                      {isDone && st?.previewText && (
                        <div className="surface-inset mt-2 flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 text-[13px]">
                          <div className="text-[#111827]">
                            <span className="mr-2 font-bold text-[#0F3D75]">결과</span>
                            {st.previewText}
                          </div>
                          {st.step === "TTS" && (
                            <button
                              type="button"
                              onClick={handleVoiceToggle}
                              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                                playingVoice
                                  ? "bg-[#0F3D75] text-white"
                                  : "bg-white text-[#0F3D75] ring-1 ring-[#0F3D75]/25 hover:bg-[#0F3D75]/10"
                              }`}
                            >
                              {playingVoice ? (
                                <>
                                  <Square className="h-3 w-3 fill-current" />
                                  <span>재생 중 · 정지</span>
                                </>
                              ) : (
                                <>
                                  <Play className="h-3 w-3" />
                                  <span>음성 미리듣기</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Metadata: Duration & KRW-first Cost */}
                  <div className="tnum flex shrink-0 items-center gap-3 pl-8 text-xs text-[#4B5563] sm:flex-col sm:items-end sm:gap-1 sm:pl-0">
                    <span className="font-semibold text-[#111827]">
                      {st && (isDone || isFail)
                        ? st.costUsd > 0
                          ? formatKrwWithUsd(st.costUsd)
                          : "무료"
                        : "—"}
                    </span>
                    <span className="text-[#6B7280]">
                      {st?.durationSec ? `소요 ${st.durationSec}초` : isRun ? "실행 중" : ""}
                      {st && st.attempts > 0 ? ` · 시도 ${st.attempts}회` : ""}
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Collapsible Raw Step Execution Log */}
      <section className="surface-panel overflow-hidden">
        <button
          type="button"
          aria-expanded={logsOpen}
          onClick={() => setLogsOpen((v) => !v)}
          className="flex w-full cursor-pointer items-center justify-between px-6 py-4 text-sm font-bold text-[#111827] hover:bg-[#F8FAFC]"
        >
          <span>상세 처리 로그</span>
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
                    <strong className="text-[#111827]">{meta?.label}</strong> · {stLabel} (시도{" "}
                    {s.attempts}회) — {s.error ?? s.log}
                  </span>
                  <span className="tnum text-[#4B5563]">
                    {s.costUsd > 0 ? formatKrwWithUsd(s.costUsd) : "무료"}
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
