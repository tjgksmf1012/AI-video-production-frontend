/**
 * 성우 샘플 오디오(/samples/tts/{code}.wav) 실제 재생 + 정지 제어
 * 오디오 파일 로드 실패 시 브라우저 Web Speech API로 우아하게 폴백
 */

let currentAudio: HTMLAudioElement | null = null;
let currentStopCallback: (() => void) | null = null;

export function stopVoicePreview() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio = null;
  }
  if (typeof window !== "undefined" && typeof window.speechSynthesis !== "undefined") {
    window.speechSynthesis.cancel();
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
  callbacks?: { onStart?: () => void; onEnd?: () => void },
) {
  if (typeof window === "undefined") return;

  stopVoicePreview();

  const finish = () => {
    currentAudio = null;
    currentStopCallback = null;
    callbacks?.onEnd?.();
  };

  currentStopCallback = () => {
    callbacks?.onEnd?.();
  };

  const audio = new Audio(`/samples/tts/${voiceCode}.wav`);
  currentAudio = audio;
  audio.onended = finish;
  audio.onerror = () => {
    if (typeof window.speechSynthesis !== "undefined") {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(
        `안녕하세요. 충남도립대학교 입시 홍보영상 ${label} 안내 음성입니다.`,
      );
      utter.lang = "ko-KR";
      utter.rate = 1.0;
      utter.onend = finish;
      utter.onerror = finish;
      callbacks?.onStart?.();
      window.speechSynthesis.speak(utter);
    } else {
      finish();
    }
  };

  callbacks?.onStart?.();
  audio.play().catch(() => {
    audio.onerror?.(new Event("error"));
  });
}
