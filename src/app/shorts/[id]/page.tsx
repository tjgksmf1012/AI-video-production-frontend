"use client";

/**
 * 대외 공개 쇼츠 뷰어 화면(`/shorts/[id]`).
 *
 * - 전체 시스템에서의 역할:
 *   S07 배포 관리(`/publications`)에서 공개(`PUBLISHED`) 처리된 대학 입시 홍보영상을
 *   수험생·학부모·외부 방문자가 **로그인 없이** 시청하고, 카카오톡·모바일 공유 및 입학처 상담으로
 *   바로 이어갈 수 있도록 제공하는 대외 공식 뷰어이다.
 * - URL 파라미터:
 *   - 경로 파라미터 `[id]`: 양의 정수 요청 ID(`parsePositiveSafeId`로 검증).
 *     미공개·삭제·존재하지 않는 ID는 404 안내 + 다른 공개 홍보영상 추천 카드를 표시한다.
 * - 역할별 동작(비로그인 외부 방문자 vs 로그인 교직원 `isStaff`):
 *   - 비로그인 수험생·학부모: 내부 태그를 제거한 공개 제목(`cleanPublicTitle`), 입학처 홈페이지/모집요강/입학상담 전화/전액장학금 CTA,
 *     모바일 Web Share API 공유(데스크톱은 링크 복사), 장면별 자막 클릭 이동, 다른 공개 영상 이어보기 제공.
 *   - 로그인 교직원(`isStaff`): 원본 관리 제목, 해상도·비율·버전 배지, 홈페이지 삽입용 `<iframe>` 임베드 코드 복사,
 *     정책 허용 시(`downloadMp4`) MP4 다운로드, 대표 URL 확인, 제작 포털(`/`) 복귀 버튼 추가 노출.
 * - 핵심 UX · 접근성 · 법령 준수 규칙:
 *   1) **실영상 재생 + 자막 미리보기 폴백**: 목업 모드·영상 URL 없음·브라우저 디코드 실패 시 0.25초 시뮬레이션 타이머로
 *      자막 레일과 인터랙티브 대본 탐색이 끊김 없이 동작하며, 오류 시 '영상 다시 불러오기' 재시도를 제공한다.
 *   2) **CSP 호환 WebVTT Blob URL**: `data:` URI 차단 CSP를 준수하기 위해 `Blob` URL로 `<track>`을 연결하고,
 *      이미 영상에 소각(burn-in)된 자막과 이중 표시되지 않도록 `track.mode = "hidden"`으로 유지한다.
 *   3) **2026 「AI 기본법」 제31조 고지**: 정책상 AI 워터마크 고지가 켜진 영상은 플레이어 하단에 공식 고지 배너를 상시 표시한다.
 *   4) **크로스브라우저 전체화면**: 표준 Fullscreen API(컨테이너 기준, 자막·컨트롤 포함)를 우선 시도하고,
 *      iOS Safari 등 미지원 환경에서는 `<video>.webkitEnterFullscreen()`으로 안전 폴백한다.
 *   5) **키보드 단축키 & 터치 접근성**: `Space`(재생/일시정지), `M`(음소거), `C`(폴백 모드 자막 토글) 지원 및
 *      모든 주요 터치 타깃 최소 44×44px 확보.
 */
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Film,
  Maximize2,
  Pause,
  Phone,
  Play,
  RefreshCw,
  Share2,
  ShieldCheck,
  Subtitles,
  Volume2,
  VolumeX,
} from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CnsuLogo } from "@/components/ui/cnsu-logo";
import { ApiError } from "@/lib/api/client";
import { getPublicPublicationApi, listPublicPublicationsApi } from "@/lib/api/publications";
import type { PublicPublicationDetail } from "@/lib/api/types";
import { cleanPublicTitle, PORTAL_META, resolveMediaUrl } from "@/lib/config";
import {
  useAdminDomain,
  useAppActions,
  useAuthPolicy,
  useRequestsStore,
  useToast,
} from "@/lib/mock-store";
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

// ==========================================================================
// 1. 공개 뷰어 포맷팅 헬퍼 및 페이지 엔트리(PublicShortViewerPage)
// ==========================================================================

/** 폴백 자막 레일에 적용할 자막 스타일별 Tailwind 클래스 반환 */
function subtitleBarTone(style: SubtitleStyleCode): string {
  switch (style) {
    case "highlight_yellow":
      return "inline-block rounded-md bg-[#FACC15] px-2.5 py-0.5 font-bold text-[#111827]";
    case "navy_bar":
      return "inline-block rounded-md bg-[#0F3D75] px-2.5 py-0.5 text-white";
    default:
      return "text-white";
  }
}

/** ISO 날짜 문자열(`YYYY-MM-DD...`)을 외부 방문자용 한글 게시일 문구로 변환한다. */
function formatKoreanPublishedDate(raw?: string | null): string | null {
  if (!raw) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
  if (!match) return raw;
  return `${match[1]}년 ${Number(match[2])}월 ${Number(match[3])}일 게시`;
}

/**
 * `/shorts/[id]` 최상위 페이지 컴포넌트.
 * `key={String(numericId)}`를 부여해 추천 영상 클릭 등으로 다른 영상으로 전환할 때
 * 플레이어 재생 시간·에러 상태·로딩 상태를 깔끔하게 초기화한다.
 */
export default function PublicShortViewerPage() {
  const params = useParams<{ id: string }>();
  const rawId = params?.id ?? "";
  const numericId = parsePositiveSafeId(rawId);
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F6F8FA]" />}>
      <PublicShortViewerContent key={String(numericId)} numericId={numericId} />
    </Suspense>
  );
}

// ==========================================================================
// 2. 상태 관리 · 전체화면 감지 · 무인증 공개 API 조회(PublicShortViewerContent)
// ==========================================================================

