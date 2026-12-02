/**
 * 외부 오디오 파일 없이도 TTS 선택 시 즉각적인 청각 피드백을 제공하는 경량 샘플 프리뷰
 */
export function playVoicePreview(freq: number, label: string) {
  if (typeof window === "undefined") return;

  if (typeof window.speechSynthesis !== "undefined") {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(
      `안녕하세요. 충남도립대학교 입시 홍보영상 ${label} 안내 음성입니다.`,
    );
    utter.lang = "ko-KR";
    utter.rate = 1.02;
    utter.pitch = freq > 480 ? 1.12 : freq < 360 ? 0.85 : 1.0;
    window.speechSynthesis.speak(utter);
    return;
  }

  try {
    const AudioCtx = window.AudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {
    // ignore audio autoplay restrictions
  }
}
