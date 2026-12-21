import { describe, expect, it } from "vitest";

import { getSmartRequestRoute } from "@/components/layout/command-palette";
import {
  buildSmartProposals,
  canDeleteRequest,
  canEditRequest,
  canViewRequest,
} from "@/lib/mock-store";
import {
  classifyRequestGroup,
  DEFAULT_ROLE_PERMISSIONS,
  hasRolePermission,
  sanitizeRolePermissions,
  sortRequestItems,
} from "@/lib/utils/permissions";
import type { ContentRequestItem, SystemPolicy, UserSummary } from "@/types/domain";

function makeReq(overrides: Partial<ContentRequestItem>): ContentRequestItem {
  return {
    id: 1,
    title: "기본 영상",
    dept: "입학홍보처",
    requesterName: "홍길동",
    requesterId: 1,
    purpose: "입시 홍보",
    durationSec: 20,
    scriptMode: "AI",
    scriptText: "",
    ttsVoice: "ko_female_bright",
    subtitleStyle: "clean_white",
    showAiWatermark: true,
    desiredPublishDate: "2026-12-20",
    status: "DRAFT",
    currentVersion: 1,
    totalCostUsd: 0,
    thumbColor: "#1B365D",
    createdAt: "2026-12-09 10:00",
    updatedAt: "2026-12-09 10:00",
    documents: [],
    photos: [],
    proposals: [],
    selectedProposalId: null,
    steps: [],
    versions: [],
    reviews: [],
    ...overrides,
  };
}

