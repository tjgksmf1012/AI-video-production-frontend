import { describe, expect, it, vi } from "vitest";

import {
  ApiError,
  extractErrorMessage,
  normalizeFieldErrors,
  uploadToPresignedUrl,
} from "@/lib/api/client";
import { unwrapListResponse } from "@/lib/api/types";
import {
  buildPublicShareUrl,
  PORTAL_META,
  resolveMediaUrl,
  sanitizeFileName,
  sanitizeInternalPath,
  stripMediaSignatureQuery,
} from "@/lib/config";
import { neutralizeCsvCell } from "@/lib/utils/csv";
import {
  addDays,
  formatDDay,
  formatDurationTimecode,
  formatKrwApprox,
  formatUsd,
  getTodayKstStr,
  subtractDays,
} from "@/lib/utils/date";
import { diffWords, shouldUseTwoLineDiff } from "@/lib/utils/diff";
import { evaluateLocalPromptCoach, sanitizeCurrentSlotsForApi } from "@/lib/utils/prompt-coach";
import {
  calcVideoClipsCostUsd,
  countSpeechChars,
  DEFAULT_SCENARIO_PRESETS,
  estimateSpeechSec,
  SCRIPT_CHAR_LIMITS,
} from "@/types/domain";

describe("Security & URL Guards (config.ts)", () => {
  it("blocks open redirects and repeated BiDi/control-char strings deterministically", () => {
    expect(sanitizeInternalPath("/requests/12/review?v=2")).toBe("/requests/12/review?v=2");
    expect(sanitizeInternalPath("//evil.example/phish")).toBe("/");
    expect(sanitizeInternalPath("/\\evil.example")).toBe("/");
    expect(sanitizeInternalPath("https://evil.example")).toBe("/");
    // QA9 P1-13 regression: stateful /g regex used to alternate true/false on repeated calls
    const bidiPayload = "/requests/\u202E12";
    for (let i = 0; i < 6; i++) {
      expect(sanitizeInternalPath(bidiPayload)).toBe("/");
      expect(resolveMediaUrl("https://cdn.example.com/\u202Evideo.mp4")).toBeNull();
    }
  });

  it("normalizes safe media URLs and rejects unsafe schemes", () => {
    expect(resolveMediaUrl("javascript:alert(1)")).toBeNull();
    expect(resolveMediaUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(resolveMediaUrl("data:image/png;base64,iVBORw0KGgo=")).toBe(
      "data:image/png;base64,iVBORw0KGgo=",
    );
    expect(resolveMediaUrl("/samples/campus/ai-lab.jpg")).toBe("/samples/campus/ai-lab.jpg");
    expect(resolveMediaUrl("/api/v1/files/videos/abc.mp4")).toBe(
      "http://localhost:8080/api/v1/files/videos/abc.mp4",
    );
    expect(resolveMediaUrl("blob:http://localhost:3000/1234")).toBe(
      "blob:http://localhost:3000/1234",
    );
  });

  it("sanitizes filenames, strips ephemeral media HMAC signatures, and builds canonical share URL", () => {
    expect(sanitizeFileName("학과\u202E안내/2027:최종?.mp4")).toBe("학과안내_2027_최종_.mp4");
    expect(sanitizeFileName("   ", "fallback.mp4")).toBe("fallback.mp4");
    expect(buildPublicShareUrl(42)).toBe("https://ipsi.cnsu.ac.kr/shorts/42");
    expect(
      stripMediaSignatureQuery("/api/v1/files/photos/abc123.jpg?exp=1799999999&sig=SIG_ONE"),
    ).toBe("/api/v1/files/photos/abc123.jpg");
    expect(
      stripMediaSignatureQuery(
        "http://localhost:8080/api/v1/files/photos/abc123.jpg?exp=1800000005&sig=SIG_TWO",
      ),
    ).toBe("/api/v1/files/photos/abc123.jpg");
    expect(stripMediaSignatureQuery("/samples/campus/cnsu-campus-summer.jpg")).toBe(
      "/samples/campus/cnsu-campus-summer.jpg",
    );
  });
});

describe("CSV Formula Injection Defense (csv.ts)", () => {
  it("neutralizes Excel/Calc formula prefixes including control chars and pipe, and quotes embedded commas/quotes", () => {
    expect(neutralizeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(neutralizeCsvCell("+1+1")).toBe("'+1+1");
    expect(neutralizeCsvCell("-100")).toBe("'-100");
    expect(neutralizeCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(neutralizeCsvCell("\u0000=HYPERLINK(\"http://evil.invalid\")")).toBe(
      "'\u0000=HYPERLINK(\"\"http://evil.invalid\"\")".replace(
        /^'/,
        '"\'',
      ) + '"',
    );
    expect(neutralizeCsvCell("|/bin/sh")).toBe("'|/bin/sh");
    expect(neutralizeCsvCell('충남도립대, "수시" 모집')).toBe('"충남도립대, ""수시"" 모집"');
    expect(neutralizeCsvCell("일반 텍스트")).toBe("일반 텍스트");
  });
});

describe("Korean Speech Spec & Formatting (domain.ts / date.ts)", () => {
  it("counts non-space Korean chars at 4.2 chars/sec standard", () => {
    expect(countSpeechChars("충남도립대 컴퓨터공학과 전액장학금")).toBe(16);
    expect(estimateSpeechSec("충남도립대 컴퓨터공학과 전액장학금")).toBe(3.8);
    expect(SCRIPT_CHAR_LIMITS[10].hardMax).toBe(48);
    expect(SCRIPT_CHAR_LIMITS[15].hardMax).toBe(72);
    expect(SCRIPT_CHAR_LIMITS[20].hardMax).toBe(96);
    expect(SCRIPT_CHAR_LIMITS[25].hardMax).toBe(120);
    expect(SCRIPT_CHAR_LIMITS[30].hardMax).toBe(144);
  });

  it("formats USD, KRW approx, and timecodes consistently", () => {
    expect(formatDurationTimecode(0)).toBe("00:00");
    expect(formatDurationTimecode(65)).toBe("01:05");
    expect(formatUsd(1.68)).toBe("$1.68");
    expect(formatKrwApprox(10)).toContain("원");
  });

  it("matches backend BigDecimal HALF_UP clip cost rounding and v2.33 version", () => {
    expect(calcVideoClipsCostUsd(10, "720p")).toBe(1.57);
    expect(calcVideoClipsCostUsd(15, "720p")).toBe(2.36);
    expect(calcVideoClipsCostUsd(15, "1080p")).toBe(3.53);
    expect(calcVideoClipsCostUsd(25, "720p")).toBe(3.93);
    expect(calcVideoClipsCostUsd(30, "720p")).toBe(4.71);
    expect(calcVideoClipsCostUsd(30, "1080p")).toBe(7.05);
    expect(PORTAL_META.version).toBe("v2.33");
  });

  it("uses dynamic 5s cut counts (10s=2cuts, 25s=5cuts) in local prompt coach (v2.33)", () => {
    const coach10 = evaluateLocalPromptCoach({
      title: "수시 1차 마감 10초 티저",
      dept: "입학홍보처",
      purpose: "등록금 0원 핵심 안내",
      durationSec: 10,
      documentIds: [],
    });
    const coach25 = evaluateLocalPromptCoach({
      title: "캠퍼스 25초 안내",
      dept: "컴퓨터공학과",
      purpose: "실습실과 장학금 소개",
      durationSec: 25,
      documentIds: [],
    });
    expect(coach10.slots?.find((s) => s.key === "formatAndBgm")?.value).toContain("10초(5초×2컷)");
    expect(coach25.slots?.find((s) => s.key === "formatAndBgm")?.value).toContain("25초(5초×5컷)");
  });

  it("keeps official photo auto-attach OFF on all 7 default scenario presets (v2.32)", () => {
    expect(DEFAULT_SCENARIO_PRESETS).toHaveLength(7);
    expect(DEFAULT_SCENARIO_PRESETS.every((p) => !p.autoOfficialPhotos && p.active)).toBe(true);
  });

  it("guards calcVideoClipsCostUsd and countSpeechChars against invalid or nullish inputs (v2.28)", () => {
    expect(calcVideoClipsCostUsd(Number.NaN, "720p")).toBe(0);
    expect(calcVideoClipsCostUsd(-10, "1080p")).toBe(0);
    expect(calcVideoClipsCostUsd(15, "4K" as unknown as "720p")).toBe(2.36);
    expect(countSpeechChars(null as unknown as string)).toBe(0);
    expect(countSpeechChars(undefined as unknown as string)).toBe(0);
    expect(estimateSpeechSec(null as unknown as string)).toBe(0);
  });
});

describe("Review Room Subtitle Word Diff (diff.ts)", () => {
  it("computes minimal word diff and switches to two-line mode on heavy edits", () => {
    const smallDiff = diffWords(
      "충남도립대학교 2027 수시 모집 안내입니다.",
      "충남도립대학교 2027 정시 모집 안내입니다.",
    );
    expect(smallDiff.some((s) => s.type === "removed" && s.text === "수시")).toBe(true);
    expect(smallDiff.some((s) => s.type === "added" && s.text === "정시")).toBe(true);
    expect(shouldUseTwoLineDiff(smallDiff)).toBe(false);

    const heavyDiff = diffWords("완전히 다른 첫 문장입니다", "전혀 새로운 두 번째 대본으로 교체");
    expect(shouldUseTwoLineDiff(heavyDiff)).toBe(true);
  });
});

describe("API Response Unwrapping (api/types.ts)", () => {
  it("unwraps array, Spring Page, and { items } shapes safely", () => {
    expect(unwrapListResponse([1, 2])).toEqual([1, 2]);
    expect(unwrapListResponse({ content: ["a", "b"], totalElements: 2 })).toEqual(["a", "b"]);
    expect(unwrapListResponse({ items: [{ id: 1 }], total: 1 })).toEqual([{ id: 1 }]);
    expect(unwrapListResponse(null)).toEqual([]);
  });
});

describe("v2.25 Resilience Regressions (date.ts, diff.ts, config.ts)", () => {
  it("rejects calendar overflow dates and empty strings in formatDDay/subtractDays", () => {
    expect(formatDDay("")).toBe("-");
    expect(formatDDay("invalid")).toBe("-");
    expect(formatDDay("2026-02-31")).toBe("-");
    expect(formatDDay("2026-13-01")).toBe("-");
    expect(subtractDays("2026-02-31", 5)).toBe("-");
    expect(subtractDays("2026-03-05", 5)).toBe("2026-02-28");
  });

  it("handles nullish and very large inputs in diffWords without quadratic blowup", () => {
    expect(diffWords(null, undefined)).toEqual([]);
    expect(diffWords("동일 문장", "동일 문장")).toEqual([{ type: "same", text: "동일 문장" }]);
    const bigA = Array.from({ length: 400 }, (_, i) => `old${i}`).join(" ");
    const bigB = Array.from({ length: 400 }, (_, i) => `new${i}`).join(" ");
    const segs = diffWords(bigA, bigB);
    expect(segs.some((s) => s.type === "removed")).toBe(true);
    expect(segs.some((s) => s.type === "added")).toBe(true);
    expect(shouldUseTwoLineDiff(segs)).toBe(true);
  });

  it("blocks /samples/../ path traversal in resolveMediaUrl while allowing genuine samples", () => {
    expect(resolveMediaUrl("/samples/campus/cnsu-campus-summer.jpg")).toBe(
      "/samples/campus/cnsu-campus-summer.jpg",
    );
    expect(resolveMediaUrl("/samples/../login")).toBeNull();
    expect(resolveMediaUrl("/samples/campus/../../admin/settings")).toBeNull();
  });

  it("caps currentSlots keys/values and classifies 2-person dialogue before solo senior vlog", () => {
    const raw: Record<string, string> = {};
    for (let i = 0; i < 25; i++) {
      raw[`extra_${i}_${"x".repeat(45)}`] = "가".repeat(450);
    }
    raw.targetAudience = "고3 수험생";
    raw.emptyVal = "   ";
    const cleaned = sanitizeCurrentSlotsForApi(raw);
    expect(Object.keys(cleaned).length).toBe(20);
    expect(cleaned.targetAudience).toBe("고3 수험생");
    expect(cleaned.emptyVal).toBeUndefined();
    for (const [k, v] of Object.entries(cleaned)) {
      expect(k.length).toBeLessThanOrEqual(40);
      expect(v.length).toBeLessThanOrEqual(400);
    }

    const coachRes = evaluateLocalPromptCoach({
      title: "선배, 여기 진짜 전액장학금이에요? — 2인 대화",
      dept: "컴퓨터공학과",
      purpose: "수험생과 선배가 실습실을 둘러보며 대화",
      durationSec: 30,
      documentIds: [],
    });
    const voiceSlot = coachRes.slots?.find((s) => s.key === "voiceAndDialogueStyle");
    const charSlot = coachRes.slots?.find((s) => s.key === "charactersAndOutfit");
    expect(voiceSlot?.value).toBe("2인 대화 · 수험생 질문 ↔ 선배 친근한 안내 톤");
    expect(charSlot?.value).toBe("수험생+선배 2인 대화 · 캐주얼 사복/과잠");
  });

  it("normalizes Spring array/object error shapes and handles non-string fieldErrors safely (v2.27)", () => {
    expect(
      normalizeFieldErrors([
        { field: "title", defaultMessage: "제목을 입력해 주세요." },
        { field: "dept", message: "학과가 필요합니다." },
      ]),
    ).toEqual({
      title: "제목을 입력해 주세요.",
      dept: "학과가 필요합니다.",
    });
    expect(normalizeFieldErrors({ email: ["올바른 이메일 형식이 아닙니다."], count: 42 })).toEqual({
      email: "올바른 이메일 형식이 아닙니다.",
    });
    expect(normalizeFieldErrors(["유효성 오류"])).toEqual({ "0": "유효성 오류" });
    expect(normalizeFieldErrors(null)).toBeUndefined();

    const weirdErr = new ApiError(400, "입력값 검증 실패", {
      fieldErrors: { bad: 123 as unknown as string, ok: "이메일 필수" },
    });
    expect(extractErrorMessage(weirdErr)).toBe("입력값 검증 실패 (이메일 필수)");
    const onlyWeirdErr = new ApiError(400, "입력값 검증 실패", {
      fieldErrors: { bad: { nested: true } as unknown as string },
    });
    expect(extractErrorMessage(onlyWeirdErr)).toBe("입력값 검증 실패");
  });

  it("guards subtractDays and addDays against extreme offsets and sub-4-digit years (v2.27)", () => {
    expect(subtractDays("2026-01-01", 10_000_000_000)).toBe("-");
    expect(subtractDays("1000-01-01", 5)).toBe("-");
    expect(subtractDays("2026-03-01", 1)).toBe("2026-02-28");
    expect(addDays("9999-12-30", 5)).toBe(getTodayKstStr());
    expect(addDays("2026-03-01", 10_000_000_000)).toBe(getTodayKstStr());
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });

  it("exposes v2.33 portal metadata version and surfaces backend JSON errors from uploadToPresignedUrl", async () => {
    expect(PORTAL_META.version).toBe("v2.33");

    const file = new File([new Uint8Array([1, 2, 3])], "fake.png", { type: "image/png" });

    // Case 1: Local storage PUT returns structured JSON error
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: "INVALID_IMAGE_CONTENT",
            message: "이미지 파일 형식이 손상되었거나 지원하지 않는 형식입니다.",
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    try {
      await expect(
        uploadToPresignedUrl("http://localhost:8080/api/v1/uploads/direct/photos/test.png", file),
      ).rejects.toMatchObject({
        status: 400,
        code: "INVALID_IMAGE_CONTENT",
        message: "이미지 파일 형식이 손상되었거나 지원하지 않는 형식입니다.",
      });
    } finally {
      vi.unstubAllGlobals();
    }

    // Case 2: S3/MinIO returns non-JSON XML error -> clean fallback preserved
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response("<Error><Code>AccessDenied</Code></Error>", {
          status: 403,
          headers: { "Content-Type": "application/xml" },
        }),
      ),
    );
    try {
      await expect(
        uploadToPresignedUrl("https://bucket.s3.ap-northeast-2.amazonaws.com/test.png", file),
      ).rejects.toMatchObject({
        status: 403,
        code: "PRESIGNED_UPLOAD_FAILED",
        message: "파일 스토리지 업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
