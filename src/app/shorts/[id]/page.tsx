"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Subtitles,
  Volume2,
  VolumeX,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CnsuLogo } from "@/components/ui/cnsu-logo";
import { ApiError } from "@/lib/api/client";
import { getPublicPublicationApi } from "@/lib/api/publications";
import type { PublicPublicationDetail } from "@/lib/api/types";
import { resolveMediaUrl } from "@/lib/config";
import { useAppStore } from "@/lib/mock-store";
import { copyToClipboard } from "@/lib/utils/clipboard";
import { formatDurationTimecode } from "@/lib/utils/date";
import { downloadVideoAsset } from "@/lib/utils/download";
import { hasRolePermission } from "@/lib/utils/permissions";
import {
  buildPublicEmbedCode,
  parsePositiveSafeId,
  sanitizeExternalHttpUrl,
  selectActiveCue,
  shouldIgnoreViewerShortcut,
} from "@/lib/utils/public-viewer";
import type { SubtitleStyleCode } from "@/types/domain";

function subtitleOverlayClass(style: SubtitleStyleCode): string {
  switch (style) {
    case "highlight_yellow":
      return "bg-black/75 text-[#FFE600] border border-[#FFE600]/40";
    case "navy_bar":
      return "bg-[#0F3D75]/92 text-white border border-white/25";
    default:
      return "bg-black/70 text-white border border-white/15";
  }
}

export default function PublicShortViewerPage() {
  const params = useParams<{ id: string }>();
  const rawId = params?.id ?? "";
  const numericId = parsePositiveSafeId(rawId);
  return <PublicShortViewerContent key={String(numericId)} numericId={numericId} />;
}

