import { resolveMediaUrl } from "@/lib/config";

/**
 * 성우 샘플 오디오(/samples/tts/{code}.wav 또는 서버 오디오 URL) 재생 + 정지 제어.
 * - 재생 세대 토큰(playbackSeq)으로 정지 후 늦게 도착한 onerror가 TTS 폴백을 재실행하는 경합을 차단합니다.
 */

let currentAudio: HTMLAudioElement | null = null;
let currentUtterance: SpeechSynthesisUtterance | null = null;
let currentStopCallback: (() => void) | null = null;
let playbackSeq = 0;

const SAFE_VOICE_CODE_RE = /^[a-z0-9_-]{1,64}$/i;

export function stopVoicePreview() {
  playbackSeq += 1;
  if (currentAudio) {
    currentAudio.onended = null;
    currentAudio.onerror = null;
    try {
      currentAudio.pause();
      currentAudio.currentTime = 0;
    } catch {
      // readyState === 0 등에서 발생하는 InvalidStateError 방어
    }
    try {
      currentAudio.removeAttribute("src");
      currentAudio.load();
    } catch {
      // ignore
    }
    currentAudio = null;
  }
  if (currentUtterance) {
    currentUtterance.onend = null;
    currentUtterance.onerror = null;
    currentUtterance = null;
  }
  if (typeof window !== "undefined" && typeof window.speechSynthesis !== "undefined") {
    try {
      // Chromium에서 pause()+cancel() 조합 시 paused 상태가 고착되는 버그 회피 (v2.25)
      window.speechSynthesis.cancel();
    } catch {
      // ignore speechSynthesis security/state errors
    }
  }
  if (currentStopCallback) {
    const cb = currentStopCallback;
    currentStopCallback = null;
    cb();
  }
}

export function playVoicePreview(
  voiceCode: string,
  label: string,
  callbacks?: { onStart?: () => void; onEnd?: () => void; audioUrl?: string | null },
) {
  if (typeof window === "undefined") return;

  stopVoicePreview();
  const seq = playbackSeq;

  const finish = () => {
    if (seq !== playbackSeq) return;
    currentAudio = null;
    currentUtterance = null;
    currentStopCallback = null;
    callbacks?.onEnd?.();
  };

  currentStopCallback = () => {
    callbacks?.onEnd?.();
  };

  const resolvedCustomUrl = callbacks?.audioUrl ? resolveMediaUrl(callbacks.audioUrl) : null;
  const safeCode = SAFE_VOICE_CODE_RE.test(voiceCode) ? voiceCode : "ko_female_bright";
  const src = resolvedCustomUrl ?? `/samples/tts/${safeCode}.wav`;

  const audio = new Audio(src);
  currentAudio = audio;
  audio.onended = finish;
  audio.onerror = () => {
    if (seq !== playbackSeq) return;
    audio.onended = null;
    audio.onerror = null;
    try {
      audio.removeAttribute("src");
    } catch {
      // ignore
    }
    currentAudio = null;
    if (typeof window.speechSynthesis !== "undefined") {
      try {
        window.speechSynthesis.cancel();
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
        const utter = new SpeechSynthesisUtterance(
          `안녕하세요. 충남도립대학교 입시 홍보영상 ${label} 안내 음성입니다.`,
        );
        utter.lang = "ko-KR";
        utter.rate = 1.0;
        utter.onend = finish;
        utter.onerror = finish;
        // Chromium GC로 utterance가 중도 회수되어 onend 미발생하는 현상 방지
        currentUtterance = utter;
        window.speechSynthesis.speak(utter);
      } catch {
        finish();
      }
    } else {
      finish();
    }
  };

  callbacks?.onStart?.();
  audio.play().catch(() => {
    if (seq !== playbackSeq) return;
    audio.onerror?.(new Event("error"));
  });
}
