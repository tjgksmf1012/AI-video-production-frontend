/**
 * 역할 기반 동적 권한(RBAC) 매트릭스, 관리자 보안 가드레일, 요청 목록(S04) 그룹/정렬,
 * 커맨드 팔레트 스마트 라우팅, 목업 기획안 생성기를 검증하는 테스트 스위트.
 *
 * - 보호 대상 모듈:
 *   - `@/lib/utils/permissions`: `hasRolePermission`, `sanitizeRolePermissions`, `classifyRequestGroup`, `sortRequestItems`
 *   - `@/lib/mock-store`: `canViewRequest`, `canEditRequest`, `canDeleteRequest`, `buildSmartProposals`
 *   - `@/components/layout/command-palette`: `getSmartRequestRoute`
 * - 핵심 보안·업무 규칙:
 *   1) MP4 원본 다운로드는 기본 ADMIN 전용이며, 관리자가 정책 토글로 위임한 역할에만 허용한다.
 *   2) 비관리자의 관리 전용 권한 상승 및 REQUESTER의 자체 승인(`reviewVideo`)을 원천 차단하고, ADMIN은 전 권한을 고정한다.
 *   3) 백엔드 RBAC 규칙(QA11 P1-1~P1-3)과 프론트엔드 UI 열람/수정/삭제/라우팅 동작이 정확히 동기화되어야 한다.
 */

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

// ==========================================================================
// 1. 테스트 픽스처 빌더
// ==========================================================================

/** 테스트용 기본 영상 제작 요청(`ContentRequestItem`) 객체를 생성하며 필요한 필드만 덮어쓴다. */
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

// ==========================================================================
// 2. 역할 권한 정책, 목록 분류·정렬, 스마트 라우팅 및 목업 기획안 검증
// ==========================================================================

/**
 * 정책 기반 동적 RBAC 판정, S04 목록 유틸리티, 10슬롯·동적 컷 수 반영 목업 기획안 생성을 검증한다.
 */
describe("Role Permissions & S04 Group/Sort Utilities (v2.14)", () => {
  // 기본 정책에서는 ADMIN만 MP4 원본을 다운로드할 수 있고, 관리자가 특정 역할(REVIEWER)에
  // downloadMp4 권한을 위임하면 해당 역할에만 동적으로 개방되는지 검증한다.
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

  // 권한 정책 저장/로드 정제(`sanitizeRolePermissions`) 시 비관리자가 관리 전용 권한을 임의로 켜거나
  // REQUESTER가 자체 검토(reviewVideo) 권한을 얻는 것을 차단하고, ADMIN의 전 권한 해제 시도를 무효화하는지 검증한다.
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

  // S04 목록 탭 구분 검증: 초안·기획안 대기·반려 상태는 "drafting", 생성 대기·생성 중·검토 대기·게시 완료는 "production"으로 분류한다.
  it("classifies drafting statuses vs production/review/published statuses cleanly", () => {
    expect(classifyRequestGroup("DRAFT")).toBe("drafting");
    expect(classifyRequestGroup("PROPOSAL_READY")).toBe("drafting");
    expect(classifyRequestGroup("REJECTED")).toBe("drafting");
    expect(classifyRequestGroup("QUEUED")).toBe("production");
    expect(classifyRequestGroup("GENERATING")).toBe("production");
    expect(classifyRequestGroup("REVIEW_PENDING")).toBe("production");
    expect(classifyRequestGroup("PUBLISHED")).toBe("production");
  });

  // S04 목록 정렬 유틸리티가 제목·진행 단계·제작 비용·희망 게시일·최신 ID 기준으로
  // 오름차순/내림차순 모두 안정적으로 정렬되는지 검증한다.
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

  // QA11 P1-3 회귀 검증: 시스템 정책의 rolePermissions 변경이 열람(canView)·수정(canEdit)·삭제(canDelete)와
  // 커맨드 팔레트 스마트 라우팅(getSmartRequestRoute)에 즉시 반영되며, REVIEWER의 검토중 삭제·타인 초안 열람 제약을 지키는지 확인한다.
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

  // QA11 P3-7 회귀 검증: 목업 기획안 생성기(`buildSmartProposals`)가 10슬롯의 `voiceAndDialogueStyle` 선택값을 읽어
  // 직접 발화 선택 시 영문 프롬프트에 "says in Korean" 지시를 넣고, 대사 최소화 선택 시 이를 제외하는지 검증한다.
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

  // v2.33 동적 컷 수 검증: 목업 기획안 생성 시 10초 요청은 정확히 2컷(5초×2), 25초 요청은 정확히 5컷(5초×5)으로
  // 3종의 기획안 변형 모두 일관된 씬 개수를 생성하는지 확인한다.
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
