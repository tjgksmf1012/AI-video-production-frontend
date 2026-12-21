/**
 * [성우·BGM 오디오 미리듣기 재생기 (HTMLAudio + SpeechSynthesis 폴백)]
 * - 역할: 제작 스튜디오(S02) 등에서 성우 샘플 WAV 파일 또는 백엔드 미리듣기 URL을
 *   단일 채널(동시 재생 방지)로 재생·정지합니다.
 * - 연결: `resolveMediaUrl`(`src/lib/config.ts`)을 사용하며, 오디오 파일이 없거나 재생이
 *   차단된 환경에서는 브라우저 내장 `window.speechSynthesis`(한국어 TTS)로 자동 폴백합니다.
 * - 핵심 동시성/브라우저 버그 방어:
 *   1) `playbackSeq` 세대 토큰으로 정지/전환 후 뒤늦게 도착한 이전 오디오의 `onerror`가
 *      새 재생을 덮어쓰거나 TTS 폴백을 오발동하는 경합(race condition)을 원천 차단합니다.
 *   2) `SAFE_VOICE_CODE_RE` 화이트리스트로 경로 역참조(`../`) 등 안전하지 않은 파일 경로 조합을 막습니다.
 */
import { resolveMediaUrl } from "@/lib/config";

// ==========================================================================
// 1. 모듈 전역 단일 재생 채널 상태 & 코드 검증 정규식
// ==========================================================================
let currentAudio: HTMLAudioElement | null = null;
let currentUtterance: SpeechSynthesisUtterance | null = null;
let currentStopCallback: (() => void) | null = null;
/** 재생 요청마다 증가하는 단조 세대 카운터 (비동기 이벤트의 유효성 판별용) */
let playbackSeq = 0;

/** 정적 샘플 경로 `/samples/tts/{code}.wav` 조합 시 경로 주입을 방지하는 안전 코드 정규식 */
const SAFE_VOICE_CODE_RE = /^[a-z0-9_-]{1,64}$/i;

// ==========================================================================
// 2. 재생 정지 & 미리듣기 시작 함수
// ==========================================================================
/**
 * 현재 재생 중인 샘플 오디오 및 브라우저 TTS 합성을 즉시 중단하고 리소스를 해제합니다.
 * 이전 재생 호출자가 등록한 `onEnd` 콜백(`currentStopCallback`)도 일관되게 호출해 UI 재생 아이콘을 정리합니다.
 */
export function stopVoicePreview() {
  // 세대 토큰을 먼저 증가시켜 이후 도착할 이전 오디오의 onended/onerror 이벤트를 모두 무효화합니다.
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
      // src를 제거하고 load()를 호출해 브라우저 네트워크 버퍼 점유를 즉시 반환합니다.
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

/**
 * 지정한 성우 코드 또는 커스텀 오디오 URL로 샘플 음성을 재생합니다.
 * - 기존 재생이 있으면 먼저 `stopVoicePreview()`로 정리해 소리가 겹치지 않게 합니다.
 * - 1차: 서버/정적 오디오(`HTMLAudioElement`) 재생 → 실패 시 2차: Web `SpeechSynthesis` 한국어 안내 발화.
 */
export function playVoicePreview(
  voiceCode: string,
  label: string,
  callbacks?: { onStart?: () => void; onEnd?: () => void; audioUrl?: string | null },
) {
  if (typeof window === "undefined") return;

  stopVoicePreview();
  const seq = playbackSeq;

  // 현재 세대(seq)에 속한 종료 이벤트만 수용해 후속 재생 상태를 오염시키지 않습니다.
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
    // 2차 폴백: 샘플 WAV 로드 실패 또는 오프라인 환경에서 Web SpeechSynthesis로 즉시 안내 음성 제공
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
  // 일부 브라우저에서 audio.play() 프로미스 거부(자동재생 정책/디코딩 오류) 시 onerror가 별도 발생하지 않아 수동 위임합니다.
  audio.play().catch(() => {
    if (seq !== playbackSeq) return;
    audio.onerror?.(new Event("error"));
  });
}
