/**
 * 프론트엔드 핵심 보안 가드, 도메인 산술·포맷 유틸리티, API 응답/에러 정규화 및
 * 누적 회귀 버그(QA9, v2.25~v2.33) 방어선을 일괄 검증하는 테스트 스위트.
 *
 * - 보호 대상 모듈:
 *   - `@/lib/config`: 내부 리다이렉트·미디어 URL·파일명 정제, HMAC 서명 쿼리 제거, 공식 공유 URL 조립
 *   - `@/lib/utils/csv`: 엑셀/Calc CSV 수식 인젝션 방어
 *   - `@/types/domain`, `@/lib/utils/date`: 한국어 발화 글자 수·예상 시간, 클립 비용 반올림, 날짜/금액 포맷
 *   - `@/lib/utils/diff`: 검토실 자막 단어 단위 Diff 및 대량 입력 성능 방어
 *   - `@/lib/api/types`, `@/lib/api/client`: Spring Page/배열 응답 언래핑, 필드 오류 정규화, Presigned 업로드 오류 전달
 *   - `@/lib/utils/prompt-coach`: 슬롯 API 정제 상한 및 2인 대화 우선 분류 규칙
 */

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
  resolveRequestThumbnailUrl,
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
import {
  buildIframeEmbedHtml,
  buildSrtContent,
  buildUploadCaptionText,
  formatSrtTimestamp,
} from "@/lib/utils/download";
import { evaluateLocalPromptCoach, sanitizeCurrentSlotsForApi } from "@/lib/utils/prompt-coach";
import {
  calcVideoClipsCostUsd,
  countSpeechChars,
  DEFAULT_SCENARIO_PRESETS,
  estimateSpeechSec,
  SCRIPT_CHAR_LIMITS,
} from "@/types/domain";

// ==========================================================================
// 1. URL·오픈 리다이렉트·미디어 경로·파일명 보안 가드 (`config.ts`)
// ==========================================================================

/**
 * 로그인 후 복귀 경로, 미디어 `<img/video src>`, 다운로드 파일명 등 외부 입력을 거치는 URL·문자열 가드를 검증한다.
 */
