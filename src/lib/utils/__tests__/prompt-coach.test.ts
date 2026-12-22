/**
 * 10슬롯 멀티턴 AI 프롬프트 코치, 공식 캠퍼스 사진 자동 매핑, 그리고
 * 백엔드 DTO 검증 한도에 맞춘 요청 페이로드 정제 로직을 검증하는 테스트 스위트.
 *
 * - 보호 대상 모듈:
 *   - `@/lib/utils/prompt-coach`: `evaluateLocalPromptCoach`, `SLOT_CATEGORY_META`,
 *     `sanitizeClarifyAnswersForApi`, `sanitizeConversationForApi`, `sanitizeSelectedFactsForApi`
 *   - `@/types/domain`: `CAMPUS_PHOTO_LIBRARY` (충남도립대 공식 참조 사진 4장)
 *   - `@/lib/mock-store`: `buildSmartProposals` (사진-씬 자동 매핑 및 6컷 구성)
 * - 핵심 검증 계약:
 *   1) 4개 카테고리·10개 슬롯 완성도를 평가해 부족한 필수 항목만 한 턴당 1~2개 질문으로 유도한다.
 *   2) 사용자 대화 누적에 따라 점수가 상승하며 `autoFillRemaining=true` 시 100% 완성 + 안전/네이티브 음성 지시가 포함된다.
 *   3) 공식 사진 4장의 메타데이터가 프롬프트 프리뷰와 30초 6컷 기획안 각 씬에 자동 매핑된다.
 *   4) QA13 FE-P0-3 회귀 방지: 과도한 질의응답·대화 히스토리·팩트 목록이 백엔드 `@Size` 제약을 넘어 400 오류를 유발하지 않도록 사전 절단한다.
 */

import { describe, expect, it } from "vitest";

import { buildSmartProposals } from "@/lib/mock-store";
import {
  evaluateLocalPromptCoach,
  sanitizeClarifyAnswersForApi,
  sanitizeConversationForApi,
  sanitizeSelectedFactsForApi,
  SLOT_CATEGORY_META,
} from "@/lib/utils/prompt-coach";
import { CAMPUS_PHOTO_LIBRARY, type RequestPhoto } from "@/types/domain";

// ==========================================================================
// 1. 10슬롯 멀티턴 프롬프트 코치, 공식 사진 매핑 및 DTO 상한 정제 검증
// ==========================================================================

/**
 * 제작 요청 화면(S02/S03)에서 사용하는 AI 프롬프트 코치의 턴 진행·자동 완성·참조 사진 연동·API 안전 절단을 검증한다.
 */
