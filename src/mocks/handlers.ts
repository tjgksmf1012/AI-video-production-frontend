import { http, HttpResponse } from "msw";

const API_BASE = "http://localhost:8080/api/v1";

/** MSW 목 서버 핸들러 (Spring Boot API 규격 및 public/samples/tts/*.wav와 동기화) */
export const handlers = [
  http.get(`${API_BASE}/meta/options`, () => {
    return HttpResponse.json({
      tts_voices: [
        { code: "ko_female_bright", name: "서연 (여성 · 밝은 홍보 톤)", gender: "FEMALE", tone: "bright", sample_url: "/samples/tts/ko_female_bright.wav" },
        { code: "ko_male_trust", name: "민준 (남성 · 차분한 신뢰 톤)", gender: "MALE", tone: "calm", sample_url: "/samples/tts/ko_male_trust.wav" },
        { code: "ko_female_anchor", name: "지우 (여성 · 아나운서 톤)", gender: "FEMALE", tone: "anchor", sample_url: "/samples/tts/ko_female_anchor.wav" },
      ],
      subtitle_styles: [
        { code: "clean_white", name: "기본 화이트 + 그림자", accent: "#FFFFFF" },
        { code: "highlight_yellow", name: "노란 강조 박스", accent: "#FACC15" },
        { code: "navy_bar", name: "네이비 하단 자막 바", accent: "#1E3A8A" },
      ],
      reject_reasons: [
        { code: "SCRIPT_ERROR", label: "대본/정보 오류" },
        { code: "VOICE_UNNATURAL", label: "음성 어색/발음 오류" },
        { code: "SUBTITLE_SYNC", label: "자막 오타/싱크 불일치" },
        { code: "VIDEO_QUALITY", label: "영상 품질/일관성 미흡" },
        { code: "OTHER", label: "기타" },
      ],
    });
  }),
];