function PublicShortViewerContent({ numericId }: { numericId: number | null }) {

  const {
    currentUser,
    isMockMode,
    requests,
    publications,
    policy,
    resolveVideoDownloadUrl,
    showToast,
  } = useAppStore();
  const canDownloadPublicMp4 = hasRolePermission(currentUser?.role, "downloadMp4", policy);

  const [reloadSeq, setReloadSeq] = useState(0);
  const [fetched, setFetched] = useState<{
    id: number | null;
    seq: number;
    data: PublicPublicationDetail | null;
    error: string | null;
    errorKind: "not_found" | "network" | null;
  }>({ id: null, seq: -1, data: null, error: null, errorKind: null });

  const [showCaptions, setShowCaptions] = useState(true);
  const [muted, setMuted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [mediaErrorUrl, setMediaErrorUrl] = useState<string | null>(null);
  const [mediaDuration, setMediaDuration] = useState<{ url: string; sec: number } | null>(null);
  const [copiedMode, setCopiedMode] = useState<"link" | "embed" | null>(null);
  const [downloading, setDownloading] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const currentSecRef = useRef(0);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const mockDetail = useMemo<PublicPublicationDetail | null>(() => {
    if (!isMockMode || numericId === null) return null;
    const req = requests.find((r) => r.id === numericId && r.status === "PUBLISHED");
    if (!req) return null;
    const pub = publications.find((p) => p.requestId === numericId && p.status === "PUBLISHED");
    const ver = req.versions[req.versions.length - 1];
    return {
      publicationId: pub?.id ?? req.id,
      requestId: req.id,
      title: req.title,
      dept: req.dept,
      aspectRatio: req.aspectRatio ?? "16:9",
      resolution: ver?.resolution ?? req.resolution ?? "720p",
      durationSec: req.durationSec,
      version: ver?.version ?? req.currentVersion,
      publishedAt: pub?.publishedAt ?? req.updatedAt,
      externalUrl: pub?.externalUrl ?? null,
      videoUrl: ver?.videoUrl ?? null,
      thumbnailUrl: ver?.thumbnailUrl ?? req.thumbImageUrl ?? null,
      subtitleStyle: req.subtitleStyle,
      cues: (ver?.cues ?? []).map((c) => ({
        id: c.index,
        index: c.index,
        startSec: c.startSec,
        endSec: c.endSec,
        sceneLabel: c.sceneLabel,
        text: c.text,
      })),
      showAiWatermark: policy.enforceAiWatermark || req.showAiWatermark,
      aiWatermarkText: policy.aiWatermarkText,
    };
  }, [isMockMode, numericId, requests, publications, policy]);

  useEffect(() => {
    if (isMockMode || numericId === null) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await getPublicPublicationApi(numericId);
        if (!cancelled) {
          setFetched({
            id: numericId,
            seq: reloadSeq,
            data: res,
            error: null,
            errorKind: null,
          });
        }
      } catch (err) {
        if (!cancelled) {
          const isNotFoundErr =
            err instanceof ApiError &&
            (err.status === 404 || err.status === 400 || err.status === 403);
          setFetched({
            id: numericId,
            seq: reloadSeq,
            data: null,
            errorKind: isNotFoundErr ? "not_found" : "network",
            error: isNotFoundErr
              ? "공개 배포된 입시 홍보영상을 찾을 수 없습니다."
              : "일시적인 연결 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isMockMode, numericId, reloadSeq]);

  const loading =
    !isMockMode && numericId !== null && (fetched.id !== numericId || fetched.seq !== reloadSeq);
  const data = isMockMode ? mockDetail : fetched.id === numericId ? fetched.data : null;
  const networkError =
    !isMockMode && !loading && fetched.id === numericId && fetched.errorKind === "network";
  const notFound =
    numericId === null || (!loading && !networkError && !data);

  const resolvedVideoUrl = data?.videoUrl ? resolveMediaUrl(data.videoUrl) : null;
  const resolvedPosterUrl = data?.thumbnailUrl
    ? (resolveMediaUrl(data.thumbnailUrl) ?? undefined)
    : undefined;
  const safeExternalUrl = sanitizeExternalHttpUrl(data?.externalUrl);
  const isFallbackActive = !resolvedVideoUrl || mediaErrorUrl === resolvedVideoUrl;
  const hasRealVideoLoaded = Boolean(
    !isFallbackActive && resolvedVideoUrl && mediaDuration?.url === resolvedVideoUrl && mediaDuration.sec > 0,
  );
  const durationSec = hasRealVideoLoaded
    ? (mediaDuration as { url: string; sec: number }).sec
    : (data?.durationSec ?? 20);

  // Fallback simulation timer when Mock mode, null videoUrl, or Stub MP4 decode fails (React 19 StrictMode pure)
  useEffect(() => {
    if (!isFallbackActive || !playing) return;
    const timer = window.setInterval(() => {
      const next = +(currentSecRef.current + 0.25).toFixed(2);
      if (next >= durationSec) {
        currentSecRef.current = durationSec;
        setCurrentSec(durationSec);
        setPlaying(false);
        return;
      }
      currentSecRef.current = next;
      setCurrentSec(next);
    }, 250);
    return () => window.clearInterval(timer);
  }, [isFallbackActive, playing, durationSec]);

  const togglePlay = useCallback(() => {
    if (isFallbackActive || !videoRef.current) {
      if (!playing && currentSecRef.current >= durationSec) {
        currentSecRef.current = 0;
        setCurrentSec(0);
      }
      setPlaying((prev) => !prev);
      return;
    }
    const v = videoRef.current;
    if (v.paused) {
      if (currentSecRef.current >= durationSec) {
        currentSecRef.current = 0;
        setCurrentSec(0);
        v.currentTime = 0;
      }
      void v.play().catch((err: unknown) => {
        const errName = err instanceof Error ? err.name : "";
        if ((v.error || errName === "NotSupportedError") && resolvedVideoUrl) {
          setMediaErrorUrl(resolvedVideoUrl);
          setPlaying(true);
        } else if (errName !== "AbortError") {
          setPlaying(false);
        }
      });
    } else {
      v.pause();
    }
  }, [isFallbackActive, playing, durationSec, resolvedVideoUrl]);

  const seekTo = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(durationSec, sec));
      currentSecRef.current = clamped;
      setCurrentSec(clamped);
      if (!isFallbackActive && videoRef.current) {
        videoRef.current.currentTime = clamped;
      }
    },
    [durationSec, isFallbackActive],
  );

  // Keyboard shortcuts (Space: play/pause, M: mute, C: captions — modifier & interactive control guarded)
  useEffect(() => {
    if (!data) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (shouldIgnoreViewerShortcut(e)) return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        setMuted((prev) => {
          const next = !prev;
          if (videoRef.current) videoRef.current.muted = next;
          return next;
        });
      } else if (!hasRealVideoLoaded && (e.key === "c" || e.key === "C")) {
        e.preventDefault();
        setShowCaptions((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [data, togglePlay, hasRealVideoLoaded]);

  const activeCue = useMemo(
    () => selectActiveCue(data?.cues ?? [], currentSec),
    [data, currentSec],
  );

  const scheduleCopiedReset = (mode: "link" | "embed") => {
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    setCopiedMode(mode);
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedMode(null);
      copiedTimerRef.current = null;
    }, 2000);
  };

  const handleCopyShareLink = async () => {
    const shareUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${window.location.pathname}`
        : (safeExternalUrl ?? "");
    const ok = await copyToClipboard(shareUrl);
    if (ok) {
      scheduleCopiedReset("link");
      showToast("공유 페이지 링크를 복사했습니다.");
    } else {
      showToast("링크 복사에 실패했습니다.", { type: "error" });
    }
  };

  const handleCopyEmbedCode = async () => {
    if (!data) return;
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://admission-shorts-studio.vercel.app";
    const embed = buildPublicEmbedCode(origin, data.requestId, data.title, data.aspectRatio);
    const ok = await copyToClipboard(embed);
    if (ok) {
      scheduleCopiedReset("embed");
      showToast("홈페이지 삽입용 iframe 코드를 복사했습니다.");
    } else {
      showToast("임베드 코드 복사에 실패했습니다.", { type: "error" });
    }
  };

  const handleDownload = async () => {
    if (!data || (!data.videoUrl && !isMockMode) || downloading) return;
    setDownloading(true);
    try {
      let resolvedUrl = resolveMediaUrl(data.videoUrl);
      if (!isMockMode && currentUser) {
        const linkRes = await resolveVideoDownloadUrl(data.requestId, data.version);
        if (!linkRes.ok) {
          showToast(linkRes.error, { type: "error" });
          return;
        }
        resolvedUrl = resolveMediaUrl(linkRes.downloadUrl) ?? resolvedUrl;
      }
      await downloadVideoAsset({
        title: data.title,
        dept: data.dept,
        durationSec: data.durationSec,
        version: data.version,
        videoUrl: resolvedUrl ?? undefined,
        aspectRatio: data.aspectRatio,
        allowClientFallback: isMockMode,
      });
      showToast("MP4 파일 다운로드를 시작했습니다.");
    } catch {
      showToast("다운로드할 영상 파일을 찾지 못했습니다.", { type: "error" });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-[#0F172A]">
      {/* Institutional Public Header */}
      <header className="sticky top-0 z-20 border-b hairline bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <CnsuLogo className="h-8 w-8" />
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-[#0F3D75]">충남도립대학교</div>
              <div className="truncate text-[11px] text-[#64748B]">공식 AI 입시 홍보영상</div>
            </div>
          </div>
          <Link
            href="/"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 text-xs font-semibold text-[#334155] hover:bg-[#F1F5F9]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>제작 포털</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        {loading ? (
          <div role="status" aria-busy="true" className="space-y-4">
            <span className="sr-only">공개 영상을 불러오는 중입니다.</span>
            <div className="h-[380px] animate-pulse rounded-2xl bg-slate-200/80" />
            <div className="h-24 animate-pulse rounded-xl bg-white" />
          </div>
        ) : networkError ? (
          <div role="alert" className="surface-panel mx-auto max-w-lg space-y-4 p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-[#B45309]">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="text-lg font-bold text-[#0F172A]">영상을 불러오지 못했습니다</h1>
            <p className="text-sm leading-relaxed text-[#475569]">
              {fetched.error ?? "일시적인 연결 오류가 발생했습니다. 잠시 후 다시 시도해 주세요."}
            </p>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReloadSeq((prev) => prev + 1)}
                className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-4 text-sm font-semibold text-white hover:bg-[#0B2E59]"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>다시 시도</span>
              </button>
              <Link
                href="/"
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#334155] hover:bg-[#F8FAFC]"
              >
                포털 홈으로
              </Link>
            </div>
          </div>
        ) : notFound || !data ? (
          <div className="surface-panel mx-auto max-w-lg space-y-4 p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-[#64748B]">
              <ShieldCheck className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="text-lg font-bold text-[#0F172A]">공개되지 않은 영상입니다</h1>
            <p className="text-sm leading-relaxed text-[#475569]">
              요청하신 영상은 아직 검수·배포 전이거나 비공개 상태입니다.
              <br />
              입학홍보처에서 최종 배포 완료한 영상만 외부 공개 링크로 열람할 수 있습니다.
            </p>
            <div className="pt-2">
              <Link
                href="/"
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0F3D75] px-4 text-sm font-semibold text-white hover:bg-[#0B2E59]"
              >
                포털 홈으로 이동
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Video Stage */}
            <div className="space-y-4 lg:col-span-7">
              <div
                data-surface="dark"
                className="overflow-hidden rounded-2xl bg-[#0B1324] shadow-md"
              >
                <div className="relative flex items-center justify-center p-3 sm:p-5">
                  <div
                    className={`relative overflow-hidden rounded-xl bg-black ${
                      data.aspectRatio === "9:16"
                        ? "aspect-[9/16] w-full max-w-[320px]"
                        : "aspect-video w-full"
                    }`}
                  >
                    {resolvedVideoUrl && !isFallbackActive ? (
                      <video
                        ref={videoRef}
                        src={resolvedVideoUrl}
                        poster={resolvedPosterUrl}
                        playsInline
                        preload="metadata"
                        muted={muted}
                        onLoadedMetadata={(e) => {
                          const dur = e.currentTarget.duration;
                          if (Number.isFinite(dur) && dur > 0) {
                            setMediaDuration({ url: resolvedVideoUrl, sec: +dur.toFixed(1) });
                          }
                        }}
                        onPlay={() => setPlaying(true)}
                        onPause={() => setPlaying(false)}
                        onEnded={() => setPlaying(false)}
                        onTimeUpdate={(e) => {
                          currentSecRef.current = e.currentTarget.currentTime;
                          setCurrentSec(e.currentTarget.currentTime);
                        }}
                        onError={() => {
                          setMediaErrorUrl(resolvedVideoUrl);
                          setPlaying(false);
                        }}
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#0F3D75] via-[#1B365D] to-[#0B1324] px-6 text-center text-white">
                        <CnsuLogo inverted className="mb-3 h-12 w-12" />
                        <div className="text-xs font-medium text-sky-200">{data.dept}</div>
                        <div className="mt-1 text-base font-bold leading-snug">{data.title}</div>
                        <div className="mt-3 rounded-full bg-white/15 px-3 py-1 text-[11px] text-white/90">
                          미리보기 모드 ({data.resolution} · {data.aspectRatio} · {data.durationSec}초)
                        </div>
                      </div>
                    )}

                    {/* AI Basic Act Article 31 Watermark (실합성 MP4는 FFmpeg 소각 워터마크가 포함되므로 폴백 모드에서만 HTML 표시) */}
                    {!hasRealVideoLoaded && data.showAiWatermark && data.aiWatermarkText && (
                      <div className="pointer-events-none absolute right-2.5 top-2.5 max-w-[78%] rounded-md bg-black/55 px-2.5 py-1 text-[10px] font-medium text-white/95 backdrop-blur-xs">
                        {data.aiWatermarkText}
                      </div>
                    )}

                    {/* Synchronized Korean Subtitle Overlay (실합성 MP4는 FFmpeg 자막이 이미 소각되므로 폴백 모드에서만 HTML 표시) */}
                    {!hasRealVideoLoaded && showCaptions && data.subtitleStyle !== "none" && activeCue?.text && (
                      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex justify-center">
                        <div
                          className={`max-w-[92%] rounded-lg px-3 py-1.5 text-center text-xs font-semibold leading-snug shadow sm:text-sm ${subtitleOverlayClass(data.subtitleStyle)}`}
                        >
                          {activeCue.text}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Custom Accessible Playback Controls */}
                <div className="border-t border-white/10 bg-[#0F172A] px-4 py-3 text-white">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={togglePlay}
                      aria-label={playing ? "일시정지" : "재생"}
                      className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#0F3D75] text-white hover:bg-[#164E94]"
                    >
                      {playing ? (
                        <Pause className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Play className="h-4 w-4 translate-x-0.5" aria-hidden="true" />
                      )}
                    </button>

                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span className="tnum shrink-0 text-xs text-slate-300">
                        {formatDurationTimecode(Math.floor(currentSec))}
                      </span>
                      <input
                        type="range"
                        aria-label="영상 재생 위치"
                        min={0}
                        max={durationSec}
                        step={0.25}
                        value={Math.min(currentSec, durationSec)}
                        onChange={(e) => seekTo(Number(e.target.value))}
                        className="h-1.5 w-full cursor-pointer accent-sky-400"
                      />
                      <span className="tnum shrink-0 text-xs text-slate-400">
                        {formatDurationTimecode(durationSec)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setMuted((prev) => {
                          const next = !prev;
                          if (videoRef.current) videoRef.current.muted = next;
                          return next;
                        });
                      }}
                      aria-label={muted ? "음소거 해제" : "음소거"}
                      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-200 hover:bg-white/10"
                    >
                      {muted ? (
                        <VolumeX className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Volume2 className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>

                    {hasRealVideoLoaded ? (
                      <span
                        title="최종 배포 MP4에 한글 자막이 포함되어 있습니다."
                        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-white/10 px-2.5 text-xs font-medium text-slate-200"
                      >
                        <Subtitles className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>자막 포함</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowCaptions((prev) => !prev)}
                        aria-label={showCaptions ? "자막 끄기" : "자막 켜기"}
                        aria-pressed={showCaptions}
                        className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-xs font-semibold ${
                          showCaptions
                            ? "bg-white/20 text-white"
                            : "bg-white/5 text-slate-400 hover:bg-white/10"
                        }`}
                      >
                        <Subtitles className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>자막</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* AI Basic Act Compliance Notice */}
              {data.showAiWatermark && (
                <div className="flex items-start gap-2.5 rounded-xl border border-sky-200/80 bg-sky-50/70 px-4 py-3 text-xs text-[#0F3D75]">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <div>
                    <span className="font-bold">2026 「AI 기본법」 제31조 고지:</span>{" "}
                    <span>{data.aiWatermarkText}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Metadata, Share & Interactive Transcript */}
            <div className="space-y-4 lg:col-span-5">
              <div className="surface-panel space-y-4 p-5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="rounded-full bg-[#E8EFF8] px-2.5 py-0.5 font-semibold text-[#0F3D75]">
                      {data.dept}
                    </span>
                    <span className="tnum rounded-full bg-slate-100 px-2 py-0.5 font-medium text-[#475569]">
                      {data.resolution} · {data.aspectRatio} · {data.durationSec}초
                    </span>
                    <span className="tnum rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-[#157347]">
                      v{data.version} 공식 배포
                    </span>
                  </div>
                  <h1 className="text-xl font-bold leading-snug text-[#0F172A]">{data.title}</h1>
                  {data.publishedAt && (
                    <p className="tnum text-xs text-[#64748B]">게시 일시: {data.publishedAt} (KST)</p>
                  )}
                </div>

                {/* Share & Embed Actions */}
                <div className="flex flex-wrap gap-2 border-t hairline pt-4 text-xs">
                  <button
                    type="button"
                    onClick={handleCopyShareLink}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-3.5 font-semibold text-white hover:bg-[#0B2E59]"
                  >
                    {copiedMode === "link" ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>링크 복사됨</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>공유 링크 복사</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyEmbedCode}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                  >
                    {copiedMode === "embed" ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#157347]" aria-hidden="true" />
                        <span className="text-[#157347]">코드 복사됨</span>
                      </>
                    ) : (
                      <>
                        <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>임베드 코드</span>
                      </>
                    )}
                  </button>

                  {canDownloadPublicMp4 && (data.videoUrl || isMockMode) && (
                    <button
                      type="button"
                      disabled={downloading}
                      onClick={handleDownload}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3 font-semibold text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-45"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>MP4 저장</span>
                    </button>
                  )}
                </div>

                {safeExternalUrl && (
                  <div className="rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs text-[#475569]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#334155]">홈페이지 대표 주소</span>
                      <a
                        href={safeExternalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[#0F3D75] hover:underline"
                      >
                        <span className="max-w-[200px] truncate">{safeExternalUrl}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                )}
              </div>

              {/* Interactive Subtitle Transcript */}
              <div className="surface-panel space-y-3 p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#0F172A]">장면별 자막 안내</h2>
                  <span className="text-[11px] text-[#64748B]">클릭 시 해당 구간 이동</span>
                </div>
                {data.cues.length === 0 ? (
                  <p className="py-4 text-center text-xs text-[#64748B]">등록된 자막 구간이 없습니다.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {data.cues.map((cue, idx) => {
                      const isCurrent = activeCue === cue;
                      return (
                        <li key={cue.index ?? cue.id ?? idx}>
                          <button
                            type="button"
                            onClick={() => seekTo(cue.startSec)}
                            className={`flex w-full cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-left text-xs transition ${
                              isCurrent
                                ? "border-[#0F3D75] bg-[#E8EFF8]/70 text-[#0F172A]"
                                : "border-transparent bg-[#F8FAFC] text-[#334155] hover:border-slate-200"
                            }`}
                          >
                            <span className="tnum shrink-0 rounded bg-white px-1.5 py-0.5 text-[11px] font-semibold text-[#0F3D75]">
                              {formatDurationTimecode(cue.startSec)}
                            </span>
                            <span className="leading-relaxed">{cue.text}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
