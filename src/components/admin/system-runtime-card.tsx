"use client";

/**
 * [화면 S08 하위 컴포넌트] AI · 서버 런타임 진단 카드 (`SystemRuntimeCard`)
 *
 * - 관리자 설정(`/admin/settings`) 화면 상단에서 백엔드 런타임 상태를 실시간 점검하는 카드다.
 * - 연동 API (`@/lib/api/admin`):
 *   - `getAdminSystemStatusApi`: AI 실행 모드(LIVE/STUB), LLM·Kling 키 설정, FFmpeg/한글 폰트/자막 정렬/BGM,
 *     업로드 스토리지·디스크 여유 공간·스케줄러 워커 큐 현황 조회
 *   - `getKlingQuotaApi`: Kling 영상 생성 API 잔여 크레딧(유닛) 및 리소스 팩 정보 조회
 * - 설계 포인트:
 *   - 부모 화면이 초기 데이터를 프리페치해 전달(`initialStatus`/`initialQuota`)할 수도 있고,
 *     전달되지 않았거나 사용자가 새로고침 버튼을 누르면 카드가 직접 병렬 조회한다.
 *   - Kling 잔여 유닛 조회는 서버 상태 진단과 분리 실행하여, 외부 Kling API가 지연/실패해도
 *     로컬 서버(FFmpeg·스토리지·워커 큐) 진단 정보는 정상적으로 표시되도록 격리한다.
 */

import { Activity, Cpu, Film, HardDrive, RefreshCw, Server, Sparkles } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { getAdminSystemStatusApi, getKlingQuotaApi } from "@/lib/api/admin";
import type { KlingQuota, SystemRuntimeStatus } from "@/lib/api/types";

// ============================================================================
// 1. 런타임 지표 포맷터 유틸리티 (단위 테스트에서도 재사용)
// ============================================================================

/** 바이트 수를 사람이 읽기 쉬운 단위(B / KB / MB / GB / TB) 문자열로 변환한다. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value.toFixed(idx >= 2 ? 1 : 0)} ${units[idx]}`;
}

/**
 * 디스크 여유 공간 요약 포맷:
 * totalBytes === 0(조회 실패 폴백), 음수, NaN 입력 시 "확인 불가"를 반환하고,
 * 정상 범위에서는 여유 비율을 0~100%로 클램핑합니다.
 */
export function formatDiskFreeSummary(usableBytes: number, totalBytes: number): string {
  if (
    !Number.isFinite(totalBytes) ||
    totalBytes <= 0 ||
    !Number.isFinite(usableBytes) ||
    usableBytes < 0
  ) {
    return "확인 불가";
  }
  const clampedUsable = Math.min(usableBytes, totalBytes);
  const freePct = Math.min(100, Math.max(0, Math.round((clampedUsable / totalBytes) * 100)));
  return `${formatBytes(clampedUsable)} (${freePct}%)`;
}

/** Kling 잔여 유닛 API 호출 실패 시 화면에 표시할 안전한 기본 폴백 객체 */
const QUOTA_LOAD_FAILED: KlingQuota = {
  state: "ERROR",
  remainingUnits: 0,
  totalUnits: 0,
  packs: [],
  checkedAtKst: "",
  message: "남은 유닛을 불러오지 못했습니다.",
};

/** Kling 남은 유닛 표시 문구 (조회 실패·키 없음·비정상 수치 NaN은 상태 문구로) */
export function formatKlingQuota(quota: KlingQuota | null): { text: string; tone: "ok" | "warn" | "muted" } {
  if (!quota) return { text: "확인 중…", tone: "muted" };
  if (quota.state === "NOT_CONFIGURED") return { text: "키 없음", tone: "muted" };
  if (quota.state !== "OK") return { text: "조회 실패", tone: "warn" };
  if (!Number.isFinite(quota.remainingUnits) || !Number.isFinite(quota.totalUnits)) {
    return { text: "조회 실패", tone: "warn" };
  }
  if (quota.totalUnits <= 0) return { text: "사용 중인 패키지 없음", tone: "warn" };
  const clampedRemaining = Math.max(0, quota.remainingUnits);
  const remaining = Math.round(clampedRemaining * 10) / 10;
  const total = Math.round(quota.totalUnits * 10) / 10;
  const low = clampedRemaining < Math.max(30, quota.totalUnits * 0.1);
  return { text: `${remaining.toLocaleString("ko-KR")} / ${total.toLocaleString("ko-KR")} 유닛`, tone: low ? "warn" : "ok" };
}