describe("Role Permissions & S04 Group/Sort Utilities (v2.14)", () => {
  it("locks MP4 local download to ADMIN by default and honors admin-granted role toggle", () => {
    const basePolicy: SystemPolicy = {
      costLimitUsd: 10,
      monthlyBudgetUsd: 150,
      aiWatermarkEnabled: true,
      enforceAiWatermark: true,
      aiWatermarkText: "AI 제작",
      rolePermissions: DEFAULT_ROLE_PERMISSIONS,
    };

    expect(hasRolePermission("ADMIN", "downloadMp4", basePolicy)).toBe(true);
    expect(hasRolePermission("REVIEWER", "downloadMp4", basePolicy)).toBe(false);
    expect(hasRolePermission("REQUESTER", "downloadMp4", basePolicy)).toBe(false);
    expect(hasRolePermission(undefined, "downloadMp4", basePolicy)).toBe(false);

    const grantedPolicy: SystemPolicy = {
      ...basePolicy,
      rolePermissions: {
        ...DEFAULT_ROLE_PERMISSIONS,
        REVIEWER: { ...DEFAULT_ROLE_PERMISSIONS.REVIEWER, downloadMp4: true },
      },
    };
    expect(hasRolePermission("REVIEWER", "downloadMp4", grantedPolicy)).toBe(true);
    expect(hasRolePermission("REQUESTER", "downloadMp4", grantedPolicy)).toBe(false);
  });

  it("enforces admin security guardrails during sanitizeRolePermissions", () => {
    const sanitized = sanitizeRolePermissions({
      REQUESTER: {
        createRequest: true,
        downloadMp4: true,
        manageTriggers: true,
        retryFailed: false,
        reviewVideo: true,
        publishVideo: true,
        manageSettings: true,
      },
      ADMIN: {
        createRequest: false,
        downloadMp4: false,
        manageTriggers: false,
        retryFailed: false,
        reviewVideo: false,
        publishVideo: false,
        manageSettings: false,
      },
    });

    // 비관리자는 관리 전용 권한 상승 차단 + REQUESTER는 자체 승인 구조상 reviewVideo 항상 false (v2.33)
    expect(sanitized.REQUESTER.manageSettings).toBe(false);
    expect(sanitized.REQUESTER.publishVideo).toBe(false);
    expect(sanitized.REQUESTER.manageTriggers).toBe(false);
    expect(sanitized.REQUESTER.reviewVideo).toBe(false);
    expect(sanitized.REQUESTER.downloadMp4).toBe(true);
    // 관리자는 전 권한 고정
    expect(sanitized.ADMIN.manageSettings).toBe(true);
    expect(sanitized.ADMIN.downloadMp4).toBe(true);
    expect(sanitized.ADMIN.createRequest).toBe(true);
  });

  it("classifies drafting statuses vs production/review/published statuses cleanly", () => {
    expect(classifyRequestGroup("DRAFT")).toBe("drafting");
    expect(classifyRequestGroup("PROPOSAL_READY")).toBe("drafting");
    expect(classifyRequestGroup("REJECTED")).toBe("drafting");
    expect(classifyRequestGroup("QUEUED")).toBe("production");
    expect(classifyRequestGroup("GENERATING")).toBe("production");
    expect(classifyRequestGroup("REVIEW_PENDING")).toBe("production");
    expect(classifyRequestGroup("PUBLISHED")).toBe("production");
  });

  it("sorts requests across title, status stage, cost, and publish date in both directions", () => {
    const rows = [
      makeReq({ id: 10, title: "다학과 소개", status: "PUBLISHED", totalCostUsd: 2.52, desiredPublishDate: "2026-12-25" }),
      makeReq({ id: 20, title: "가학과 안내", status: "DRAFT", totalCostUsd: 0, desiredPublishDate: "2026-12-12" }),
      makeReq({ id: 30, title: "나학과 홍보", status: "REVIEW_PENDING", totalCostUsd: 1.68, desiredPublishDate: "2026-12-18" }),
    ];

    expect(sortRequestItems(rows, "title", "asc").map((r) => r.id)).toEqual([20, 30, 10]);
    expect(sortRequestItems(rows, "title", "desc").map((r) => r.id)).toEqual([10, 30, 20]);
    expect(sortRequestItems(rows, "status", "asc").map((r) => r.id)).toEqual([20, 30, 10]);
    expect(sortRequestItems(rows, "cost", "desc").map((r) => r.id)).toEqual([10, 30, 20]);
    expect(sortRequestItems(rows, "cost", "asc").map((r) => r.id)).toEqual([20, 30, 10]);
    expect(sortRequestItems(rows, "date", "asc").map((r) => r.id)).toEqual([20, 30, 10]);
    expect(sortRequestItems(rows, "latest", "desc").map((r) => r.id)).toEqual([30, 20, 10]);
  });

  it("applies policy rolePermissions dynamically to canView/canEdit/canDelete and smart routing (QA11 P1-3)", () => {
    const reviewer: UserSummary = {
      id: 2,
      name: "이민호",
      dept: "입학홍보처",
      email: "reviewer@cnsu.ac.kr",
      role: "REVIEWER",
      status: "ACTIVE",
      failedLoginCount: 0,
      lastLoginAt: "2026-12-12 10:00",
    };
    const ownDraft = makeReq({ id: 50, requesterId: 2, status: "DRAFT" });
    const ownReviewPending = makeReq({ id: 51, requesterId: 2, status: "REVIEW_PENDING" });
    const otherDraft = makeReq({ id: 52, requesterId: 99, status: "DRAFT" });

    const defaultPolicy: SystemPolicy = {
      costLimitUsd: 10,
      monthlyBudgetUsd: 150,
      aiWatermarkEnabled: true,
      enforceAiWatermark: true,
      aiWatermarkText: "AI 제작",
      rolePermissions: DEFAULT_ROLE_PERMISSIONS,
    };
    expect(canEditRequest(ownDraft, reviewer, defaultPolicy)).toBe(false);
    expect(canDeleteRequest(ownDraft, reviewer, defaultPolicy)).toBe(false);
    expect(canViewRequest(otherDraft, reviewer, defaultPolicy)).toBe(true);
    expect(getSmartRequestRoute(ownDraft, "REVIEWER", defaultPolicy, reviewer.id)).toBe(
      "/requests/50/progress",
    );
    const ownRejected = makeReq({ id: 53, requesterId: 2, status: "REJECTED" });
    expect(getSmartRequestRoute(ownRejected, "REVIEWER", defaultPolicy, reviewer.id)).toBe(
      "/requests/53/review",
    );

    const reviewerCanCreatePolicy: SystemPolicy = {
      ...defaultPolicy,
      rolePermissions: {
        ...DEFAULT_ROLE_PERMISSIONS,
        REVIEWER: {
          ...DEFAULT_ROLE_PERMISSIONS.REVIEWER,
          createRequest: true,
          reviewVideo: false,
        },
      },
    };
    expect(canEditRequest(ownDraft, reviewer, reviewerCanCreatePolicy)).toBe(true);
    expect(canDeleteRequest(ownDraft, reviewer, reviewerCanCreatePolicy)).toBe(true);
    // 비관리자 REVIEWER는 REVIEW_PENDING 상태 삭제 불가 (P1-2 동기화)
    expect(canDeleteRequest(ownReviewPending, reviewer, reviewerCanCreatePolicy)).toBe(false);
    // reviewVideo=false이면 타인 초안 열람 차단 (P1-1 동기화)
    expect(canViewRequest(otherDraft, reviewer, reviewerCanCreatePolicy)).toBe(false);
    expect(getSmartRequestRoute(ownDraft, "REVIEWER", reviewerCanCreatePolicy, reviewer.id)).toBe(
      "/requests/50/edit",
    );
  });

  it("reads 10-slot voiceAndDialogueStyle keys in mock buildSmartProposals (QA11 P3-7)", () => {
    const talking = buildSmartProposals({
      title: "컴퓨터공학과 홍보",
      dept: "컴퓨터공학과",
      purpose: "전액장학금 안내",
      durationSec: 15,
      qaSelected: {
        keyStrengths: ["등록금 0원 (전액장학금)"],
        voiceAndDialogueStyle: ["1컷 전경 무음 + 본론 주인공 직접 말하기 (밝고 경쾌한 톤)"],
        charactersAndOutfit: ["대학생(여) · 캐주얼 사복/과잠"],
      },
    });
    expect(talking).toHaveLength(3);
    expect(talking[0].scenes[1].visualPromptEn).toContain("says in Korean");

    const silent = buildSmartProposals({
      title: "컴퓨터공학과 홍보",
      dept: "컴퓨터공학과",
      purpose: "전액장학금 안내",
      durationSec: 15,
      qaSelected: {
        voiceAndDialogueStyle: ["대사 최소화 · 캠퍼스 분위기 및 자막 중심"],
      },
    });
    expect(silent[0].scenes[1].visualPromptEn).not.toContain("says in Korean");
  });

  it("generates exact 2-cut (10s) and 5-cut (25s) proposals in mock buildSmartProposals (v2.33)", () => {
    const prop10 = buildSmartProposals({
      title: "수시 10초 티저",
      dept: "입학홍보처",
      purpose: "전액장학금 안내",
      durationSec: 10,
    });
    const prop25 = buildSmartProposals({
      title: "학과 25초 안내",
      dept: "컴퓨터공학과",
      purpose: "실습실과 장학금 소개",
      durationSec: 25,
    });
    expect(prop10).toHaveLength(3);
    expect(prop10.every((p) => p.scenes.length === 2)).toBe(true);
    expect(prop25).toHaveLength(3);
    expect(prop25.every((p) => p.scenes.length === 5)).toBe(true);
  });
});
