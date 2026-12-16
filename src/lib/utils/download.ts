import {
  getSessionEpoch,
  getStoredAccessToken,
  notifySessionExpiredIfActive,
} from "@/lib/api/client";
import { API_BASE_URL, resolveMediaUrl, sanitizeFileName } from "@/lib/config";
import type { AspectRatioCode, SubtitleCue } from "@/types/domain";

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

function isSameApiOrigin(targetUrl: string): boolean {
  try {
    const apiOrigin = new URL(API_BASE_URL, window.location.origin).origin;
    const targetOrigin = new URL(targetUrl, window.location.origin).origin;
    return targetOrigin === apiOrigin;
  } catch {
    return false;
  }
}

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
      if (sameApi && res.status === 401) {
        notifySessionExpiredIfActive(reqEpoch, token);
        throw new Error("세션이 만료되었습니다. 다시 로그인한 뒤 내려받아 주세요.");
      }
      if (res.ok) {
        const ct = (res.headers.get("content-type") ?? "").toLowerCase();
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
      // fallback below
    } finally {
      stream?.getTracks().forEach((track) => track.stop());
    }
  }

  // 3) 최후 폴백: 자막 SRT 파일 다운로드 (정수 ms 변환으로 소수·60초+·.9995ms 반올림 오류 원천 차단)
  const formatSrtTime = (sec: number): string => {
    const totalMs = Math.round(Math.max(0, Number.isFinite(sec) ? sec : 0) * 1000);
    const ms = totalMs % 1000;
    const totalSec = Math.floor(totalMs / 1000);
    const s = totalSec % 60;
    const m = Math.floor(totalSec / 60) % 60;
    const h = Math.floor(totalSec / 3600);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
  };
  const srtLines = (opts.cues ?? [])
    .map(
      (c, i) =>
        `${i + 1}\n${formatSrtTime(c.startSec)} --> ${formatSrtTime(c.endSec)}\n${c.text}\n`,
    )
    .join("\n");
  const blob = new Blob(["\uFEFF" + (srtLines || opts.title)], {
    type: "text/plain;charset=utf-8",
  });
  const filename = `${baseName}.srt`;
  triggerBlobDownload(blob, filename);
  return { filename, format: "SRT" };
}