// ============================================================================
// 2. 내부 상태 배지 컴포넌트
// ============================================================================

/** 정상(초록) / 주의·미준비(호박) 2가지 상태를 일관된 알약 배지로 표시한다. */
function StatusPill({ ok, okLabel, failLabel }: { ok: boolean; okLabel: string; failLabel: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold ${
        ok ? "bg-emerald-50 text-[#157347]" : "bg-amber-50 text-[#B45309]"
      }`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-[#157347]" : "bg-[#B45309]"}`}
      />
      {ok ? okLabel : failLabel}
    </span>
  );
}

// ============================================================================
// 3. AI · 서버 런타임 진단 카드 메인 컴포넌트
// ============================================================================

/**
 * 관리자용 AI·미디어 파이프라인·서버 자원 실시간 진단 카드
 *
 * @param isMockMode 로컬 목업 모드 여부 (`true`이면 백엔드 호출 없이 목업 안내 카드만 표시)
 * @param initialStatus 부모 페이지에서 프리페치한 런타임 상태 (선택)
 * @param initialQuota 부모 페이지에서 프리페치한 Kling 잔여 유닛 정보 (선택)
 * @param initialLoading 부모 프리페치 진행 중 여부
 * @param initialError 부모 프리페치 실패 메시지
 * @param skipInitialFetch 마운트 시 카드 자체 초기 API 호출 생략 여부 (부모가 fetch를 전담할 때 사용)
 * @param onRuntimeChange 최신 상태/할당량 갱신 시 부모에게 알리는 콜백 (예: 상단 배너 연동)
 */
