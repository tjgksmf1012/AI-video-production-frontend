/**
 * [완성 영상 MP4 / 목업 프리뷰 / 자막 SRT 3단계 다운로드 엔진]
 * - 역할: 검수실·배포실·제작 현황 화면에서 사용자가 "MP4 다운로드"를 클릭할 때
 *   실서버 MP4 파일을 안전하게 저장하고, 로컬 Mock 데모 환경에서는 실제 재생 가능한
 *   브라우저 합성 영상(MP4/WebM) 또는 SRT 자막을 생성해 내려받습니다.
 * - 연결: `lib/api/client.ts`(액세스 토큰·세션 만료 통지), `lib/config.ts`(`API_BASE_URL`,
 *   `resolveMediaUrl`, `sanitizeFileName`).
 * - 핵심 보안·안정성 규칙:
 *   1) `isSameApiOrigin()`이 true인 우리 백엔드 오리진으로 요청할 때만 `Authorization` 헤더와
 *      쿠키(`credentials: "include"`)를 전송해, 외부 S3/CDN Presigned URL로 JWT가 유출되지 않게 차단합니다.
 *   2) 60초 `AbortController` 타임아웃, HTTP 401 세션 만료 연동, HTML/JSON 오류 본문 및 빈 Blob 차단.
 *   3) 실서버 모드(`allowClientFallback=false`)에서는 MP4 확보 실패 시 가짜 캔버스 영상을 주지 않고 에러를 던집니다.
 */
import {
  getSessionEpoch,
  getStoredAccessToken,
  notifySessionExpiredIfActive,
} from "@/lib/api/client";
import { API_BASE_URL, PORTAL_META, resolveMediaUrl, sanitizeFileName } from "@/lib/config";
import type { AspectRatioCode, SubtitleCue } from "@/types/domain";

// ==========================================================================
// 1. 내부 브라우저 다운로드 트리거 · 오리진 보안 검사 · SRT/업로드 문구 헬퍼
// ==========================================================================

