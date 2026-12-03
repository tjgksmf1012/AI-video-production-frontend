import { http, HttpResponse } from "msw";

const API_BASE = "http://localhost:8000/api/v1";

/** C1 MSW 목 서버 핸들러 뼈대 (12/4 OpenAPI 확정 후 전체 시드 확장) */
export const handlers = [
  http.get(`${API_BASE}/meta/options`, () => {
    return HttpResponse.json({
      tts_voices: [
        { code: "ko_female_bright", name: "서연 (여성 · 밝은 홍보 톤)", gender: "FEMALE", tone: "bright", sample_url: "/samples/tts/ko_female_bright.mp3" },
        { code: "ko_male_trust", name: "민준 (남성 · 차분한 신뢰 톤)", gender: "MALE", tone: "calm", sample_url: "/samples/tts/ko_male_trust.mp3" },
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