export function SystemRuntimeCard({
  isMockMode,
  initialStatus,
  initialQuota,
  initialLoading = false,
  initialError = null,
  skipInitialFetch = false,
  onRuntimeChange,
}: {
  isMockMode: boolean;
  initialStatus?: SystemRuntimeStatus | null;
  initialQuota?: KlingQuota | null;
  initialLoading?: boolean;
  initialError?: string | null;
  skipInitialFetch?: boolean;
  onRuntimeChange?: (info: { status: SystemRuntimeStatus | null; quota: KlingQuota | null }) => void;
}) {
  const [fetchedStatus, setStatus] = useState<SystemRuntimeStatus | null>(null);
  const [selfLoading, setLoading] = useState(!isMockMode && !initialStatus && !skipInitialFetch);
  const [selfQuotaLoading, setQuotaLoading] = useState(!isMockMode && !initialQuota && !skipInitialFetch);
  const [fetchedError, setError] = useState<string | null>(null);
  const [fetchedQuota, setQuota] = useState<KlingQuota | null>(null);
  // 초기 마운트 useEffect가 불필요하게 재실행되지 않도록 초기 props 스냅샷을 ref로 고정
  const initialStatusRef = useRef(initialStatus);
  const initialQuotaRef = useRef(initialQuota);
  const skipInitialFetchRef = useRef(skipInitialFetch);

  // 사용자가 카드 내 새로고침으로 받은 최신 데이터를 우선하고, 없으면 부모 프리페치 데이터 사용
  const status = fetchedStatus ?? initialStatus ?? null;
  const quota = fetchedQuota ?? initialQuota ?? null;
  const error = selfLoading ? null : (fetchedError ?? (!status ? initialError : null));
  const loading = selfLoading || (!status && !error && initialLoading);
  const quotaLoading = selfQuotaLoading || (!quota && initialLoading);

  // 콜백 참조 변경으로 불필요한 알림 이펙트가 재실행되지 않도록 ref에 최신 핸들러 보관
  const onRuntimeChangeRef = useRef(onRuntimeChange);
  useEffect(() => {
    onRuntimeChangeRef.current = onRuntimeChange;
  }, [onRuntimeChange]);

  useEffect(() => {
    onRuntimeChangeRef.current?.({ status, quota });
  }, [status, quota]);

  // 동시/연속 새로고침 시 이전 지연 응답이 최신 상태를 덮어쓰지 못하도록 시퀀스 번호와 AbortController 관리
  const requestSeqRef = useRef(0);
  const quotaSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const refreshingRef = useRef(false);

  // 언마운트 시 진행 중인 네트워크 요청을 취소해 메모리 누수 및 상태 갱신 경고 방지
  useEffect(() => {
    return () => {
      refreshingRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  // 남은 유닛은 상태 진단과 따로 불러와서, 조회가 실패해도 다른 진단 정보는 그대로 보여 줌
  const loadQuota = useCallback(
    async (refresh: boolean, signal?: AbortSignal) => {
      if (isMockMode) return;
      const qSeq = ++quotaSeqRef.current;
      setQuotaLoading(true);
      try {
        const res = await getKlingQuotaApi(refresh, signal);
        if (qSeq === quotaSeqRef.current && !signal?.aborted) setQuota(res);
      } catch {
        if (qSeq === quotaSeqRef.current && !signal?.aborted) setQuota(QUOTA_LOAD_FAILED);
      } finally {
        if (qSeq === quotaSeqRef.current && !signal?.aborted) setQuotaLoading(false);
      }
    },
    [isMockMode],
  );

  /**
   * 수동 새로고침 핸들러: 서버 런타임 상태와 Kling 잔여 유닛(캐시 우회 강제 갱신)을 병렬 요청한다.
   * - `refreshingRef` 가드로 연타 시 중복 호출을 막고, 기존 요청은 `abort()`로 정리한다.
   */
  const fetchStatus = useCallback(async () => {
    if (isMockMode || refreshingRef.current) return;
    refreshingRef.current = true;
    const seq = ++requestSeqRef.current;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setError(null);
    const statusPromise = (async () => {
      try {
        const res = await getAdminSystemStatusApi(ctrl.signal);
        if (seq === requestSeqRef.current && !ctrl.signal.aborted) {
          setStatus(res);
        }
      } catch {
        if (seq === requestSeqRef.current && !ctrl.signal.aborted) {
          setError("서버 런타임 상태를 불러오지 못했습니다. 백엔드 연결을 확인해 주세요.");
        }
      } finally {
        if (seq === requestSeqRef.current && !ctrl.signal.aborted) {
          setLoading(false);
        }
      }
    })();
    try {
      await Promise.allSettled([statusPromise, loadQuota(true, ctrl.signal)]);
    } finally {
      refreshingRef.current = false;
    }
  }, [isMockMode, loadQuota]);

  // 마운트 시 부모로부터 전달받지 못한 항목(status/quota)만 선택적으로 초기 조회
  useEffect(() => {
    if (isMockMode || skipInitialFetchRef.current) return;
    const needQuota = !initialQuotaRef.current;
    const needStatus = !initialStatusRef.current;
    if (!needQuota && !needStatus) return;
    const seq = ++requestSeqRef.current;
    const qSeq = ++quotaSeqRef.current;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    if (needQuota) {
      (async () => {
        try {
          const q = await getKlingQuotaApi(false, ctrl.signal);
          if (qSeq === quotaSeqRef.current && !ctrl.signal.aborted) setQuota(q);
        } catch {
          if (qSeq === quotaSeqRef.current && !ctrl.signal.aborted) setQuota(QUOTA_LOAD_FAILED);
        } finally {
          if (qSeq === quotaSeqRef.current && !ctrl.signal.aborted) setQuotaLoading(false);
        }
      })();
    }
    if (needStatus) {
      (async () => {
        try {
          const res = await getAdminSystemStatusApi(ctrl.signal);
          if (seq === requestSeqRef.current && !ctrl.signal.aborted) {
            setStatus(res);
            setError(null);
          }
        } catch {
          if (seq === requestSeqRef.current && !ctrl.signal.aborted) {
            setError("서버 런타임 상태를 불러오지 못했습니다. 백엔드 연결을 확인해 주세요.");
          }
        } finally {
          if (seq === requestSeqRef.current && !ctrl.signal.aborted) {
            setLoading(false);
          }
        }
      })();
    }
    return () => {
      abortRef.current?.abort();
      ctrl.abort();
    };
  }, [isMockMode]);

  // 로컬 목업 모드에서는 백엔드 호출 대신 안내 카드만 표시
  if (isMockMode) {
    return (
      <div className="surface-panel space-y-2 p-5 text-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-[#0F3D75]" aria-hidden="true" />
            <h2 className="text-base font-bold text-[#0F172A]">AI · 서버 런타임 진단</h2>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-[#475569]">
            로컬 목업 모드
          </span>
        </div>
        <p className="text-xs text-[#475569]">
          실서버 연동 환경에서는 AI 실행 모드(테스트/실제 과금), 외부 API 연결 상태, 영상 합성 도구·한글 자막 폰트·배경음악 준비 상태 및 디스크 여유 공간을 실시간으로 진단합니다.
        </p>
      </div>
    );
  }

  const refreshing = loading || quotaLoading;
  const quotaDisplay = formatKlingQuota(quota);

  return (
    <div className="surface-panel space-y-4 p-6 text-sm">
      {/* 상단 헤더: AI 실행 모드 배지(LIVE/LLM실연동/STUB), 과금 상태, 서버 버전, 수동 새로고침 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Server className="h-4 w-4 text-[#0F3D75]" aria-hidden="true" />
          <h2 className="text-base font-bold text-[#0F172A]">AI · 서버 런타임 진단</h2>
          {status && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                status.aiMode === "live"
                  ? "bg-emerald-50 text-[#157347]"
                  : status.providers.llmMode === "live"
                    ? "bg-teal-50 text-teal-800"
                    : "bg-[#E8EFF8] text-[#0F3D75]"
              }`}
            >
              {status.aiMode === "live"
                ? "LIVE 실연동"
                : status.providers.llmMode === "live"
                  ? "LLM 실연동 · 영상 STUB"
                  : "STUB 테스트 모드"}
            </span>
          )}
          {status && (
            <span
              className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold ${
                status.aiMode === "live"
                  ? "bg-amber-50 text-[#92400E]"
                  : "bg-slate-100 text-[#475569]"
              }`}
            >
              {status.aiMode === "live" ? "영상 실과금 활성" : "영상 과금 없음"}
            </span>
          )}
          {status && (
            <span className="tnum text-xs text-[#64748B]">
              API {status.appVersion} · Java {status.javaVersion}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {status && (
            <span className="tnum hidden text-xs text-[#64748B] sm:inline">
              기준 {status.serverTimeKst} KST
            </span>
          )}
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void fetchStatus()}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-2.5 text-xs font-semibold text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-45 sm:h-8 sm:min-h-0"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>새로고침</span>
          </button>
        </div>
      </div>

      {/* 본문 상태 분기: 조회 오류 알림 / 초기 로딩 스켈레톤 / 3열 런타임 진단 카드 */}
      {error ? (
        <div role="alert" className="rounded-lg bg-red-50 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">
          {error}
        </div>
      ) : !status ? (
        <div role="status" aria-busy="true" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <span className="sr-only">서버 런타임 진단 정보를 불러오는 중입니다.</span>
          <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
          <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
          <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {/* 1. AI 엔진 · API 키 · Kling 잔여 유닛 및 생성 방식 */}
          <div className="space-y-2.5 rounded-xl border hairline bg-[#F8FAFC] p-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
              <Sparkles className="h-3.5 w-3.5 text-[#0F3D75]" aria-hidden="true" />
              <span>AI 엔진 · 키 상태</span>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="min-w-0 text-[#475569]">
                  대본 코치 ({status.providers.llmProvider === "ollama" ? "로컬 GPU" : status.providers.llmProvider})
                </span>
                <StatusPill
                  ok={status.providers.llmConfigured}
                  okLabel={status.providers.llmProvider === "ollama" ? "연결됨" : "키 설정됨"}
                  failLabel={status.providers.llmProvider === "ollama" ? "미실행" : "미설정"}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="min-w-0 text-[#475569]">
                  Kling 영상 ({status.providers.klingModel})
                </span>
                <StatusPill
                  ok={status.providers.klingConfigured}
                  okLabel="키 설정됨"
                  failLabel={
                    status.providers.klingAuthMode === "legacy-jwt-unsupported"
                      ? "4.0 Bearer 키 필요"
                      : "미설정"
                  }
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span
                  className="text-[#475569]"
                  title={
                    quota?.packs?.length
                      ? quota.packs
                          .map((p) => `${p.name} (${p.status}${p.expiresAtKst ? ` · ~${p.expiresAtKst}` : ""})`)
                          .join("\n")
                      : quota?.message
                  }
                >
                  Kling 남은 유닛
                </span>
                <span
                  className={`tnum font-semibold ${
                    quotaDisplay.tone === "ok"
                      ? "text-[#157347]"
                      : quotaDisplay.tone === "warn"
                        ? "text-[#B45309]"
                        : "text-[#64748B]"
                  }`}
                >
                  {quotaDisplay.text}
                </span>
              </div>
              {quota?.state === "OK" && (
                <p className="text-[0.6875rem] text-[#64748B]">최대 12시간 늦게 반영될 수 있어요 · 조회 {quota.checkedAtKst}</p>
              )}
              {quota?.state === "ERROR" && quota.message && (
                <p role="status" className="text-[0.6875rem] text-[#B45309]">
                  {quota.message}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="text-[#475569]">한국어 음성 · 립싱크</span>
                <StatusPill ok={true} okLabel="Kling 네이티브 통합" failLabel="미설정" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t hairline pt-1.5 text-[0.6875rem] text-[#64748B]">
                <span>영상 생성 방식</span>
                <span className="font-semibold text-[#0F3D75]">
                  {status.providers.klingContinuousMode === false
                    ? "5초 컷별 병렬"
                    : `연속 멀티샷 (최대 ${status.providers.klingMaxSingleClipSec ?? 30}초)`}
                </span>
              </div>
              <details className="pt-0.5 text-[0.6875rem] text-[#64748B]">
                <summary className="cursor-pointer select-none font-medium text-[#475569] hover:text-[#0F3D75]">
                  모델 · 인증 상세 보기
                </summary>
                <div className="mt-1.5 space-y-1 rounded-lg bg-white px-2.5 py-2 font-mono text-[0.6875rem] text-[#475569]">
                  <div>LLM: {status.providers.llmProvider} / {status.providers.llmModel}</div>
                  <div>Kling Auth: {status.providers.klingAuthMode || "none"}</div>
                  <div>Audio: {status.providers.nativeAudioMode || status.lipsyncMode}</div>
                </div>
              </details>
            </div>
          </div>

          {/* 2. FFmpeg 영상 합성 · 한글 폰트 · 자막 자동 정렬 · BGM 오디오 준비 상태 */}
          <div className="space-y-2.5 rounded-xl border hairline bg-[#F8FAFC] p-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
              <Cpu className="h-3.5 w-3.5 text-[#0F3D75]" aria-hidden="true" />
              <span>FFmpeg · 자막 정렬 · BGM</span>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="text-[#475569]">FFmpeg 영상 합성</span>
                <StatusPill ok={status.ffmpeg.available} okLabel="실행 가능" failLabel="미설치(스텁)" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="text-[#475569]">
                  한글 폰트 ({status.ffmpeg.fontPath ? status.ffmpeg.fontPath.split(/[/\\]/).pop() : "CJK"})
                </span>
                <StatusPill ok={status.ffmpeg.fontExists} okLabel="정상 인식" failLabel="기본 폴백" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="text-[#475569]">자막 자동 정렬</span>
                {(() => {
                  const alignMode = status.ffmpeg.subtitleAlignMode;
                  const alignReady =
                    alignMode === "whisper-gpu" ||
                    alignMode === "whisper-cpu" ||
                    alignMode === "ffmpeg-silencedetect";
                  const alignOkLabel =
                    alignMode === "whisper-gpu"
                      ? "Whisper GPU 정렬"
                      : alignMode === "whisper-cpu"
                        ? "Whisper CPU 정렬"
                        : "음성 구간 정렬";
                  return (
                    <StatusPill
                      ok={alignReady}
                      okLabel={alignOkLabel}
                      failLabel="균등 분배 폴백"
                    />
                  );
                })()}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="text-[#475569]">AI 맞춤 배경음악</span>
                {(() => {
                  const bgmMode = status.storage.bgmGenerationMode;
                  if (bgmMode === "musicgen-gpu" || status.storage.bgmAiReady) {
                    return <StatusPill ok={true} okLabel="MusicGen GPU 작곡" failLabel="미연결" />;
                  }
                  if (bgmMode === "custom-dir") {
                    return <StatusPill ok={true} okLabel="커스텀 음원 연동" failLabel="미연결" />;
                  }
                  return (
                    <span
                      className={`tnum font-semibold ${
                        status.storage.bgmReadyCount >= 3 ? "text-[#157347]" : "text-[#B45309]"
                      }`}
                    >
                      변주 생성 · {status.storage.bgmReadyCount} / 3 준비됨
                    </span>
                  );
                })()}
              </div>
              {status.ffmpeg.version && (
                <details className="border-t hairline pt-1.5 text-[0.6875rem] text-[#64748B]">
                  <summary className="cursor-pointer select-none font-medium text-[#475569] hover:text-[#0F3D75]">
                    FFmpeg 버전 상세 보기
                  </summary>
                  <p className="mt-1 break-all rounded-lg bg-white px-2.5 py-1.5 font-mono text-[0.6875rem] text-[#475569]">
                    {status.ffmpeg.version}
                  </p>
                </details>
              )}
            </div>
          </div>

          {/* 3. 업로드 스토리지 사용량 · 디스크 여유 공간 · 스케줄러 및 비동기 워커 큐 현황 */}
          <div className="space-y-2.5 rounded-xl border hairline bg-[#F8FAFC] p-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
              <HardDrive className="h-3.5 w-3.5 text-[#0F3D75]" aria-hidden="true" />
              <span>스토리지 · 워커 큐</span>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="text-[#475569]">업로드 사용량 ({status.storage.backend})</span>
                <span className="tnum font-semibold text-[#0F172A]">
                  {formatBytes(status.storage.uploadsBytes)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="text-[#475569]">디스크 여유 공간</span>
                <span className="tnum font-semibold text-[#334155]">
                  {formatDiskFreeSummary(status.storage.usableBytes, status.storage.totalBytes)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t hairline pt-1.5">
                <span className="inline-flex items-center gap-1 text-[#475569]">
                  <Activity className="h-3 w-3 text-[#0F3D75]" aria-hidden="true" />
                  <span>스케줄러</span>
                </span>
                <StatusPill ok={status.scheduler.enabled} okLabel="가동 중" failLabel="중지됨" />
              </div>
              <div className="tnum flex flex-wrap gap-2 text-[0.6875rem] text-[#475569]">
                <span>대기 {status.scheduler.queuedJobs}</span>
                <span>진행 {status.scheduler.runningJobs}</span>
                <span>완료 {status.scheduler.doneJobs}</span>
                <span className={status.scheduler.failedJobs > 0 ? "font-semibold text-[#C81E1E]" : ""}>
                  실패 {status.scheduler.failedJobs}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. v4.1 RTX 4090 시네마 TVCF 스튜디오 · 공모전 자동 검수 엔진 실시간 상태 */}
      {!error && status?.studio && (
        <div className="rounded-xl border hairline bg-[#F8FAFC] p-4">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
              <Film className="h-3.5 w-3.5 text-[#0F3D75]" aria-hidden="true" />
              <span>TVCF 시네마 스튜디오 · RTX 4090 무료 엔진</span>
            </div>
            <span className="tnum text-[0.6875rem] text-[#64748B]">
              1080p CAS {status.studio.upscale1080pEnabled ? "ON" : "OFF"} · 색보정{" "}
              {status.studio.defaultColorLook || "auto"} · 공모전 프리셋 {status.studio.contestPresetCount}종
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 border hairline">
              <span className="text-[#475569]">Remotion 모션</span>
              <StatusPill
                ok={status.studio.remotionReady}
                okLabel="렌더 활성"
                failLabel={status.studio.remotionConfigured ? "응답 없음" : "미설정"}
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 border hairline">
              <span className="text-[#475569]">RVM 인물 분리</span>
              <StatusPill
                ok={status.studio.rvmReady}
                okLabel="GPU 활성"
                failLabel={status.studio.rvmConfigured ? "응답 없음" : "미설정"}
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 border hairline">
              <span className="text-[#475569]">MMAudio Foley</span>
              <StatusPill
                ok={status.studio.foleyReady}
                okLabel="44.1kHz 대기"
                failLabel={status.studio.foleyConfigured ? "응답 없음" : "미설정"}
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 border hairline">
              <span className="min-w-0 truncate text-[#475569]" title={status.studio.visionModel}>
                Vision · 수험생 QA
              </span>
              <StatusPill
                ok={status.studio.visionQaReady}
                okLabel="자동 검수"
                failLabel={status.studio.visionQaEnabled ? "Ollama 대기" : "비활성"}
              />
            </div>
            {typeof status.studio.ttsVoiceoverConfigured === "boolean" && (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 border hairline sm:col-span-2 lg:col-span-4">
                <span className="text-[#475569]">Supertonic 3 방송 성우 (CPU ONNX · $0)</span>
                <StatusPill
                  ok={Boolean(status.studio.ttsVoiceoverReady)}
                  okLabel="성우 활성"
                  failLabel={status.studio.ttsVoiceoverConfigured ? "응답 없음" : "미설정"}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