describe("Security & URL Guards (config.ts)", () => {
  // 프로토콜 상대 URL(`//evil`), 역슬래시 우회(`/\evil`), 외부 오리진 오픈 리다이렉트를 차단하고
  // BiDi 제어문자(`\u202E`) 포함 입력을 여러 번 반복 검사해도 항상 동일하게 거부되는지 검증한다.
  it("blocks open redirects and repeated BiDi/control-char strings deterministically", () => {
    expect(sanitizeInternalPath("/requests/12/review?v=2")).toBe("/requests/12/review?v=2");
    expect(sanitizeInternalPath("//evil.example/phish")).toBe("/");
    expect(sanitizeInternalPath("/\\evil.example")).toBe("/");
    expect(sanitizeInternalPath("https://evil.example")).toBe("/");
    // QA9 P1-13 회귀 방지: 전역 플래그(/g) 정규식은 lastIndex 상태를 유지해 반복 호출 시 true/false가 교차하는 버그가 있었다.
    const bidiPayload = "/requests/\u202E12";
    for (let i = 0; i < 6; i++) {
      expect(sanitizeInternalPath(bidiPayload)).toBe("/");
      expect(resolveMediaUrl("https://cdn.example.com/\u202Evideo.mp4")).toBeNull();
    }
  });

  // `javascript:` 및 스크립트 실행 가능한 `data:image/svg+xml`은 거부하고,
  // 안전한 PNG data URI·샘플 경로·백엔드 파일 API 경로·브라우저 blob URL만 허용/정규화하는지 검증한다.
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

  // 다운로드 파일명의 BiDi·OS 금지 문자 치환, 공백 시 기본 파일명 폴백, 공식 공유 URL 조립,
  // 그리고 임시 HMAC 서명 파라미터(`?exp=...&sig=...`) 제거 후 정규 경로 복원을 검증한다.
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

// ==========================================================================
// 2. CSV 내보내기 수식 인젝션 방어 (`csv.ts`)
// ==========================================================================

/**
 * 관리자/통계 CSV 다운로드 시 스프레드시트(Excel·LibreOffice Calc)에서 수식이 자동 실행되는 공격을 차단하는지 검증한다.
 */
describe("CSV Formula Injection Defense (csv.ts)", () => {
  // `=`, `+`, `-`, `@`, `|`, 제어문자 선행 수식 페이로드 앞에 작은따옴표(')를 붙여 무력화하고
  // 쉼표·큰따옴표가 포함된 일반 셀은 RFC 4180 규칙에 맞게 따옴표 이스케이프되는지 검증한다.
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

// ==========================================================================
// 3. 한국어 발화 규격, 클립 비용 계산 및 포맷팅 (`domain.ts` / `date.ts`)
// ==========================================================================

/**
 * 한국어 대본 글자 수/시간 규격(초당 4.2자), Kling 클립 비용 반올림, 기본 프리셋 정책을 검증한다.
 */
describe("Korean Speech Spec & Formatting (domain.ts / date.ts)", () => {
  // 공백 제외 한국어 글자 수 계산, 초당 4.2자 기준 예상 발화 시간, 영상 길이(10~30초)별 최대 글자 수 상한을 검증한다.
  it("counts non-space Korean chars at 4.2 chars/sec standard", () => {
    expect(countSpeechChars("충남도립대 컴퓨터공학과 전액장학금")).toBe(16);
    expect(estimateSpeechSec("충남도립대 컴퓨터공학과 전액장학금")).toBe(3.8);
    expect(SCRIPT_CHAR_LIMITS[10].hardMax).toBe(48);
    expect(SCRIPT_CHAR_LIMITS[15].hardMax).toBe(72);
    expect(SCRIPT_CHAR_LIMITS[20].hardMax).toBe(96);
    expect(SCRIPT_CHAR_LIMITS[25].hardMax).toBe(120);
    expect(SCRIPT_CHAR_LIMITS[30].hardMax).toBe(144);
  });

  // 타임코드(MM:SS), USD 소수점 2자리, 대략적 원화(KRW) 표기 포맷의 일관성을 검증한다.
  it("formats USD, KRW approx, and timecodes consistently", () => {
    expect(formatDurationTimecode(0)).toBe("00:00");
    expect(formatDurationTimecode(65)).toBe("01:05");
    expect(formatUsd(1.68)).toBe("$1.68");
    expect(formatKrwApprox(10)).toContain("원");
  });

  // 프론트엔드 예상 제작 비용 계산이 백엔드 Java `BigDecimal HALF_UP` 반올림 결과와 정확히 일치하고
  // 포털 메타 버전이 정식 v1.0으로 동기화되어 있는지 검증한다.
  it("matches backend BigDecimal HALF_UP clip cost rounding and v1.0 version", () => {
    expect(calcVideoClipsCostUsd(10, "720p")).toBe(1.57);
    expect(calcVideoClipsCostUsd(15, "720p")).toBe(2.36);
    expect(calcVideoClipsCostUsd(15, "1080p")).toBe(3.53);
    expect(calcVideoClipsCostUsd(25, "720p")).toBe(3.93);
    expect(calcVideoClipsCostUsd(30, "720p")).toBe(4.71);
    expect(calcVideoClipsCostUsd(30, "1080p")).toBe(7.05);
    expect(calcVideoClipsCostUsd(20, "720p", "kling-4.0-flash")).toBe(1.88);
    expect(calcVideoClipsCostUsd(20, "720p", "kling-4.5-preview-draft")).toBe(1.32);
    expect(calcVideoClipsCostUsd(20, "1080p", "kling-4.5-preview")).toBe(4.92);
    expect(PORTAL_META.version).toBe("v1.1.0");
  });

  // v2.33 동적 5초 컷 수 계산 검증: 10초는 2컷, 25초는 5컷으로 로컬 프롬프트 코치의 formatAndBgm 슬롯에 반영되어야 한다.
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

  // v2.42 V11 정책 검증: 기본 시나리오 프리셋 7종은 레거시 일괄 autoOfficialPhotos=false를 유지하면서
  // 각 프리셋 성격에 맞는 개별 맞춤 사진만 보유하고(비컴공 프리셋에 컴공 실습실 사진 혼입 금지) 있어야 한다.
  it("keeps tailored per-preset photos without leaking CS lab photos into non-CS presets (v2.42)", () => {
    expect(DEFAULT_SCENARIO_PRESETS).toHaveLength(7);
    expect(DEFAULT_SCENARIO_PRESETS.every((p) => !p.autoOfficialPhotos && p.active)).toBe(true);
    const nonCs = DEFAULT_SCENARIO_PRESETS.filter(
      (p) => p.code === "admission-early-scholarship" || p.code === "dept-public-police-admin",
    );
    for (const p of nonCs) {
      expect(p.photos?.length ?? 0).toBeGreaterThanOrEqual(1);
      expect(p.photos?.some((ph) => ph.imageUrl.includes("game-lab") || ph.imageUrl.includes("iot-lab"))).toBe(false);
    }
    const cs = DEFAULT_SCENARIO_PRESETS.find((p) => p.code === "dept-computer-engineering");
    expect(cs?.photos?.some((ph) => ph.imageUrl.includes("iot-lab"))).toBe(true);
  });

  // v2.28 방어 검증: NaN·음수 길이·미지원 해상도("4K")나 null/undefined 대본이 들어와도 예외 없이 안전하게 계산/폴백하는지 검증한다.
  it("guards calcVideoClipsCostUsd and countSpeechChars against invalid or nullish inputs (v2.28)", () => {
    expect(calcVideoClipsCostUsd(Number.NaN, "720p")).toBe(0);
    expect(calcVideoClipsCostUsd(-10, "1080p")).toBe(0);
    expect(calcVideoClipsCostUsd(15, "4K" as unknown as "720p")).toBe(2.36);
    expect(countSpeechChars(null as unknown as string)).toBe(0);
    expect(countSpeechChars(undefined as unknown as string)).toBe(0);
    expect(estimateSpeechSec(null as unknown as string)).toBe(0);
  });
});

// ==========================================================================
// 4. 검토실 자막 단어 단위 Diff (`diff.ts`)
// ==========================================================================

/**
 * 검토실(S07)에서 이전 버전과 현재 버전의 자막 대본 변경점을 시각화하는 단어 Diff 알고리즘을 검증한다.
 */
describe("Review Room Subtitle Word Diff (diff.ts)", () => {
  // 단어 한두 개만 바뀐 소규모 수정은 인라인 Diff를 유지하고, 문장 전체가 바뀐 대규모 수정은 가독성을 위해
  // 2줄 비교 모드(`shouldUseTwoLineDiff=true`)로 전환되는지 검증한다.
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

// ==========================================================================
// 5. API 목록 응답 형태 통합 언래핑 (`api/types.ts`)
// ==========================================================================

/**
 * 백엔드 엔드포인트마다 다를 수 있는 목록 응답 래퍼(순수 배열, Spring Page, `{ items }`, null)를 안전하게 배열로 추출하는지 검증한다.
 */
describe("API Response Unwrapping (api/types.ts)", () => {
  // 순수 배열, `{ content }` Spring Page, `{ items }` 객체, null 응답 모두 예외 없이 일관된 배열로 변환되어야 한다.
  it("unwraps array, Spring Page, and { items } shapes safely", () => {
    expect(unwrapListResponse([1, 2])).toEqual([1, 2]);
    expect(unwrapListResponse({ content: ["a", "b"], totalElements: 2 })).toEqual(["a", "b"]);
    expect(unwrapListResponse({ items: [{ id: 1 }], total: 1 })).toEqual([{ id: 1 }]);
    expect(unwrapListResponse(null)).toEqual([]);
  });
});

// ==========================================================================
// 6. v2.25~v2.33 복원력·경계값·에러 파싱 회귀 방어
// ==========================================================================

/**
 * 운영 및 QA 과정에서 발견된 날짜 롤오버, 대용량 Diff, 경로 순회, 슬롯 초과, Spring 오류 형태,
 * Presigned 스토리지 에러 파싱 등의 회귀 버그를 방지하는 통합 회귀 스위트.
 */
describe("v2.25 Resilience Regressions (date.ts, diff.ts, config.ts)", () => {
  // `2026-02-31`, `2026-13-01` 같은 존재하지 않는 달력 날짜가 JS Date 자동 롤오버(3월 3일 등)로 오인되지 않고
  // "-"로 거부되는지, 정상 날짜 감산(`2026-03-05 - 5일 = 2026-02-28`)은 정확히 동작하는지 검증한다.
  it("rejects calendar overflow dates and empty strings in formatDDay/subtractDays", () => {
    expect(formatDDay("")).toBe("-");
    expect(formatDDay("invalid")).toBe("-");
    expect(formatDDay("2026-02-31")).toBe("-");
    expect(formatDDay("2026-13-01")).toBe("-");
    expect(subtractDays("2026-02-31", 5)).toBe("-");
    expect(subtractDays("2026-03-05", 5)).toBe("2026-02-28");
  });

  // null/undefined 입력과 400단어×400단어 대용량 텍스트 비교에서도 O(N*M) 지연 폭발 없이
  // 안전하게 Diff 결과를 반환하고 2줄 비교 모드로 폴백하는지 검증한다.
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

  // `/samples/` 정적 프리픽스 하위의 실제 캠퍼스 샘플 이미지는 허용하되,
  // `../` 상위 경로 탐색(Path Traversal)으로 앱 내부 라우트에 접근하려는 시도는 차단하는지 검증한다.
  it("blocks /samples/../ path traversal in resolveMediaUrl while allowing genuine samples", () => {
    expect(resolveMediaUrl("/samples/campus/cnsu-campus-summer.jpg")).toBe(
      "/samples/campus/cnsu-campus-summer.jpg",
    );
    expect(resolveMediaUrl("/samples/../login")).toBeNull();
    expect(resolveMediaUrl("/samples/campus/../../admin/settings")).toBeNull();
  });

  // 프롬프트 코치 API 전송 전 슬롯 개수(최대 20개)·키(40자)·값(400자) 상한 절단 및 공백 값 제거를 확인하고,
  // "수험생+선배 2인 대화" 맥락이 1인 선배 브이로그보다 우선 분류되는지 검증한다.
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

  // v2.27 에러 파싱 복원력 검증: Spring Validation 배열/객체/문자열 배열 등 다양한 `fieldErrors` 형식을
  // 일관된 키-메시지 맵으로 정규화하고, 비문자열 값이 섞여 있어도 `extractErrorMessage`가 깨지지 않는지 확인한다.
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

  // v2.27 날짜 연산 경계값 검증: 극단적 일수 오프셋이나 4자리 미만/9999년 초과 연도 오버플로 발생 시
  // 깨진 날짜 문자열 대신 안전한 폴백("-" 또는 KST 오늘 날짜)을 반환하는지 확인한다.
  it("guards subtractDays and addDays against extreme offsets and sub-4-digit years (v2.27)", () => {
    expect(subtractDays("2026-01-01", 10_000_000_000)).toBe("-");
    expect(subtractDays("1000-01-01", 5)).toBe("-");
    expect(subtractDays("2026-03-01", 1)).toBe("2026-02-28");
    expect(addDays("9999-12-30", 5)).toBe(getTodayKstStr());
    expect(addDays("2026-03-01", 10_000_000_000)).toBe(getTodayKstStr());
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });

  // `uploadToPresignedUrl` 업로드 실패 시 로컬 스토리지 백엔드의 구조화된 JSON 에러는 원문 코드·메시지를
  // 그대로 노출하고, S3/MinIO의 XML 에러는 사용자 친화적 기본 메시지로 폴백하는지 검증한다.
  it("exposes v1.0 portal metadata version and surfaces backend JSON errors from uploadToPresignedUrl", async () => {
    expect(PORTAL_META.version).toBe("v1.1.0");

    const file = new File([new Uint8Array([1, 2, 3])], "fake.png", { type: "image/png" });

    // 케이스 1: 로컬 스토리지 직접 PUT 실패 시 백엔드 JSON(code/message)을 그대로 ApiError로 전달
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

    // 케이스 2: S3/MinIO가 비-JSON XML 오류를 반환하면 공통 안내 메시지로 깔끔하게 폴백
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

  // 생성 완료된 영상 버전의 대표 썸네일(thumbnailUrl)을 정적 입력 사진(thumbImageUrl)보다 우선 선택하는지 검증한다 (v2.39).
  it("prefers active/latest generated video thumbnailUrl over static thumbImageUrl", () => {
    expect(
      resolveRequestThumbnailUrl({
        currentVersion: 2,
        thumbImageUrl: "/samples/campus/cnsu-game-lab.jpg",
        versions: [
          { version: 1, thumbnailUrl: "/api/v1/files/videos/v1.jpg?exp=1&sig=a" },
          { version: 2, thumbnailUrl: "/api/v1/files/videos/v2.jpg?exp=1&sig=b" },
        ],
      }),
    ).toBe("/api/v1/files/videos/v2.jpg?exp=1&sig=b");

    expect(
      resolveRequestThumbnailUrl({
        currentVersion: 3,
        thumbImageUrl: "/samples/campus/cnsu-game-lab.jpg",
        versions: [
          { version: 1, thumbnailUrl: "/api/v1/files/videos/v1.jpg" },
          { version: 3, thumbnailUrl: null },
        ],
      }),
    ).toBe("/api/v1/files/videos/v1.jpg");

    expect(
      resolveRequestThumbnailUrl({
        currentVersion: 1,
        thumbImageUrl: "/samples/campus/cnsu-campus-summer.jpg",
        versions: [],
      }),
    ).toBe("/samples/campus/cnsu-campus-summer.jpg");
  });

  // v2.41 실무 업로드 유틸 검증: SRT 타임스탬프·겹침 클램핑·ASS/HTML 태그 정제
  it("builds sanitized non-overlapping SRT subtitle output (v2.41)", () => {
    expect(formatSrtTimestamp(0)).toBe("00:00:00,000");
    expect(formatSrtTimestamp(65.432)).toBe("00:01:05,432");
    const srt = buildSrtContent([
      { index: 1, startSec: 0, endSec: 6.5, sceneLabel: "1컷", text: "{\\fs99}<<>font>충남도립대 컴퓨터공학과" },
      { index: 2, startSec: 5.0, endSec: 10.0, sceneLabel: "2컷", text: "전액 장학금으로 시작하세요!" },
      { index: 3, startSec: 10.0, endSec: 12.0, sceneLabel: "3컷", text: "   " },
    ]);
    expect(srt).toContain("00:00:00,000 --> 00:00:05,000");
    expect(srt).toContain("00:00:05,000 --> 00:00:10,000");
    expect(srt).not.toContain("<font");
    expect(srt).not.toContain("\\fs99");
    expect(srt).toContain("충남도립대 컴퓨터공학과");
    expect(srt).not.toContain("\n3\n");
  });

  // v2.41 유튜브·SNS·홈페이지 업로드 문구 생성 및 안전한 iframe 임베드 코드 검증
  it("builds YouTube/SNS upload captions with AI notice and safe iframe embed snippets (v2.41)", () => {
    const caption916 = buildUploadCaptionText({
      title: "나의 미래를 코딩하다",
      dept: "컴퓨터공학과",
      durationSec: 30,
      aspectRatio: "9:16",
      summary: "",
      cues: [{ index: 1, startSec: 0, endSec: 5, sceneLabel: "1컷", text: "실습 중심 교육으로 취업까지!" }],
    });
    expect(caption916).toContain("[충남도립대학교 컴퓨터공학과] 나의 미래를 코딩하다");
    expect(caption916).toContain("실습 중심 교육으로 취업까지!");
    expect(caption916).toContain("AI 기본법");
    expect(caption916).toContain("#유튜브쇼츠");
    expect(caption916).toContain("#컴퓨터공학과");

    const embed169 = buildIframeEmbedHtml(
      "https://portal.example.edu/shorts/12",
      '충남도립대 "홍보" <script>',
      "16:9",
    );
    expect(embed169).toContain('src="https://portal.example.edu/shorts/12?embed=1"');
    expect(embed169).toContain("&quot;홍보&quot; &lt;script&gt;");
    expect(embed169).toContain('width="100%"');

    const unsafeEmbed = buildIframeEmbedHtml("javascript:alert(1)", "테스트", "9:16");
    expect(unsafeEmbed).toContain('src="/shorts?embed=1"');
    expect(unsafeEmbed).toContain('width="360" height="640"');
  });

  // v6.2 보안·정합성 회귀 검증: 기본 프리셋에 비유효 warm_piano 코드 부재 및 unsafe media URL 차단 확인
  it("guards against invalid legacy BGM codes and unsafe media schemes (v6.2)", () => {
    for (const preset of DEFAULT_SCENARIO_PRESETS) {
      expect(preset.bgmPreset).not.toBe("warm_piano");
    }
    expect(resolveMediaUrl("javascript:fetch('//evil.example')")).toBeNull();
    expect(resolveMediaUrl("vbscript:msgbox(1)")).toBeNull();
    expect(resolveMediaUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(resolveMediaUrl("/api/v1/campus-photos/cnsu-123/image")).toBe(
      "http://localhost:8080/api/v1/campus-photos/cnsu-123/image",
    );
  });
});