describe("10-Slot Multi-Turn AI Prompt Coach (v2.13)", () => {
  // 1턴 초기 평가: 4개 카테고리·10개 슬롯 구조를 반환하고, 필수 항목이 비어 있으면 준비 미완료(readyForGeneration=false)와
  // 최대 2개의 맞춤 질문을 생성하며 프리뷰에 학과명이 반영되는지 검증한다.
  it("evaluates 10 slots across 4 categories and asks targeted questions for missing required items", () => {
    const turn1 = evaluateLocalPromptCoach({
      title: "컴퓨터공학과 입시 홍보영상",
      dept: "컴퓨터공학과",
      purpose: "신입생 모집 홍보",
      durationSec: 20,
      documentIds: [],
      aspectRatio: "9:16",
      resolution: "720p",
      bgmPreset: "campus_bright",
      subtitleStyle: "clean_white",
      photoCount: 0,
      currentSlots: {},
      conversation: [],
    });

    expect(Object.keys(SLOT_CATEGORY_META)).toHaveLength(4);
    expect(turn1.slots).toHaveLength(10);
    expect(turn1.turn).toBe(1);
    expect(turn1.readyForGeneration).toBe(false);
    expect(turn1.questions.length).toBeGreaterThan(0);
    expect(turn1.questions.length).toBeLessThanOrEqual(2);
    expect(turn1.refinedPromptPreview).toContain("컴퓨터공학과");
  });

  // 멀티턴 누적 및 자동 완성 검증: 2턴에서 사용자가 핵심 슬롯을 채우면 완성도 점수가 상승하고,
  // `autoFillRemaining=true` 호출 시 10개 슬롯 전체 충족(100점)·추가 질문 0개·안전 준수 및 Kling 4.0 네이티브 음성 지시가 포함되어야 한다.
  it("raises completion score across user turns and reaches 100% ready on autoFillRemaining", () => {
    const turn1 = evaluateLocalPromptCoach({
      title: "2027 수시 1차 안내",
      dept: "입학홍보처",
      purpose: "수험생 대상 홍보",
      durationSec: 20,
      documentIds: [],
      currentSlots: {},
      conversation: [],
    });

    const turn2 = evaluateLocalPromptCoach({
      title: "2027 수시 1차 안내",
      dept: "입학홍보처",
      purpose: "수험생 대상 홍보",
      durationSec: 20,
      documentIds: [],
      currentSlots: {
        keyStrengths: "등록금 0원 (전액장학금), 최신 실습실·기숙사",
        callToAction: "수시 원서접수 일정 강조",
        charactersAndOutfit: "대학생(여), 일상 사복 착용",
      },
      conversation: [
        { role: "assistant", content: turn1.assistantMessage ?? "" },
        { role: "user", content: "등록금 0원 강조, 대학생 사복, 원서접수 일정 안내" },
      ],
    });

    expect(turn2.turn).toBe(2);
    expect(turn2.completionScore ?? 0).toBeGreaterThan(turn1.completionScore ?? 0);

    const finalized = evaluateLocalPromptCoach({
      title: "2027 수시 1차 안내",
      dept: "입학홍보처",
      purpose: "수험생 대상 홍보",
      durationSec: 20,
      documentIds: [],
      autoFillRemaining: true,
      currentSlots: Object.fromEntries(
        (turn2.slots ?? []).filter((s) => s.filled).map((s) => [s.key, s.value]),
      ),
      conversation: [
        { role: "assistant", content: turn1.assistantMessage ?? "" },
        { role: "user", content: "등록금 0원 강조, 대학생 사복, 원서접수 일정 안내" },
        { role: "assistant", content: turn2.assistantMessage ?? "" },
        { role: "user", content: "남은 항목을 AI 추천 기준으로 자동 완성해 주세요." },
      ],
    });

    expect(finalized.completionScore).toBe(100);
    expect(finalized.readyForGeneration).toBe(true);
    expect(finalized.questions).toHaveLength(0);
    expect(finalized.slots?.every((s) => s.filled)).toBe(true);
    expect(finalized.refinedPromptPreview).toContain("교복·깨진문자·로고 금지");
    expect(finalized.refinedPromptPreview).toContain("Kling 4.0 네이티브 한국어 음성");
  });

  // v2.16 공식 사진 연동 검증: 충남도립대 공식 사진 4장이 라이브러리에 존재하고 코치 프리뷰에 설명이 녹아들며,
  // 30초 기획안 생성 시 6컷 전부에 사진이 자동 매핑되고 실습실 컷에는 배경 현수막 블러 지시(`blur background banners`)가 포함되는지 확인한다.
  it("includes 4 official CNSU photos, weaves photo metadata into coach preview, and auto-maps 30s 6 cuts (v2.16)", () => {
    const officialItems = CAMPUS_PHOTO_LIBRARY.filter((p) => p.official);
    expect(officialItems).toHaveLength(4);
    expect(officialItems.map((p) => p.imageUrl)).toEqual([
      "/samples/campus/cnsu-campus-summer.jpg",
      "/samples/campus/cnsu-campus-spring.jpg",
      "/samples/campus/cnsu-game-lab.jpg",
      "/samples/campus/cnsu-iot-lab.jpg",
    ]);

    const attachedPhotos: RequestPhoto[] = officialItems.map((item, idx) => ({
      id: `ph-official-${idx + 1}`,
      name: item.name,
      color: item.color,
      imageUrl: item.imageUrl,
      role: "I2V_REF",
      sceneTag: item.sceneTag,
      description: item.description,
    }));

    const coach = evaluateLocalPromptCoach({
      title: "2027 컴퓨터공학과 30초 홍보영상",
      dept: "컴퓨터공학과",
      purpose: "실제 캠퍼스 항공샷과 게임·IoT 실습실 소개",
      durationSec: 30,
      documentIds: [],
      photoCount: attachedPhotos.length,
      photos: attachedPhotos,
      autoFillRemaining: true,
      currentSlots: {},
      conversation: [],
    });

    expect(coach.assistantMessage).toContain("실제 사진 4장");
    expect(coach.refinedPromptPreview).toContain("첨부 참조 사진(4장");
    expect(coach.refinedPromptPreview).toContain("예지관 2211호 IoT·아두이노 실습실");

    const variants = buildSmartProposals({
      title: "2027 컴퓨터공학과 30초 홍보영상",
      dept: "컴퓨터공학과",
      purpose: "실제 캠퍼스 항공샷과 게임·IoT 실습실 소개",
      durationSec: 30,
      aspectRatio: "16:9",
      photos: attachedPhotos,
    });

    expect(variants).toHaveLength(3);
    const scenes = variants[0].scenes;
    expect(scenes).toHaveLength(6);
    expect(scenes[0].photoId).toBe("ph-official-1");
    expect(scenes[5].photoId).toBe("ph-official-2");
    expect(scenes.every((s) => Boolean(s.photoId))).toBe(true);
    const labCut = scenes.find(
      (s) => s.photoId === "ph-official-3" || s.photoId === "ph-official-4",
    );
    expect(labCut).toBeDefined();
    expect(labCut?.visualPromptEn).toContain("blur background banners");
  });

  // QA13 FE-P0-3 회귀 방지: 백엔드 DTO 유효성 검증(`@Size`) 초과로 400 오류가 나지 않도록
  // clarifyAnswers(최대 10슬롯·중복 제거·200자), conversation(최신 16턴 유지·1,000자), selectedFacts(최대 20건·200자)로 안전 절단되는지 검증한다.
  it("caps clarifyAnswers, conversation, and selectedFacts to backend DTO validation limits (QA13 FE-P0-3)", () => {
    const oversizedQa: Record<string, string[]> = {
      legacyQ1: ["값1"],
      emptySlot: [],
      targetAudience: ["고3 수험생", "고3 수험생", "a".repeat(250)],
      keyStrengths: ["장학금"],
      callToAction: ["원서접수"],
      charactersAndOutfit: ["대학생 사복"],
      voiceAndDialogueStyle: ["밝은 톤"],
      sceneFlowAndLocations: ["드론 오프닝"],
      lightingAndMood: ["자연광"],
      cameraWork: ["짐벌"],
      formatAndBgm: ["30초"],
      safetyAndCompliance: ["교복 금지"],
      extraKey11: ["초과키"],
    };
    const safeQa = sanitizeClarifyAnswersForApi(oversizedQa);
    expect(Object.keys(safeQa)).toHaveLength(10);
    expect(safeQa.emptySlot).toBeUndefined();
    expect(safeQa.targetAudience).toHaveLength(2);
    expect(safeQa.targetAudience[1].length).toBe(200);
    expect(safeQa.safetyAndCompliance).toEqual(["교복 금지"]);

    const longConv = Array.from({ length: 24 }, (_, idx) => ({
      role: (idx % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: `${idx}-` + "x".repeat(1200),
    }));
    const safeConv = sanitizeConversationForApi(longConv);
    expect(safeConv).toHaveLength(16);
    expect(safeConv[0].content.startsWith("8-")).toBe(true);
    expect(safeConv[0].content.length).toBe(1000);

    const manyFacts = Array.from({ length: 30 }, (_, idx) => `팩트${idx}-` + "y".repeat(250));
    const safeFacts = sanitizeSelectedFactsForApi(manyFacts);
    expect(safeFacts).toHaveLength(20);
    expect(safeFacts[0].length).toBe(200);
  });

  // v2.36 자유 입력 덮어쓰기 검증: 이전 턴에 자동 추론된 슬롯이 있더라도 최신 사용자 발화에
  // 명시적 변경 요청(예: "학부모 대상으로 바꿔주세요")이 있으면 해당 슬롯을 즉시 갱신해야 한다.
  it("allows explicit latest user free-text turn to override auto-inferred slots (v2.36)", () => {
    const res = evaluateLocalPromptCoach({
      title: "2027 수시 1차 전액장학금 안내",
      dept: "입학홍보처",
      purpose: "수시 모집 안내",
      durationSec: 20,
      documentIds: [],
      currentSlots: {
        targetAudience: "고3 수험생 (수시·정시)",
      },
      conversation: [
        { role: "assistant", content: "현재 고3 수험생 대상으로 설정되었습니다." },
        { role: "user", content: "학부모 대상으로 바꿔주시고 따뜻한 골든아워 아침 햇살 분위기로 해주세요" },
      ],
    });
    const audience = res.slots?.find((s) => s.key === "targetAudience");
    const mood = res.slots?.find((s) => s.key === "lightingAndMood");
    expect(audience?.value).toBe("수험생 및 학부모");
    expect(mood?.value).toContain("골든아워");
  });
});
