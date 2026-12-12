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

describe("10-Slot Multi-Turn AI Prompt Coach (v2.13)", () => {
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
});
