import { describe, expect, it } from "vitest";

import {
  classifyRequestGroup,
  DEFAULT_ROLE_PERMISSIONS,
  hasRolePermission,
  sanitizeRolePermissions,
  sortRequestItems,
} from "@/lib/utils/permissions";
import type { ContentRequestItem, SystemPolicy } from "@/types/domain";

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
        reviewVideo: false,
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

    // 비관리자는 관리 전용 권한 상승 차단
    expect(sanitized.REQUESTER.manageSettings).toBe(false);
    expect(sanitized.REQUESTER.publishVideo).toBe(false);
    expect(sanitized.REQUESTER.manageTriggers).toBe(false);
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
});