/** 초 단위 실수 시각을 표준 SubRip(SRT) 타임스탬프(`HH:MM:SS,mmm`)로 변환합니다. */
export function formatSrtTimestamp(sec: number): string {
  const clamped = Math.max(0, Math.min(Number.isFinite(sec) ? sec : 0, 359_999.999));
  const totalMs = Math.round(clamped * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

/** 자막 문구에서 ASS/HTML 오버라이드 태그와 제어 문자를 제거합니다. */
function sanitizeCueText(raw: string): string {
  return String(raw ?? "")
    .replace(/\{[^}]*\}/g, "")
    .replace(/<[^>]*>/g, "")
    .replace(/[<>{}\\]/g, "")
    .replace(/[\u0000-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, " ")
    .replace(/[\s\u3000\u00A0]+/g, " ")
    .trim();
}

/**
 * 자막 큐 목록을 유튜브 Studio · 홈페이지 플레이어 호환 표준 UTF-8 SRT 문자열로 직렬화합니다.
 * - 빈 문구 큐는 제외하고, 각 큐는 최소 0.1초 길이를 보장하며 다음 큐 시작 시각을 넘지 않게 클램핑합니다.
 */
export function buildSrtContent(cues: SubtitleCue[] | undefined | null): string {
  if (!cues || cues.length === 0) return "";
  const items: { start: number; end: number; text: string }[] = [];
  for (const cue of cues) {
    const clean = sanitizeCueText(cue?.text ?? "");
    if (!clean) continue;
    const start = Math.max(0, Number.isFinite(cue.startSec) ? cue.startSec : 0);
    const end = Math.max(start + 0.1, Number.isFinite(cue.endSec) ? cue.endSec : start + 3);
    items.push({ start, end, text: clean });
  }
  return items
    .map((cur, idx) => {
      let end = cur.end;
      if (idx + 1 < items.length) {
        const nextStart = items[idx + 1].start;
        if (nextStart >= cur.start + 0.1 - 1e-6 && end > nextStart) {
          end = nextStart;
        }
      }
      return `${idx + 1}\n${formatSrtTimestamp(cur.start)} --> ${formatSrtTimestamp(end)}\n${cur.text}\n`;
    })
    .join("\n");
}

/**
 * 완성 영상의 자막을 유튜브·인스타그램·홈페이지 업로드용 표준 `.srt` 파일(UTF-8 BOM)로 즉시 내려받습니다.
 */
export function downloadSubtitleSrt(opts: {
  title: string;
  version?: number;
  cues?: SubtitleCue[] | null;
}): { filename: string; cueCount: number } {
  const baseName = sanitizeFileName(
    `${opts.title}${opts.version ? `_v${opts.version}` : ""}`,
    "cnsu_promo_video",
  );
  const srtBody = buildSrtContent(opts.cues);
  const cueCount = (opts.cues ?? []).filter((c) => sanitizeCueText(c?.text ?? "").length > 0).length;
  if (!srtBody) {
    throw new Error("내려받을 자막 내용이 없습니다.");
  }
  const blob = new Blob(["\uFEFF" + srtBody], {
    type: "application/x-subrip;charset=utf-8",
  });
  const filename = `${baseName}.srt`;
  triggerBlobDownload(blob, filename);
  return { filename, cueCount };
}

/**
 * 유튜브 쇼츠 · 인스타그램 릴스 · 충남도립대학교 공식 홈페이지 업로드 시
 * 그대로 붙여넣기 할 수 있는 제목·요약·AI 기본법 제31조 고지·입학처 안내·해시태그 문구를 생성합니다.
 */
export function buildUploadCaptionText(opts: {
  title: string;
  dept: string;
  durationSec: number;
  aspectRatio?: AspectRatioCode;
  summary?: string | null;
  cues?: SubtitleCue[] | null;
  aiNoticeText?: string | null;
  portalPhone?: string;
  admissionsUrl?: string;
}): string {
  const cleanDept = String(opts.dept ?? "").trim() || "입학홍보처";
  const cleanTitle = String(opts.title ?? "").trim() || "충남도립대학교 입시 홍보영상";
  const cleanSummary = sanitizeCueText(opts.summary ?? "");
  const fallbackSnippet = (opts.cues ?? [])
    .map((c) => sanitizeCueText(c?.text ?? ""))
    .filter(Boolean)
    .slice(0, 2)
    .join(" ");
  const body = cleanSummary || fallbackSnippet;
  const aiNotice =
    sanitizeCueText(opts.aiNoticeText ?? "") ||
    "본 영상은 AI 기술을 활용하여 제작되었습니다.";
  const phone = opts.portalPhone || PORTAL_META.phone;
  const admissionsUrl = opts.admissionsUrl || PORTAL_META.admissionUrl;
  const deptTag = cleanDept.replace(/\s+/g, "");
  const formatTags =
    opts.aspectRatio === "9:16"
      ? ["#유튜브쇼츠", "#쇼츠", "#릴스"]
      : ["#학과소개", "#대학홍보"];
  const uniqueTags = Array.from(
    new Set([
      "#충남도립대학교",
      "#충남도립대",
      deptTag ? `#${deptTag}` : "",
      "#입시홍보",
      "#수시모집",
      ...formatTags,
    ].filter(Boolean)),
  );

  const lines: string[] = [`[충남도립대학교 ${cleanDept}] ${cleanTitle}`];
  if (body) {
    lines.push("", body);
  }
  lines.push(
    "",
    `※ ${aiNotice} (2026 「AI 기본법」 제31조 고지)`,
    `입학 문의: 충남도립대학교 입학홍보처 (${phone}) | ${admissionsUrl}`,
    "",
    uniqueTags.join(" "),
  );
  return lines.join("\n");
}

/**
 * 학교 홈페이지 게시판·배너에 직접 삽입할 안전한 `<iframe>` 임베드 코드를 생성합니다.
 * URL에 `?embed=1`을 보장하고 `title` 속성의 HTML 특수문자를 이스케이프합니다.
 */
export function buildIframeEmbedHtml(
  url: string,
  title: string,
  aspectRatio?: AspectRatioCode,
): string {
  const trimmed = String(url ?? "").trim();
  const safeBase =
    /^https?:\/\//i.test(trimmed) || trimmed.startsWith("/") ? trimmed : "/shorts";
  const embedUrl = safeBase.includes("embed=1")
    ? safeBase
    : safeBase.includes("?")
      ? `${safeBase}&embed=1`
      : `${safeBase}?embed=1`;
  const escapedSrc = embedUrl.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const escapedTitle = String(title || "충남도립대학교 입시 홍보영상")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const isVertical = aspectRatio === "9:16";
  const width = isVertical ? "360" : "100%";
  const height = isVertical ? "640" : "450";
  return `<iframe src="${escapedSrc}" title="${escapedTitle}" width="${width}" height="${height}" style="border:0;border-radius:12px;max-width:100%;" allowfullscreen loading="lazy"></iframe>`;
}
/** 메모리 Blob을 임시 ObjectURL로 감싸 `<a download>` 클릭 다운로드를 실행하고 4초 뒤 URL을 해제합니다. */
function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** CORS 헤더가 없는 외부 S3/CDN Presigned URL용 새 탭 직접 다운로드 트리거(`noopener noreferrer` 적용) */
function triggerDirectUrlDownload(url: string, filename: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/**
 * 대상 URL이 백엔드 API(`API_BASE_URL`)와 동일한 오리진인지 판별합니다.
 * 외부 스토리지(S3/CloudFront 등)로 Bearer 토큰·인증 쿠키가 실려 나가는 보안 사고를 막기 위한 관문입니다.
 */
function isSameApiOrigin(targetUrl: string): boolean {
  try {
    const apiOrigin = new URL(API_BASE_URL, window.location.origin).origin;
    const targetOrigin = new URL(targetUrl, window.location.origin).origin;
    return targetOrigin === apiOrigin;
  } catch {
    return false;
  }
}

// ==========================================================================
// 2. 공개 다운로드 진입점 (1단계 실서버 MP4 → 2단계 캔버스 녹화 → 3단계 SRT)
// ==========================================================================
/**
 * 실제 영상 파일 다운로드:
 * 1) 백엔드/스토리지 videoUrl이 존재하면 안전 스킴 검증 후 실제 MP4 파일 다운로드
 * 2) 동일 API 오리진 경로일 때만 Authorization 헤더를 첨부(외부 S3 Presigned URL로 토큰 유출 방지)
 * 3) 로컬 목업 모드(allowClientFallback=true)에서는 캔버스 기반 프리뷰 비디오(MP4/WebM) 생성
 */
export async function downloadVideoAsset(opts: {
  title: string;
  dept: string;
  durationSec: number;
  version?: number;
  videoUrl?: string | null;
  thumbColor?: string;
  cues?: SubtitleCue[];
  aspectRatio?: AspectRatioCode;
  /** false(실서버 모드)일 때 서버 MP4 다운로드 실패 시 가짜 캔버스 폴백을 금지하고 예외 반환 */
  allowClientFallback?: boolean;
}): Promise<{ filename: string; format: string }> {
  const baseName = sanitizeFileName(
    `${opts.title}${opts.version ? `_v${opts.version}` : ""}`,
    "cnsu_promo_video",
  );
  const allowFallback = opts.allowClientFallback ?? true;

  // 1) 실제 서버 영상 URL이 있는 경우 (절대 http/https 및 동일 오리진 리버스프록시 상대경로 `/api/...` 허용)
  const resolvedUrl = resolveMediaUrl(opts.videoUrl);
  if (resolvedUrl && (/^https?:\/\//.test(resolvedUrl) || resolvedUrl.startsWith("/"))) {
    const filename = `${baseName}.mp4`;
    const controller = new AbortController();
    // 대용량 영상 전송 중 무한 대기를 방지하기 위한 60초 요청 타임아웃
    const timeoutId =
      typeof window !== "undefined" ? window.setTimeout(() => controller.abort(), 60_000) : null;
    try {
      const sameApi = typeof window !== "undefined" && isSameApiOrigin(resolvedUrl);
      const token = sameApi ? getStoredAccessToken() : null;
      const reqEpoch = sameApi ? getSessionEpoch() : 0;
      const res = await fetch(resolvedUrl, {
        credentials: sameApi ? "include" : "omit",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        signal: controller.signal,
      });
      // 동일 API 서버에서 401이 돌아오면 세션 만료 브로드캐스트 후 사용자에게 재로그인 안내
      if (sameApi && res.status === 401) {
        notifySessionExpiredIfActive(reqEpoch, token);
        throw new Error("세션이 만료되었습니다. 다시 로그인한 뒤 내려받아 주세요.");
      }
      if (res.ok) {
        const ct = (res.headers.get("content-type") ?? "").toLowerCase();
        // 리버스 프록시/에러 페이지가 200 OK로 HTML·JSON을 돌려주는 경우 깨진 .mp4 저장을 차단합니다.
        if (ct.includes("text/html") || ct.includes("application/json") || ct.includes("text/plain")) {
          throw new Error("영상 파일 대신 오류 응답을 받았습니다. 잠시 후 다시 시도해 주세요.");
        }
        const blob = await res.blob();
        if (!blob || blob.size === 0) {
          throw new Error("내려받은 영상 파일이 비어 있습니다. 잠시 후 다시 시도해 주세요.");
        }
        triggerBlobDownload(blob, filename);
        return { filename, format: "MP4" };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw new Error("영상 다운로드 요청 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.");
      }
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error("영상 다운로드 요청 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.");
      }
      // 위에서 명시적으로 판별한 세션 만료·오류 응답·빈 파일 예외는 폴백으로 삼키지 않고 호출부로 그대로 전달합니다.
      if (
        err instanceof Error &&
        (err.message.includes("세션이 만료") ||
          err.message.includes("오류 응답") ||
          err.message.includes("비어 있습니다"))
      ) {
        throw err;
      }
      // 외부 S3/CDN Presigned GET URL이 CORS 헤더 없이 Content-Disposition: attachment로 내려주는 경우 직접 링크 다운로드
      if (!allowFallback && typeof window !== "undefined" && !isSameApiOrigin(resolvedUrl)) {
        triggerDirectUrlDownload(resolvedUrl, filename);
        return { filename, format: "MP4" };
      }
    } finally {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    }
  }

  // 실서버 모드에서는 가짜 캔버스 영상으로 속이지 않고 명확한 실패 예외를 발생시킵니다.
  if (!allowFallback) {
    throw new Error("서버에서 생성된 최종 MP4 파일을 내려받을 수 없습니다. 잠시 후 다시 시도해 주세요.");
  }

  // 2) 로컬 목업 모드: 브라우저 캔버스 기반 실제 재생 가능한 16:9 / 9:16 프리뷰 비디오 생성
  if (typeof window !== "undefined" && typeof MediaRecorder !== "undefined") {
    let stream: MediaStream | null = null;
    try {
      const isVertical = opts.aspectRatio === "9:16";
      const width = isVertical ? 720 : 1280;
      const height = isVertical ? 1280 : 720;
      const pad = isVertical ? 48 : 64;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        // 브라우저가 지원하는 코덱 중 MP4(H.264)를 최우선, 미지원 시 WebM(VP9/기본) 순으로 선택
        const mimeCandidates = [
          { mime: "video/mp4;codecs=avc1", ext: "mp4", label: "MP4" },
          { mime: "video/mp4", ext: "mp4", label: "MP4" },
          { mime: "video/webm;codecs=vp9", ext: "webm", label: "WebM" },
          { mime: "video/webm", ext: "webm", label: "WebM" },
        ];
        const picked = mimeCandidates.find((c) => MediaRecorder.isTypeSupported(c.mime));
        if (picked) {
          stream = canvas.captureStream(24);
          const recorder = new MediaRecorder(stream, { mimeType: picked.mime });
          const chunks: BlobPart[] = [];
          recorder.ondataavailable = (e) => {
            if (e.data.size > 0) chunks.push(e.data);
          };

          let recorderErrored = false;
          const done = new Promise<Blob>((resolve, reject) => {
            recorder.onstop = () => resolve(new Blob(chunks, { type: picked.mime }));
            recorder.onerror = () => {
              recorderErrored = true;
              reject(new Error("MediaRecorder encoding failed"));
            };
          });
          // 프레임 루프 도중 MediaRecorder가 비동기 실패해도 unhandledrejection이 발생하지 않도록 즉시 핸들러 연결 (v2.28 L2)
          done.catch(() => {});

          /** 캔버스에 대학 헤더·제목·대표 자막·진행 바를 그려 1초 분량 프리뷰 프레임을 렌더링합니다. */
          const drawFrame = (progress: number) => {
            const grad = ctx.createLinearGradient(0, 0, width, height);
            grad.addColorStop(0, opts.thumbColor || "#0F3D75");
            grad.addColorStop(1, "#0B0F17");
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, width, height);

            ctx.fillStyle = "rgba(255,255,255,0.88)";
            ctx.font = `600 ${isVertical ? 22 : 24}px Pretendard, sans-serif`;
            ctx.fillText(`충남도립대학교 · ${opts.dept}`, pad, 72);

            ctx.fillStyle = "rgba(255,255,255,0.75)";
            ctx.font = `500 ${isVertical ? 18 : 20}px Pretendard, sans-serif`;
            ctx.fillText("AI 생성 영상", width - pad - 120, 72);

            ctx.fillStyle = "#FFFFFF";
            ctx.font = `700 ${isVertical ? 36 : 44}px Pretendard, sans-serif`;
            ctx.fillText(opts.title.slice(0, isVertical ? 18 : 28), pad, Math.round(height * 0.47));

            const cueText = opts.cues?.[0]?.text ?? `${opts.dept} 입시 홍보영상 (${opts.durationSec}초)`;
            const subY = height - (isVertical ? 220 : 160);
            ctx.fillStyle = "rgba(0,0,0,0.72)";
            ctx.fillRect(pad, subY, width - pad * 2, 74);
            ctx.fillStyle = "#FFFFFF";
            ctx.font = `700 ${isVertical ? 24 : 28}px Pretendard, sans-serif`;
            ctx.fillText(cueText.slice(0, isVertical ? 24 : 44), pad + 24, subY + 48);

            const barY = height - 50;
            ctx.fillStyle = "rgba(255,255,255,0.25)";
            ctx.fillRect(pad, barY, width - pad * 2, 6);
            ctx.fillStyle = "#38BDF8";
            ctx.fillRect(pad, barY, Math.round((width - pad * 2) * progress), 6);
          };

          recorder.start();
          const steps = 16;
          for (let i = 0; i <= steps; i++) {
            if (recorderErrored) break;
            drawFrame(i / steps);
            await new Promise((r) => window.setTimeout(r, 60));
          }
          if (!recorderErrored && recorder.state !== "inactive") {
            recorder.stop();
          }
          const blob = await done;
          const filename = `${baseName}.${picked.ext}`;
          triggerBlobDownload(blob, filename);
          return { filename, format: picked.label };
        }
      }
    } catch {
      // MediaRecorder 미지원/인코딩 실패 시 아래 3단계 SRT 자막 폴백으로 이어집니다.
    } finally {
      // 캔버스 캡처 미디어 트랙을 명시 종료해 브라우저 메모리·GPU 점유 누수를 방지합니다.
      stream?.getTracks().forEach((track) => track.stop());
    }
  }

  // 3) 최후 폴백: 자막 SRT 파일 다운로드 (공용 buildSrtContent 재사용)
  const srtLines = buildSrtContent(opts.cues);
  const blob = new Blob(["\uFEFF" + (srtLines || opts.title)], {
    type: "text/plain;charset=utf-8",
  });
  const filename = `${baseName}.srt`;
  triggerBlobDownload(blob, filename);
  return { filename, format: "SRT" };
}