/** 대외 공개 쇼츠 뷰어 본문 컴포넌트 */
function PublicShortViewerContent({ numericId }: { numericId: number | null }) {
  const searchParams = useSearchParams();
  const isEmbed = searchParams.get("embed") === "1";
  const { hydrated, currentUser, isMockMode, policy } = useAuthPolicy();
  const { requests } = useRequestsStore();
  const { publications } = useAdminDomain();
  const { resolveVideoDownloadUrl } = useAppActions();
  const { showToast } = useToast();
  const isStaff = Boolean(hydrated && currentUser);
  const canDownloadPublicMp4 = hasRolePermission(currentUser?.role, "downloadMp4", policy);

  const [reloadSeq, setReloadSeq] = useState(0);
  const [fetched, setFetched] = useState<{
    id: number | null;
    seq: number;
    data: PublicPublicationDetail | null;
    error: string | null;
    errorKind: "not_found" | "network" | null;
  }>({ id: null, seq: -1, data: null, error: null, errorKind: null });

  const [publicCatalog, setPublicCatalog] = useState<PublicPublicationDetail[]>([]);
  const [showCaptions, setShowCaptions] = useState(true);
  const [muted, setMuted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [mediaErrorUrl, setMediaErrorUrl] = useState<string | null>(null);
  const [mediaDuration, setMediaDuration] = useState<{ url: string; sec: number } | null>(null);
  const [copiedMode, setCopiedMode] = useState<"link" | "embed" | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<HTMLTrackElement | null>(null);
  const currentSecRef = useRef(0);
  const copiedTimerRef = useRef<number | null>(null);
  const downloadingRef = useRef(false);
  const catalogLoadedRef = useRef(false);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  // 표준 + WebKit 전체화면 전환 이벤트를 구독해 버튼 aria-pressed/툴팁 상태를 동기화
  useEffect(() => {
    if (typeof document === "undefined") return;
    const syncFullscreen = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener("fullscreenchange", syncFullscreen);
    document.addEventListener("webkitfullscreenchange", syncFullscreen as EventListener);
    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreen);
      document.removeEventListener("webkitfullscreenchange", syncFullscreen as EventListener);
    };
  }, []);

  // 목업 모드 전용: 스토어의 PUBLISHED 요청·배포 이력을 백엔드 공개 상세 응답 형식으로 조립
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
        speaker: c.speaker ?? null,
        text: c.text,
      })),
      showAiWatermark: policy.enforceAiWatermark || req.showAiWatermark,
      aiWatermarkText: policy.aiWatermarkText,
    };
  }, [isMockMode, numericId, requests, publications, policy]);

  // 하단 '다른 입시 홍보영상 이어보기' 및 404 추천 카드용 공개 카탈로그 1회 로드
  useEffect(() => {
    if (isMockMode || catalogLoadedRef.current) return;
    const controller = new AbortController();
    let cancelled = false;
    (async () => {
      const list = await listPublicPublicationsApi(controller.signal);
      if (!cancelled) {
        if (list.length > 0) catalogLoadedRef.current = true;
        setPublicCatalog(list);
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isMockMode, reloadSeq]);

  // 실서버 모드에서 무인증 공개 단건 API 조회 (400/403/404 미공개와 일시 네트워크 오류를 구분)
  useEffect(() => {
    if (isMockMode || numericId === null) return;
    const controller = new AbortController();
    let cancelled = false;
    (async () => {
      try {
        const res = await getPublicPublicationApi(numericId, controller.signal);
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
        if (!cancelled && !controller.signal.aborted) {
          const isNotFoundErr =
            err instanceof ApiError &&
            (err.status === 404 || err.status === 400 || err.status === 403);
          setFetched({
            id: numericId,
            seq: reloadSeq,
            data: null,
            errorKind: isNotFoundErr ? "not_found" : "network",
            error: isNotFoundErr
              ? "주소가 변경되었거나 아직 공개 준비 중인 입시 안내 영상입니다."
              : "일시적인 연결 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isMockMode, numericId, reloadSeq]);

  // 목업 모드 전용: 스토어의 PUBLISHED 요청들을 추천 카탈로그로 변환해 오프라인 시연에서도 이어보기 노출
  const mockCatalog = useMemo<PublicPublicationDetail[]>(() => {
    if (!isMockMode) return [];
    return requests
      .filter((r) => r.status === "PUBLISHED")
      .map((req) => {
        const pub = publications.find((p) => p.requestId === req.id && p.status === "PUBLISHED");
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
            speaker: c.speaker ?? null,
            text: c.text,
          })),
          showAiWatermark: policy.enforceAiWatermark || req.showAiWatermark,
          aiWatermarkText: policy.aiWatermarkText,
        };
      });
  }, [isMockMode, requests, publications, policy]);

  const loading = isMockMode
    ? !hydrated
    : numericId !== null && (fetched.id !== numericId || fetched.seq !== reloadSeq);
  const data = isMockMode ? mockDetail : fetched.id === numericId ? fetched.data : null;
  const networkError =
    !isMockMode && !loading && fetched.id === numericId && fetched.errorKind === "network";
  const notFound = numericId === null || (!loading && !networkError && !data);

  // 비로그인 외부 방문자에게는 내부 관리 접두어를 제거한 깔끔한 대외 공개 제목을 노출
  const displayTitle = useMemo(() => {
    if (!data) return "";
    return isStaff ? data.title : cleanPublicTitle(data.title);
  }, [data, isStaff]);

  // 클라이언트 전환(추천 영상 클릭 등) 시에도 브라우저 탭 제목을 현재 영상에 맞춰 동기화
  useEffect(() => {
    if (displayTitle) {
      document.title = `${displayTitle} | ${PORTAL_META.universityName} 입시 홍보영상`;
    } else if (notFound) {
      document.title = `입시 홍보영상 안내 | ${PORTAL_META.universityName}`;
    }
  }, [displayTitle, notFound]);

  const relatedVideos = useMemo(() => {
    const source = isMockMode ? mockCatalog : publicCatalog;
    return source
      .filter((item) => !data || item.requestId !== data.requestId)
      .slice(0, 3);
  }, [isMockMode, mockCatalog, publicCatalog, data]);

  // ==========================================================================
  // 3. 재생 엔진 · 폴백 타이머 · 탐색 · 크로스브라우저 전체화면 · 음소거 컨트롤
  // ==========================================================================

  const resolvedVideoUrl = data?.videoUrl ? resolveMediaUrl(data.videoUrl) : null;
  const resolvedPosterUrl = data?.thumbnailUrl
    ? (resolveMediaUrl(data.thumbnailUrl) ?? undefined)
    : undefined;
  const safeExternalUrl = sanitizeExternalHttpUrl(data?.externalUrl);
  // 실영상 URL이 없거나 브라우저 재생 오류가 난 경우 자막 시뮬레이션 폴백 모드로 전환
  const isFallbackActive = !resolvedVideoUrl || mediaErrorUrl === resolvedVideoUrl;
  const hasRealVideoLoaded = Boolean(
    !isFallbackActive &&
      resolvedVideoUrl &&
      mediaDuration?.url === resolvedVideoUrl &&
      mediaDuration.sec > 0,
  );
  const durationSec = hasRealVideoLoaded
    ? (mediaDuration as { url: string; sec: number }).sec
    : (data?.durationSec ?? 20);

  // 자막 시뮬레이션 폴백 타이머: 목업 모드·videoUrl 없음·브라우저 MP4 디코드 실패 시 0.25초 단위로 재생 시각 진행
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

  /** 재생/일시정지를 토글한다. 끝까지 재생된 상태라면 0초로 되감은 뒤 다시 시작한다. */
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
        if (v.readyState > 0) {
          try {
            v.currentTime = 0;
          } catch {
            // WebKit 메타데이터 미로딩 상태의 InvalidStateError 방어
          }
        }
      }
      void v.play().catch((err: unknown) => {
        const errName = err instanceof Error ? err.name : "";
        if ((v.error || errName === "NotSupportedError") && resolvedVideoUrl) {
          setMediaErrorUrl(resolvedVideoUrl);
          setPlaying(false);
        } else if (errName !== "AbortError") {
          setPlaying(false);
        }
      });
    } else {
      v.pause();
    }
  }, [isFallbackActive, playing, durationSec, resolvedVideoUrl]);

  /** 지정한 초 위치로 재생 헤드를 이동한다(시크바·자막 큐 클릭 공용). */
  const seekTo = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(durationSec, sec));
      currentSecRef.current = clamped;
      setCurrentSec(clamped);
      if (!isFallbackActive && videoRef.current && videoRef.current.readyState > 0) {
        try {
          videoRef.current.currentTime = clamped;
        } catch {
          // WebKit 메타데이터 미로딩 상태의 InvalidStateError 방어
        }
      }
    },
    [durationSec, isFallbackActive],
  );

  /**
   * 전체화면 진입/종료를 처리한다.
   * 1순위: 스테이지 컨테이너(`stageWrapRef`)의 표준 Fullscreen API(커스텀 컨트롤 유지)
   * 2순위: iOS Safari 등 컨테이너 전체화면 미지원 시 `<video>.webkitEnterFullscreen()` 폴백
   */
  const handleFullscreen = useCallback(() => {
    const videoEl = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    const containerEl = stageWrapRef.current;
    if (typeof document !== "undefined") {
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
        webkitExitFullscreen?: () => Promise<void> | void;
      };
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        if (typeof doc.exitFullscreen === "function") {
          void doc.exitFullscreen().catch(() => {});
        } else if (typeof doc.webkitExitFullscreen === "function") {
          void Promise.resolve(doc.webkitExitFullscreen()).catch(() => {});
        }
        return;
      }
    }
    if (containerEl && typeof containerEl.requestFullscreen === "function") {
      void containerEl.requestFullscreen().catch(() => {
        if (videoEl && typeof videoEl.webkitEnterFullscreen === "function" && hasRealVideoLoaded) {
          try {
            videoEl.webkitEnterFullscreen();
          } catch {
            showToast("이 브라우저에서는 전체화면 전환이 제한되어 있습니다.");
          }
        } else {
          showToast("이 브라우저에서는 전체화면 전환이 제한되어 있습니다.");
        }
      });
      return;
    }
    if (videoEl && typeof videoEl.webkitEnterFullscreen === "function" && hasRealVideoLoaded) {
      try {
        videoEl.webkitEnterFullscreen();
      } catch {
        showToast("이 브라우저에서는 전체화면 전환이 제한되어 있습니다.");
      }
      return;
    }
    showToast("이 브라우저에서는 전체화면 전환이 제한되어 있습니다.");
  }, [hasRealVideoLoaded, showToast]);

  /** 음소거 상태를 토글하고 실제 `<video>` DOM 속성에도 즉시 동기화한다. */
  const toggleMuted = useCallback(() => {
    const next = !muted;
    setMuted(next);
    if (videoRef.current) {
      videoRef.current.muted = next;
    }
  }, [muted]);

  // ==========================================================================
  // 4. CSP 호환 WebVTT 자막 트랙 연결 및 키보드 단축키(Space / M / C)
  // ==========================================================================

  // CSP media-src 호환 WebVTT Blob URL 연결 (data: URI 차단, 소각 자막과 이중 표시 방지를 위해 mode="hidden")
  useEffect(() => {
    const trackEl = trackRef.current;
    const cues = data?.cues;
    if (!trackEl || !cues?.length || isFallbackActive) return;
    const fmtVtt = (sec: number) => {
      const totalMs = Math.round(Math.max(0, Number.isFinite(sec) ? sec : 0) * 1000);
      const ms = totalMs % 1000;
      const totalSec = Math.floor(totalMs / 1000);
      const s = totalSec % 60;
      const m = Math.floor(totalSec / 60) % 60;
      const h = Math.floor(totalSec / 3600);
      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
    };
    const body = cues
      .map((c, idx) => {
        const safeText = c.text
          .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
          .replace(/-->/g, "→")
          .replace(/\r?\n/g, " ")
          .trim();
        return `${idx + 1}\n${fmtVtt(c.startSec)} --> ${fmtVtt(c.endSec)}\n${safeText}`;
      })
      .join("\n\n");
    const blob = new Blob([`WEBVTT\n\n${body}\n`], { type: "text/vtt;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    trackEl.src = url;
    if (trackEl.track) {
      trackEl.track.mode = "hidden";
    }
    return () => {
      trackEl.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [data, isFallbackActive]);

  // 키보드 단축키 (Space: 재생/일시정지, M: 음소거, C: 폴백 모드 자막 토글 — 입력창/IME 조합 중 무시)
  useEffect(() => {
    if (!data) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || shouldIgnoreViewerShortcut(e)) return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        toggleMuted();
      } else if (
        !hasRealVideoLoaded &&
        data.subtitleStyle !== "none" &&
        data.cues.length > 0 &&
        (e.key === "c" || e.key === "C")
      ) {
        e.preventDefault();
        setShowCaptions((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [data, togglePlay, toggleMuted, hasRealVideoLoaded]);

  // ==========================================================================
  // 5. 공유(모바일 Web Share / 클립보드) · 임베드 코드 · 교직원 MP4 다운로드
  // ==========================================================================

  /** 현재 재생 시각에 해당하는 활성 자막 큐 계산(하단 자막 레일 및 대본 하이라이트 공용) */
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
    }, 2200);
  };

  /**
   * 공개 영상 공유 링크를 공유하거나 복사한다.
   * 모바일(`< 640px`)에서 Web Share API를 지원하면 OS 공유 시트(카카오톡 등)를 먼저 열고,
   * 미지원/데스크톱 환경에서는 클립보드 복사로 자동 전환한다.
   */
  const handleShareOrCopyLink = async () => {
    const shareUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${window.location.pathname}`
        : (safeExternalUrl ?? "");

    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 639px)").matches
    ) {
      try {
        await navigator.share({
          title: `${displayTitle || "충남도립대학교 입시 홍보영상"}`,
          text: `${PORTAL_META.universityName} ${data?.dept ?? ""} 공식 입시 안내 영상을 확인해 보세요.`,
          url: shareUrl,
        });
        showToast("공유 창을 열었습니다.", { type: "success" });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
      }
    }

    const ok = await copyToClipboard(shareUrl);
    if (ok) {
      scheduleCopiedReset("link");
      showToast("공유 링크를 복사했습니다. 카카오톡 등에 붙여넣어 공유해 보세요!", {
        type: "success",
      });
    } else {
      showToast("링크 복사에 실패했습니다.", { type: "error" });
    }
  };

  /** 교직원 전용: 대학 홈페이지 게시판/배너 삽입용 안전한 `<iframe>` 임베드 코드를 복사한다. */
  const handleCopyEmbedCode = async () => {
    if (!data) return;
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://admission-shorts-studio.vercel.app";
    const embed = buildPublicEmbedCode(origin, data.requestId, displayTitle, data.aspectRatio);
    const ok = await copyToClipboard(embed);
    if (ok) {
      scheduleCopiedReset("embed");
      showToast("홈페이지 삽입 코드를 복사했습니다.", { type: "success" });
    } else {
      showToast("홈페이지 삽입 코드 복사에 실패했습니다.", { type: "error" });
    }
  };

  /** 교직원(`downloadMp4` 정책 보유) 전용: 실서버 다운로드 링크를 발급받아 MP4 파일을 내려받는다. */
  const handleDownload = async () => {
    if (!data || (!data.videoUrl && !isMockMode) || downloadingRef.current) return;
    downloadingRef.current = true;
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
        title: displayTitle,
        dept: data.dept,
        durationSec: data.durationSec,
        version: data.version,
        videoUrl: resolvedUrl ?? undefined,
        aspectRatio: data.aspectRatio,
        allowClientFallback: isMockMode,
      });
      showToast("영상 파일 다운로드를 시작했습니다.");
    } catch (err) {
      showToast(
        err instanceof Error && err.message
          ? err.message
          : "다운로드할 영상 파일을 찾지 못했습니다.",
        { type: "error" },
      );
    } finally {
      downloadingRef.current = false;
      setDownloading(false);
    }
  };

  const formattedPublished = formatKoreanPublishedDate(data?.publishedAt);

  // ==========================================================================
  // 6. 화면 렌더링 (임베드 전용 모드 + 일반 기관 뷰어 모드)
  // ==========================================================================

  // 대학 홈페이지 iframe 삽입용(`?embed=1`) 크롬리스 전용 플레이어
  if (isEmbed) {
    if (loading) {
      return (
        <div role="status" aria-busy="true" className="flex h-dvh w-screen items-center justify-center bg-[#0B0F17] text-xs text-slate-300">
          영상을 불러오는 중입니다…
        </div>
      );
    }
    if (!data || networkError || notFound) {
      return (
        <div className="flex h-dvh w-screen flex-col items-center justify-center gap-2.5 bg-[#0B0F17] p-4 text-center text-xs text-slate-200">
          <div className="font-semibold">
            {networkError
              ? "영상을 불러오지 못했습니다. 네트워크를 확인해 주세요."
              : "현재 재생할 수 없는 영상입니다."}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {networkError && (
              <button
                type="button"
                onClick={() => setReloadSeq((s) => s + 1)}
                className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-white/25 bg-white/10 px-3.5 font-semibold text-white hover:bg-white/20 sm:min-h-9"
              >
                다시 시도
              </button>
            )}
            <a
              href={PORTAL_META.admissionUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-[#0F3D75] px-3.5 font-semibold text-white sm:min-h-9"
            >
              <span>입학처 홈페이지</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only"> (새 창 열림)</span>
            </a>
          </div>
        </div>
      );
    }
    return (
      <div
        ref={stageWrapRef}
        data-surface="dark"
        className="group/stage flex h-dvh w-screen flex-col overflow-hidden bg-[#0B0F17] text-white"
      >
        <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black">
          {resolvedVideoUrl && !isFallbackActive ? (
            <video
              ref={videoRef}
              src={resolvedVideoUrl}
              poster={resolvedPosterUrl}
              aria-label={`${displayTitle || "충남도립대학교 입시 홍보영상"} 플레이어`}
              playsInline
              preload="metadata"
              muted={muted}
              onClick={togglePlay}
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
                const rawSec = e.currentTarget.currentTime;
                currentSecRef.current = rawSec;
                const quantized = Math.floor(rawSec * 4) / 4;
                setCurrentSec((prev) => (prev === quantized ? prev : quantized));
              }}
              onError={() => {
                setMediaErrorUrl(resolvedVideoUrl);
                setMediaDuration(null);
                currentSecRef.current = 0;
                setCurrentSec(0);
                setPlaying(false);
              }}
              className="h-full w-full cursor-pointer object-contain"
            >
              <track ref={trackRef} kind="captions" srcLang="ko" label="한국어 자막" />
            </video>
          ) : (
            <div
              onClick={togglePlay}
              className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-1 bg-gradient-to-br from-[#0F3D75] via-[#1B365D] to-[#0B1324] px-3 text-center"
            >
              <div className="text-xs font-medium text-sky-200">{data.dept}</div>
              <div className="line-clamp-2 max-w-[90%] text-sm font-bold">{displayTitle}</div>
            </div>
          )}
          {!playing && !(mediaErrorUrl && resolvedVideoUrl === mediaErrorUrl) && (
            <button
              type="button"
              onClick={togglePlay}
              aria-label="영상 재생"
              className="absolute inset-0 m-auto flex h-14 w-14 cursor-pointer items-center justify-center rounded-full bg-[#0F3D75]/90 text-white shadow-xl ring-2 ring-white/40 transition hover:scale-105 hover:bg-[#0F3D75]"
            >
              <Play className="h-6 w-6 translate-x-0.5 fill-current" aria-hidden="true" />
            </button>
          )}
          {data.showAiWatermark && (
            <span className="pointer-events-none absolute top-2 right-2 rounded bg-black/65 px-2 py-0.5 text-[0.6875rem] font-medium text-white/90">
              AI 생성 · AI 기본법 제31조 고지
            </span>
          )}
        </div>
        {!hasRealVideoLoaded && showCaptions && data.subtitleStyle !== "none" && activeCue?.text && (
          <div className="border-t border-white/10 bg-[#111827] px-3 py-1.5 text-center">
            <p className={`text-xs font-semibold ${subtitleBarTone(data.subtitleStyle)}`}>
              {activeCue.text}
            </p>
          </div>
        )}
        <div className="flex items-center gap-2 border-t border-white/10 bg-[#0F172A] px-2.5 py-1.5 text-xs">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? "일시정지" : "재생"}
            className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-[#0F3D75] text-white sm:h-9 sm:w-9"
          >
            {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4 translate-x-0.5" aria-hidden="true" />}
          </button>
          <input
            type="range"
            aria-label="영상 재생 위치"
            aria-valuetext={`${formatDurationTimecode(Math.floor(currentSec))} / ${formatDurationTimecode(durationSec)}`}
            min={0}
            max={durationSec}
            step={0.25}
            value={Math.min(currentSec, durationSec)}
            onChange={(e) => seekTo(Number(e.target.value))}
            className="h-1.5 flex-1 cursor-pointer accent-sky-400"
          />
          <span className="tnum shrink-0 text-[0.6875rem] text-slate-300">
            {formatDurationTimecode(Math.floor(currentSec))}/{formatDurationTimecode(durationSec)}
          </span>
          <button
            type="button"
            onClick={toggleMuted}
            aria-label={muted ? "음소거 해제" : "음소거"}
            aria-pressed={muted}
            className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 sm:h-9 sm:w-9"
          >
            {muted ? <VolumeX className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={handleFullscreen}
            aria-label={isFullscreen ? "전체화면 종료" : "전체화면 보기"}
            aria-pressed={isFullscreen}
            className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 sm:h-9 sm:w-9"
          >
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F8FA] text-[#0F172A]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-[#0F3D75] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
      >
        본문 바로가기
      </a>

      {/* 대학 공식 대외 공개 헤더 (교직원은 제작 포털 복귀, 외부 방문자는 입학처 홈페이지 연결) */}
      <header className="sticky top-0 z-20 border-b hairline bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6 [@media(orientation:landscape)_and_(max-height:500px)]:h-11">
          <div className="flex min-w-0 items-center gap-2.5">
            <CnsuLogo className="h-8 w-8 shrink-0" />
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-[#0F3D75]">
                {PORTAL_META.universityName}
              </div>
              <div className="truncate text-xs text-[#475569]">공식 입시 홍보영상</div>
            </div>
          </div>

          {isStaff ? (
            <Link
              href="/"
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border hairline-strong bg-white px-3.5 text-xs font-semibold text-[#334155] hover:bg-[#F1F5F9]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>제작 포털</span>
            </Link>
          ) : (
            <a
              href={PORTAL_META.admissionUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-[#0F3D75]/25 bg-[#0F3D75]/[0.05] px-3.5 text-xs font-semibold text-[#0F3D75] hover:bg-[#0F3D75]/10"
            >
              <span>입학처 홈페이지</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only"> (새 창 열림)</span>
            </a>
          )}
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-5 outline-none sm:px-6 sm:py-8 [@media(orientation:landscape)_and_(max-height:500px)]:py-2"
      >
        {loading ? (
          <div role="status" aria-busy="true" className="space-y-4">
            <span className="sr-only">공개 영상을 불러오는 중입니다.</span>
            <div className="h-[340px] animate-pulse rounded-2xl bg-slate-200/80" />
            <div className="h-24 animate-pulse rounded-xl bg-white" />
          </div>
        ) : networkError ? (
          <div className="flex flex-1 items-center justify-center py-8">
            <div role="alert" className="surface-panel mx-auto w-full max-w-lg space-y-4 p-7 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-[#B45309]">
                <AlertTriangle className="h-6 w-6" aria-hidden="true" />
              </div>
              <h1 className="text-lg font-bold text-[#0F172A]">영상을 불러오지 못했습니다</h1>
              <p className="text-sm leading-relaxed text-[#475569]">
                {fetched.error ?? "일시적인 연결 오류가 발생했습니다. 잠시 후 다시 시도해 주세요."}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReloadSeq((prev) => prev + 1)}
                  className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-4 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>다시 시도</span>
                </button>
                <a
                  href={PORTAL_META.admissionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                >
                  <span>입학처 홈페이지</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="sr-only"> (새 창 열림)</span>
                </a>
              </div>
            </div>
          </div>
        ) : notFound || !data ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-6 py-8">
            <div className="surface-panel mx-auto w-full max-w-lg space-y-4 p-7 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#E8EFF8] text-[#0F3D75]">
                <Film className="h-6 w-6" aria-hidden="true" />
              </div>
              <h1 className="text-lg font-bold text-[#0F172A]">
                현재 열람할 수 없는 입시 홍보영상입니다
              </h1>
              <p className="text-sm leading-relaxed text-[#475569]">
                주소가 잘못되었거나 입학홍보처에서 공개를 준비 중인 영상입니다.
                <br />
                아래 입학처 홈페이지나 입학상담 전화를 통해 최신 입시 정보를 확인하실 수 있습니다.
              </p>
              <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:justify-center">
                <a
                  href={PORTAL_META.admissionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
                >
                  <span>충남도립대 입학처 바로가기</span>
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  <span className="sr-only"> (새 창 열림)</span>
                </a>
                <a
                  href={`tel:${PORTAL_META.phone}`}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  <Phone className="h-4 w-4 shrink-0 text-[#0F3D75]" aria-hidden="true" />
                  <span className="whitespace-nowrap">입학상담 {PORTAL_META.phone}</span>
                </a>
              </div>
              {isStaff && (
                <div className="pt-1">
                  <Link
                    href="/"
                    className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-[#475569] hover:text-[#0F3D75] hover:underline"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>교직원 제작 포털 홈으로 돌아가기</span>
                  </Link>
                </div>
              )}
            </div>

            {relatedVideos.length > 0 && (
              <section className="w-full max-w-3xl space-y-3">
                <h2 className="text-sm font-bold text-[#0F172A]">
                  지금 바로 볼 수 있는 충남도립대 입시 홍보영상
                </h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {relatedVideos.map((item) => {
                    const thumb = item.thumbnailUrl ? resolveMediaUrl(item.thumbnailUrl) : null;
                    return (
                      <Link
                        key={item.requestId}
                        href={`/shorts/${item.requestId}`}
                        className="surface-panel group flex flex-col overflow-hidden transition hover:border-[#0F3D75]/40 hover:shadow-md"
                      >
                        <div className="relative aspect-video w-full overflow-hidden bg-gradient-to-br from-[#0F3D75] to-[#1B365D]">
                          {thumb ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={thumb}
                              alt=""
                              aria-hidden="true"
                              loading="lazy"
                              decoding="async"
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center">
                              <Film className="h-7 w-7 text-white/40" aria-hidden="true" />
                            </div>
                          )}
                          <span className="tnum absolute right-2 bottom-2 rounded bg-black/75 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-white">
                            {formatDurationTimecode(item.durationSec)}
                          </span>
                        </div>
                        <div className="flex flex-1 flex-col justify-between gap-2 p-3.5">
                          <div className="space-y-1">
                            <span className="inline-block rounded-full bg-[#E8EFF8] px-2.5 py-0.5 text-xs font-semibold text-[#0F3D75]">
                              {item.dept}
                            </span>
                            <h3 className="line-clamp-2 text-sm font-bold text-[#0F172A]">
                              {isStaff ? item.title : cleanPublicTitle(item.title)}
                            </h3>
                          </div>
                          <div className="tnum flex items-center justify-between text-xs text-[#475569]">
                            <span>{`${item.durationSec}초 안내`}</span>
                            <span className="font-semibold text-[#0F3D75]">
                              영상 보기 <span aria-hidden="true">→</span>
                            </span>
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* 좌측 비디오 스테이지 (실영상 플레이어 또는 자막 미리보기 폴백 + 2단 터치 컨트롤) */}
              <div className="space-y-3 lg:col-span-7">
                <div
                  ref={stageWrapRef}
                  data-surface="dark"
                  className="group/stage overflow-hidden rounded-2xl bg-[#0B0F17] shadow-md [&:fullscreen]:flex [&:fullscreen]:h-full [&:fullscreen]:w-full [&:fullscreen]:flex-col [&:fullscreen]:justify-between [&:fullscreen]:rounded-none"
                >
                  <div className="relative flex items-center justify-center p-2.5 sm:p-4 [@media(orientation:landscape)_and_(max-height:500px)]:p-1.5 group-[&:fullscreen]/stage:min-h-0 group-[&:fullscreen]/stage:flex-1">
                    <div
                      className={`relative mx-auto overflow-hidden rounded-xl bg-black ${
                        data.aspectRatio === "9:16"
                          ? "aspect-[9/16] max-h-[65dvh] w-full max-w-[min(320px,calc(65dvh*9/16))] [@media(orientation:landscape)_and_(max-height:500px)]:max-h-[calc(100dvh-132px)] [@media(orientation:landscape)_and_(max-height:500px)]:min-w-[160px] [@media(orientation:landscape)_and_(max-height:500px)]:max-w-[calc((100dvh-132px)*9/16)] group-[&:fullscreen]/stage:h-full group-[&:fullscreen]/stage:max-h-full group-[&:fullscreen]/stage:w-auto group-[&:fullscreen]/stage:max-w-full"
                          : "aspect-video max-h-[calc(100dvh-185px)] w-full sm:max-h-[460px] [@media(orientation:landscape)_and_(max-height:500px)]:max-h-[calc(100dvh-132px)] [@media(orientation:landscape)_and_(max-height:500px)]:max-w-[calc((100dvh-132px)*16/9)] group-[&:fullscreen]/stage:h-full group-[&:fullscreen]/stage:max-h-full group-[&:fullscreen]/stage:w-full group-[&:fullscreen]/stage:max-w-full"
                      }`}
                    >
                      {resolvedVideoUrl && !isFallbackActive ? (
                        <video
                          ref={videoRef}
                          src={resolvedVideoUrl}
                          poster={resolvedPosterUrl}
                          aria-label={`${displayTitle || "충남도립대학교 입시 홍보영상"} 플레이어`}
                          playsInline
                          preload="metadata"
                          muted={muted}
                          onClick={togglePlay}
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
                            const rawSec = e.currentTarget.currentTime;
                            currentSecRef.current = rawSec;
                            const quantized = Math.floor(rawSec * 4) / 4;
                            setCurrentSec((prev) => (prev === quantized ? prev : quantized));
                          }}
                          onError={() => {
                            setMediaErrorUrl(resolvedVideoUrl);
                            setMediaDuration(null);
                            currentSecRef.current = 0;
                            setCurrentSec(0);
                            setPlaying(false);
                          }}
                          className="h-full w-full cursor-pointer object-contain"
                        >
                          <track ref={trackRef} kind="captions" srcLang="ko" label="한국어 자막" />
                        </video>
                      ) : (
                        <div
                          onClick={mediaErrorUrl && resolvedVideoUrl === mediaErrorUrl ? undefined : togglePlay}
                          className={`flex h-full w-full flex-col items-center justify-center gap-1 bg-gradient-to-br from-[#0F3D75] via-[#1B365D] to-[#0B1324] px-3 py-2.5 text-center text-white sm:gap-1.5 sm:px-4 sm:py-4 ${
                            mediaErrorUrl && resolvedVideoUrl === mediaErrorUrl ? "" : "cursor-pointer"
                          }`}
                        >
                          <CnsuLogo
                            inverted
                            className="h-7 w-7 shrink-0 sm:h-11 sm:w-11 [@media(orientation:landscape)_and_(max-height:500px)]:hidden"
                          />
                          <div className="shrink-0 text-[0.6875rem] font-medium text-sky-200 sm:text-xs">
                            {data.dept}
                          </div>
                          <div className="line-clamp-1 max-w-[92%] shrink-0 text-xs font-bold leading-snug sm:line-clamp-2 sm:text-base">
                            {displayTitle}
                          </div>
                          <div className="shrink-0 rounded-full bg-white/15 px-2.5 py-0.5 text-[0.6875rem] text-white/90 sm:mt-0.5 sm:px-3 sm:text-xs">
                            {mediaErrorUrl && resolvedVideoUrl === mediaErrorUrl
                              ? "영상 연결이 만료되었거나 재생할 수 없습니다"
                              : isStaff
                                ? `미리보기 모드 (${data.resolution} · ${data.durationSec}초)`
                                : `자막 안내 미리보기 (${data.durationSec}초)`}
                          </div>
                          {mediaErrorUrl && resolvedVideoUrl === mediaErrorUrl && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setMediaErrorUrl(null);
                                setMediaDuration(null);
                                currentSecRef.current = 0;
                                setCurrentSec(0);
                                setPlaying(false);
                                setReloadSeq((s) => s + 1);
                              }}
                              className="mt-0.5 inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-white/20 px-3.5 text-xs font-semibold text-white ring-1 ring-white/30 hover:bg-white/30 sm:mt-1"
                            >
                              영상 다시 불러오기
                            </button>
                          )}
                        </div>
                      )}

                      {/* 일시정지/초기 상태 중앙 재생 버튼 오버레이 (영상 본문 탭 즉시 재생 지원) */}
                      {!playing && !(mediaErrorUrl && resolvedVideoUrl === mediaErrorUrl) && (
                        <button
                          type="button"
                          onClick={togglePlay}
                          aria-label="영상 재생"
                          className="absolute inset-0 m-auto flex h-14 w-14 cursor-pointer items-center justify-center rounded-full bg-[#0F3D75]/90 text-white shadow-xl ring-2 ring-white/40 backdrop-blur-xs transition hover:scale-105 hover:bg-[#0F3D75]"
                        >
                          <Play className="h-6 w-6 translate-x-0.5 fill-current" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 폴백 모드 전용 자막 레일 (390px/844px 모바일에서도 로고·AI 고지·미리보기 카드와 겹침 방지) */}
                  {!hasRealVideoLoaded && showCaptions && data.subtitleStyle !== "none" && activeCue?.text && (
                    <div className="border-t border-white/10 bg-[#111827] px-4 py-2.5 text-center [@media(orientation:landscape)_and_(max-height:500px)]:py-1.5">
                      <p
                        className={`text-sm font-semibold leading-relaxed ${subtitleBarTone(data.subtitleStyle)}`}
                      >
                        {activeCue.text}
                      </p>
                    </div>
                  )}

                  {/* 접근성 2단 터치 친화 컨트롤 바 (주요 버튼 최소 44×44px 터치 타깃 보장) */}
                  <div className="border-t border-white/10 bg-[#0F172A] px-3 pt-1.5 pb-2.5 text-white sm:px-4">
                    {/* 1단: 전체 너비 재생 위치 탐색(시크) 바 */}
                    <div className="flex items-center gap-2.5">
                      <span className="tnum shrink-0 text-xs text-slate-300">
                        {formatDurationTimecode(Math.floor(currentSec))}
                      </span>
                      <div className="flex min-h-[44px] flex-1 items-center">
                        <input
                          type="range"
                          aria-label="영상 재생 위치"
                          aria-valuetext={`${formatDurationTimecode(Math.floor(currentSec))} / ${formatDurationTimecode(durationSec)}`}
                          min={0}
                          max={durationSec}
                          step={0.25}
                          value={Math.min(currentSec, durationSec)}
                          onChange={(e) => seekTo(Number(e.target.value))}
                          className="h-2 w-full cursor-pointer accent-sky-400"
                        />
                      </div>
                      <span className="tnum shrink-0 text-xs text-slate-400">
                        {formatDurationTimecode(durationSec)}
                      </span>
                    </div>

                    {/* 2단: 재생·음소거·자막·전체화면 버튼 (320px/큰 글씨 환경에서도 전체화면 버튼 잘림 방지) */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={togglePlay}
                          aria-label={playing ? "일시정지" : "재생"}
                          className="inline-flex h-11 min-w-[44px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#0F3D75] px-3.5 text-xs font-semibold text-white hover:bg-[#164E94]"
                        >
                          {playing ? (
                            <Pause className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Play className="h-4 w-4 translate-x-0.5" aria-hidden="true" />
                          )}
                          <span>{playing ? "일시정지" : "재생"}</span>
                        </button>

                        <button
                          type="button"
                          onClick={toggleMuted}
                          aria-label={muted ? "음소거 해제" : "음소거"}
                          aria-pressed={muted}
                          className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-200 hover:bg-white/10"
                        >
                          {muted ? (
                            <VolumeX className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Volume2 className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {hasRealVideoLoaded ? (
                          data.subtitleStyle !== "none" && (
                            <span
                              title="최종 배포 영상에 한글 자막이 포함되어 있습니다."
                              className="inline-flex shrink-0 items-center gap-1 px-2 text-xs text-slate-300"
                            >
                              <Subtitles className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>자막 포함</span>
                            </span>
                          )
                        ) : (
                          data.subtitleStyle !== "none" &&
                          data.cues.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setShowCaptions((prev) => !prev)}
                              aria-label={showCaptions ? "자막 끄기" : "자막 켜기"}
                              aria-pressed={showCaptions}
                              className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-semibold ${
                                showCaptions
                                  ? "bg-white/20 text-white"
                                  : "bg-white/5 text-slate-400 hover:bg-white/10"
                              }`}
                            >
                              <Subtitles className="h-4 w-4" aria-hidden="true" />
                              <span>자막</span>
                            </button>
                          )
                        )}

                        <button
                          type="button"
                          onClick={handleFullscreen}
                          aria-label={isFullscreen ? "전체화면 종료" : "전체화면 보기"}
                          aria-pressed={isFullscreen}
                          title={isFullscreen ? "전체화면 종료" : "전체화면 보기"}
                          className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-200 hover:bg-white/10"
                        >
                          <Maximize2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2026 「AI 기본법」 제31조 AI 생성물 고지 배너 */}
                {data.showAiWatermark && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-sky-200/80 bg-sky-50/70 px-4 py-3 text-xs leading-relaxed text-[#0F3D75]">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <div>
                      <span className="font-bold">2026 「AI 기본법」 제31조 고지:</span>{" "}
                      <span>{data.aiWatermarkText}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* 우측 영상 메타정보 · 공유/임베드 · 수험생 입학 CTA · 인터랙티브 장면별 자막 대본 */}
              <div className="space-y-4 lg:col-span-5">
                <div className="surface-panel space-y-4 p-5">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="rounded-full bg-[#E8EFF8] px-2.5 py-0.5 font-semibold text-[#0F3D75]">
                        {data.dept}
                      </span>
                      <span className="tnum rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-[#475569]">
                        {isStaff
                          ? `${data.resolution} · ${data.aspectRatio} · ${data.durationSec}초`
                          : `입시 안내 · ${data.durationSec}초`}
                      </span>
                      {isStaff && (
                        <span className="tnum rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-[#157347]">
                          {data.version}차본 공식 게시
                        </span>
                      )}
                    </div>
                    <h1 className="text-xl font-bold leading-snug text-[#0F172A]">
                      {displayTitle}
                    </h1>
                    {formattedPublished && (
                      <p className="tnum text-xs text-[#475569]">{formattedPublished}</p>
                    )}
                  </div>

                  {/* 수험생·학부모 최우선 입학 안내 CTA (외부 방문자 기준 주 액션) */}
                  <div className="space-y-2 border-t hairline pt-4">
                    <h2 className="text-xs font-bold text-[#0F172A]">입학 안내 바로가기</h2>
                    <a
                      href={PORTAL_META.admissionUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition ${
                        isStaff
                          ? "border border-[#0F3D75]/25 bg-[#0F3D75]/[0.04] text-[#0F3D75] hover:bg-[#0F3D75]/10"
                          : "bg-[#0F3D75] text-white shadow-xs hover:bg-[#0A2E5C]"
                      }`}
                    >
                      <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>입학처 모집요강 · 원서접수</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="sr-only"> (새 창 열림)</span>
                    </a>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <a
                        href={`tel:${PORTAL_META.phone}`}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border hairline-strong bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                      >
                        <Phone className="h-4 w-4 shrink-0 text-[#0F3D75]" aria-hidden="true" />
                        <span className="whitespace-nowrap">입학상담 {PORTAL_META.phone}</span>
                      </a>
                      <button
                        type="button"
                        onClick={handleShareOrCopyLink}
                        className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition ${
                          isStaff
                            ? "bg-[#0F3D75] text-white hover:bg-[#0A2E5C]"
                            : "border hairline-strong bg-white text-[#0F172A] hover:bg-[#F8FAFC]"
                        }`}
                      >
                        {copiedMode === "link" ? (
                          <>
                            <Check className="h-4 w-4" aria-hidden="true" />
                            <span>링크 복사됨</span>
                          </>
                        ) : (
                          <>
                            <Share2 className="h-4 w-4 sm:hidden" aria-hidden="true" />
                            <Copy className="hidden h-4 w-4 sm:inline" aria-hidden="true" />
                            <span className="sm:hidden">공유하기</span>
                            <span className="hidden sm:inline">공유 링크 복사</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* 교직원 전용 도구 (홈페이지 삽입 코드 · MP4 저장) */}
                  {isStaff && (
                    <div className="flex flex-wrap gap-2 border-t hairline pt-3 text-xs">
                      <button
                        type="button"
                        onClick={handleCopyEmbedCode}
                        className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border hairline-strong bg-white px-3.5 font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                      >
                        {copiedMode === "embed" ? (
                          <>
                            <Check className="h-4 w-4 text-[#157347]" aria-hidden="true" />
                            <span className="text-[#157347]">코드 복사됨</span>
                          </>
                        ) : (
                          <>
                            <Code2 className="h-4 w-4" aria-hidden="true" />
                            <span>홈페이지 삽입 코드</span>
                          </>
                        )}
                      </button>

                      {canDownloadPublicMp4 && (data.videoUrl || isMockMode) && (
                        <button
                          type="button"
                          disabled={downloading}
                          onClick={handleDownload}
                          className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border hairline-strong bg-white px-3.5 font-semibold text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-45"
                        >
                          <Download className="h-4 w-4" aria-hidden="true" />
                          <span>영상 저장 (MP4)</span>
                        </button>
                      )}
                    </div>
                  )}

                  {isStaff && safeExternalUrl && (
                    <div className="rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs text-[#475569]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="shrink-0 font-medium text-[#334155]">홈페이지 대표 주소</span>
                        <a
                          href={safeExternalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[44px] min-w-0 max-w-full items-center gap-1 font-semibold text-[#0F3D75] hover:underline"
                        >
                          <span className="max-w-[200px] truncate">{safeExternalUrl}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span className="sr-only"> (새 창 열림)</span>
                        </a>
                      </div>
                    </div>
                  )}
                </div>

                {/* 인터랙티브 장면별 자막 대본 (각 구간 클릭 시 해당 시각으로 즉시 탐색) */}
                <div className="surface-panel space-y-3 p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[#0F172A]">장면별 자막 안내</h2>
                    <span className="text-xs text-[#475569]">누르면 해당 구간 이동</span>
                  </div>
                  {data.cues.length === 0 ? (
                    <p className="py-4 text-center text-xs text-[#475569]">
                      등록된 자막 구간이 없습니다.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {data.cues.map((cue, idx) => {
                        const isCurrent = activeCue === cue;
                        return (
                          <li key={cue.index ?? cue.id ?? idx}>
                            <button
                              type="button"
                              aria-current={isCurrent ? "true" : undefined}
                              onClick={() => seekTo(cue.startSec)}
                              className={`flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs transition ${
                                isCurrent
                                  ? "border-[#0F3D75] bg-[#E8EFF8]/70 font-medium text-[#0F172A]"
                                  : "border-transparent bg-[#F8FAFC] text-[#334155] hover:border-slate-200"
                              }`}
                            >
                              <span className="tnum shrink-0 rounded bg-white px-2 py-0.5 text-xs font-semibold text-[#0F3D75]">
                                {formatDurationTimecode(cue.startSec)}
                              </span>
                              {cue.speaker && (
                                <span className="shrink-0 rounded-full bg-[#0F3D75]/10 px-2 py-0.5 text-[0.6875rem] font-semibold text-[#0F3D75]">
                                  {cue.speaker}
                                </span>
                              )}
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

            {/* 다른 공개 입시 홍보영상 이어보기 추천 영역 (최대 3건) */}
            {relatedVideos.length > 0 && (
              <section className="space-y-3 border-t hairline pt-6">
                <h2 className="text-sm font-bold text-[#0F172A]">
                  충남도립대학교 다른 입시 홍보영상 이어보기
                </h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {relatedVideos.map((item) => {
                    const thumb = item.thumbnailUrl ? resolveMediaUrl(item.thumbnailUrl) : null;
                    return (
                      <Link
                        key={item.requestId}
                        href={`/shorts/${item.requestId}`}
                        className="surface-panel group flex flex-col overflow-hidden transition hover:border-[#0F3D75]/40 hover:shadow-md"
                      >
                        <div className="relative aspect-video w-full overflow-hidden bg-gradient-to-br from-[#0F3D75] to-[#1B365D]">
                          {thumb ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={thumb}
                              alt=""
                              aria-hidden="true"
                              loading="lazy"
                              decoding="async"
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center">
                              <Film className="h-7 w-7 text-white/40" aria-hidden="true" />
                            </div>
                          )}
                          <span className="tnum absolute right-2 bottom-2 rounded bg-black/75 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-white">
                            {formatDurationTimecode(item.durationSec)}
                          </span>
                        </div>
                        <div className="flex flex-1 flex-col justify-between gap-2 p-3.5">
                          <div className="space-y-1">
                            <span className="inline-block rounded-full bg-[#E8EFF8] px-2.5 py-0.5 text-xs font-semibold text-[#0F3D75]">
                              {item.dept}
                            </span>
                            <h3 className="line-clamp-2 text-sm font-bold text-[#0F172A]">
                              {isStaff ? item.title : cleanPublicTitle(item.title)}
                            </h3>
                          </div>
                          <div className="tnum flex items-center justify-between text-xs text-[#475569]">
                            <span>{`${item.durationSec}초 안내`}</span>
                            <span className="font-semibold text-[#0F3D75]">
                              영상 보기 <span aria-hidden="true">→</span>
                            </span>
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}
      </main>

      {/* 대학 공식 하단 푸터 (기관 정보·입학상담 전화·입학처 링크) */}
      <footer className="mt-auto border-t hairline bg-white/90">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-[#475569] sm:px-6">
          <div>
            <span className="font-semibold text-[#0F172A]">{PORTAL_META.universityName}</span>{" "}
            {PORTAL_META.departmentName} · {PORTAL_META.address}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={`tel:${PORTAL_META.phone}`}
              className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap font-semibold text-[#0F3D75] hover:underline"
            >
              <Phone className="h-3.5 w-3.5" aria-hidden="true" />
              <span>입학상담 {PORTAL_META.phone}</span>
            </a>
            <a
              href={PORTAL_META.admissionUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap font-medium text-[#334155] hover:text-[#0F3D75] hover:underline"
            >
              <span>입학처 홈페이지</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
              <span className="sr-only"> (새 창 열림)</span>
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
