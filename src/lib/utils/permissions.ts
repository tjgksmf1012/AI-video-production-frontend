import type {
  ContentRequestItem,
  RequestStatus,
  RoleFeatureFlags,
  RoleFeatureKey,
  RolePermissionsMatrix,
  SystemPolicy,
  UserRole,
} from "@/types/domain";

export const DEFAULT_ROLE_PERMISSIONS: RolePermissionsMatrix = {
  REQUESTER: {
    createRequest: true,
    downloadMp4: false,
    manageTriggers: false,
    retryFailed: false,
    reviewVideo: false,
    publishVideo: false,
    manageSettings: false,
  },
  REVIEWER: {
    createRequest: false,
    downloadMp4: false,
    manageTriggers: false,
    retryFailed: false,
    reviewVideo: true,
    publishVideo: false,
    manageSettings: false,
  },
  ADMIN: {
    createRequest: true,
    downloadMp4: true,
    manageTriggers: true,
    retryFailed: true,
    reviewVideo: true,
    publishVideo: true,
    manageSettings: true,
  },
};

export interface PermissionMatrixRowSpec {
  key: RoleFeatureKey;
  label: string;
  hint: string;
  adminOnlyLocked?: boolean;
  requesterLocked?: boolean;
}

export const PERMISSION_MATRIX_ROWS: PermissionMatrixRowSpec[] = [
  {
    key: "createRequest",
    label: "영상 제작 요청 · 임시저장",
    hint: "제작 스튜디오 초안 저장, 자료 첨부 및 시안 선택",
  },
  {
    key: "downloadMp4",
    label: "완성 영상 MP4 로컬 다운로드",
    hint: "보안 통제 기본값: 관리자 전용 (필요 시 검수자·요청자에게 선별 인가)",
  },
  {
    key: "reviewVideo",
    label: "검수 승인 · 수정요청 · 부분재생성",
    hint: "검수실 자막 오타 교정, 5초 장면 수정 재생성, 승인/반려 (자체 승인 방지를 위해 요청자 제한)",
    requesterLocked: true,
  },
  {
    key: "retryFailed",
    label: "실패 단계 수동 재시도",
    hint: "제작 실패 시 중단된 단계부터 이어서 재실행",
  },
  {
    key: "manageTriggers",
    label: "입시 일정 알림 · 초안 예약 관리",
    hint: "D-n 일정 알림 및 자동 초안 예약 규칙 관리 (관리자 전용)",
    adminOnlyLocked: true,
  },
  {
    key: "publishVideo",
    label: "홈페이지 배포 실행 · 예약 · 취소",
    hint: "공개 URL 발행 및 예약 배포 일정 관리 (관리자 전용)",
    adminOnlyLocked: true,
  },
  {
    key: "manageSettings",
    label: "사용자 · 일정 · 비용 정책 관리",
    hint: "계정 잠금해제, 입시 일정, 예산 상한, 권한 설정 (관리자 전용)",
    adminOnlyLocked: true,
  },
];

function sanitizeNonAdminFlags(
  raw: Partial<RoleFeatureFlags> | undefined,
  fallback: RoleFeatureFlags,
  lockReviewVideo: boolean,
): RoleFeatureFlags {
  return {
    createRequest: typeof raw?.createRequest === "boolean" ? raw.createRequest : fallback.createRequest,
    downloadMp4: typeof raw?.downloadMp4 === "boolean" ? raw.downloadMp4 : fallback.downloadMp4,
    manageTriggers: false,
    retryFailed: typeof raw?.retryFailed === "boolean" ? raw.retryFailed : fallback.retryFailed,
    reviewVideo: lockReviewVideo
      ? false
      : typeof raw?.reviewVideo === "boolean"
        ? raw.reviewVideo
        : fallback.reviewVideo,
    publishVideo: false,
    manageSettings: false,
  };
}

/**
 * 역할별 권한 매트릭스 정규화:
 * - ADMIN은 항상 전 권한 true
 * - 관리 전용 권한(manageTriggers, publishVideo, manageSettings)은 비관리자에게 항상 false
 * - REQUESTER는 본인 요청만 열람 가능하고 자체 승인도 불가하므로 reviewVideo를 항상 false로 고정 (v2.33)
 */
export function sanitizeRolePermissions(
  raw?: Partial<Record<UserRole, Partial<RoleFeatureFlags>>> | null,
): RolePermissionsMatrix {
  return {
    REQUESTER: sanitizeNonAdminFlags(raw?.REQUESTER, DEFAULT_ROLE_PERMISSIONS.REQUESTER, true),
    REVIEWER: sanitizeNonAdminFlags(raw?.REVIEWER, DEFAULT_ROLE_PERMISSIONS.REVIEWER, false),
    ADMIN: { ...DEFAULT_ROLE_PERMISSIONS.ADMIN },
  };
}

export function hasRolePermission(
  role: UserRole | undefined | null,
  feature: RoleFeatureKey,
  policy?: SystemPolicy | null,
): boolean {
  if (!role) return false;
  if (role === "ADMIN") return true;
  const matrix = sanitizeRolePermissions(policy?.rolePermissions);
  return Boolean(matrix[role]?.[feature]);
}

// ---------- S04 제작 현황 그룹 분리 및 다중 컬럼 정렬 유틸 ----------

export type RequestGroupTab = "all" | "drafting" | "production";
export type RequestSortKey = "latest" | "title" | "status" | "cost" | "date";
export type SortDirection = "asc" | "desc";

export const DRAFTING_STATUSES: ReadonlySet<RequestStatus> = new Set([
  "DRAFT",
  "PROPOSAL_READY",
  "REJECTED",
]);

const STATUS_STAGE_ORDER: Record<RequestStatus, number> = {
  DRAFT: 1,
  PROPOSAL_READY: 2,
  REJECTED: 3,
  QUEUED: 4,
  GENERATING: 5,
  FAILED: 6,
  REVIEW_PENDING: 7,
  PUBLISH_PENDING: 8,
  PUBLISH_SCHEDULED: 9,
  PUBLISHED: 10,
  CANCELED: 11,
};

export function classifyRequestGroup(status: RequestStatus): Exclude<RequestGroupTab, "all"> {
  return DRAFTING_STATUSES.has(status) ? "drafting" : "production";
}

export function defaultSortDirectionFor(sortKey: RequestSortKey): SortDirection {
  if (sortKey === "latest" || sortKey === "cost") return "desc";
  return "asc";
}

export function sortRequestItems(
  items: ContentRequestItem[],
  sortKey: RequestSortKey,
  dir: SortDirection,
): ContentRequestItem[] {
  const factor = dir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    let cmp = 0;
    if (sortKey === "title") {
      cmp = a.title.localeCompare(b.title, "ko");
    } else if (sortKey === "status") {
      cmp = (STATUS_STAGE_ORDER[a.status] ?? 99) - (STATUS_STAGE_ORDER[b.status] ?? 99);
    } else if (sortKey === "cost") {
      cmp = (Number(a.totalCostUsd) || 0) - (Number(b.totalCostUsd) || 0);
    } else if (sortKey === "date") {
      cmp = (a.desiredPublishDate || "9999-99-99").localeCompare(
        b.desiredPublishDate || "9999-99-99",
      );
    } else {
      cmp = a.id - b.id;
    }
    if (cmp !== 0) return cmp * factor;
    return b.id - a.id;
  });
}
