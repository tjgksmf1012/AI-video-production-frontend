import type { AspectRatioCode, SubtitleCue } from "@/types/domain";

function sanitizeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, "_").trim() || "cnsu_promo_video";
}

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

/**
 * 실제 영상 파일 다운로드:
 * 1) 백엔드/스토리지 videoUrl이 존재하면 실제 MP4 파일 다운로드
 * 2) 로컬 스토리지 미연동 상태에서는 실제 재생 가능한 16:9 캔버스 영상(MP4/WebM)을 즉석 생성해 다운로드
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
  const baseName = sanitizeFilename(
    `${opts.title}${opts.version ? `_v${opts.version}` : ""}`,
  );
  const allowFallback = opts.allowClientFallback ?? true;

  // 1) 실제 서버 영상 URL이 있는 경우
  if (opts.videoUrl && /^https?:\/\/|^\//.test(opts.videoUrl)) {
    try {
      const res = await fetch(opts.videoUrl);
      if (res.ok) {
        const blob = await res.blob();
        const filename = `${baseName}.mp4`;
        triggerBlobDownload(blob, filename);
        return { filename, format: "MP4" };
      }
    } catch {
      // fallback handled below
    }
  }

  if (!allowFallback) {
    throw new Error("서버에서 생성된 최종 MP4 파일을 내려받을 수 없습니다. 잠시 후 다시 시도해 주세요.");
  }

  // 2) 브라우저 캔버스 기반 실제 재생 가능한 16:9 / 9:16 프리뷰 비디오 생성 (BUG-05 수정)
  if (typeof window !== "undefined" && typeof MediaRecorder !== "undefined") {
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
          const stream = canvas.captureStream(24);
          const recorder = new MediaRecorder(stream, { mimeType: picked.mime });
          const chunks: BlobPart[] = [];
          recorder.ondataavailable = (e) => {
            if (e.data.size > 0) chunks.push(e.data);
          };

          const done = new Promise<Blob>((resolve) => {
            recorder.onstop = () => resolve(new Blob(chunks, { type: picked.mime }));
          });

          const drawFrame = (progress: number) => {
            const grad = ctx.createLinearGradient(0, 0, width, height);
            grad.addColorStop(0, opts.thumbColor || "#0F3D75");
            grad.addColorStop(1, "#0B0F17");
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, width, height);

            // Header badge
            ctx.fillStyle = "rgba(255,255,255,0.88)";
            ctx.font = `600 ${isVertical ? 22 : 24}px Pretendard, sans-serif`;
            ctx.fillText(`충남도립대학교 · ${opts.dept}`, pad, 72);

            ctx.fillStyle = "rgba(255,255,255,0.75)";
            ctx.font = `500 ${isVertical ? 18 : 20}px Pretendard, sans-serif`;
            ctx.fillText("AI 생성 영상", width - pad - 120, 72);

            // Center title
            ctx.fillStyle = "#FFFFFF";
            ctx.font = `700 ${isVertical ? 36 : 44}px Pretendard, sans-serif`;
            ctx.fillText(opts.title.slice(0, isVertical ? 18 : 28), pad, Math.round(height * 0.47));

            // Subtitle preview
            const cueText = opts.cues?.[0]?.text ?? `${opts.dept} 입시 홍보영상 (${opts.durationSec}초)`;
            const subY = height - (isVertical ? 220 : 160);
            ctx.fillStyle = "rgba(0,0,0,0.72)";
            ctx.fillRect(pad, subY, width - pad * 2, 74);
            ctx.fillStyle = "#FFFFFF";
            ctx.font = `700 ${isVertical ? 24 : 28}px Pretendard, sans-serif`;
            ctx.fillText(cueText.slice(0, isVertical ? 24 : 44), pad + 24, subY + 48);

            // Progress bar
            const barY = height - 50;
            ctx.fillStyle = "rgba(255,255,255,0.25)";
            ctx.fillRect(pad, barY, width - pad * 2, 6);
            ctx.fillStyle = "#38BDF8";
            ctx.fillRect(pad, barY, Math.round((width - pad * 2) * progress), 6);
          };

          recorder.start();
          const steps = 16;
          for (let i = 0; i <= steps; i++) {
            drawFrame(i / steps);
            await new Promise((r) => window.setTimeout(r, 60));
          }
          recorder.stop();
          const blob = await done;
          const filename = `${baseName}.${picked.ext}`;
          triggerBlobDownload(blob, filename);
          return { filename, format: picked.label };
        }
      }
    } catch {
      // fallback below
    }
  }

  // 3) 최후 폴백: 자막 SRT 파일 다운로드
  const srtLines = (opts.cues ?? [])
    .map(
      (c, i) =>
        `${i + 1}\n00:00:${String(c.startSec).padStart(2, "0")},000 --> 00:00:${String(c.endSec).padStart(2, "0")},000\n${c.text}\n`,
    )
    .join("\n");
  const blob = new Blob(["\uFEFF" + (srtLines || opts.title)], {
    type: "text/plain;charset=utf-8",
  });
  const filename = `${baseName}.srt`;
  triggerBlobDownload(blob, filename);
  return { filename, format: "SRT" };
}
