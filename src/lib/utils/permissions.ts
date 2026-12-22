/**
 * [역할별 기능 권한 매트릭스 & 제작 현황(S04) 그룹·정렬 유틸리티]
 * - 역할:
 *   1) 요청자(REQUESTER) · 검수자(REVIEWER) · 관리자(ADMIN) 3개 역할의 7개 핵심 기능 권한을
 *      보안 불변 규칙에 따라 정규화하고 UI 노출/액션 허용 여부를 판별합니다.
 *   2) 제작 현황(S04) 화면에서 요청 목록을 "기획·작성 중(drafting)" vs "제작·배포(production)"로
 *      분류하고 다중 컬럼(최신순·제목·상태·비용·희망 배포일)으로 안정 정렬합니다.
 * - 연결: 관리자 설정 화면(권한 매트릭스 편집표), 상단 내비게이션/액션 버튼 가드, `requests/page.tsx`.
 * - 핵심 보안 불변식:
 *   - `ADMIN`은 항상 모든 기능 권한이 `true`로 고정됩니다.
 *   - 관리 전용 3종(`manageTriggers`, `publishVideo`, `manageSettings`)은 비관리자에게 항상 `false`입니다.
 *   - `REQUESTER`는 본인 요청 자체 승인(셀프 결재)을 원천 차단하기 위해 `reviewVideo`가 항상 `false`로 잠깁니다.
 */
import type {
  ContentRequestItem,
  RequestStatus,
  RoleFeatureFlags,
  RoleFeatureKey,
  RolePermissionsMatrix,
  SystemPolicy,
  UserRole,
} from "@/types/domain";

// ==========================================================================
// 1. 기본 권한 매트릭스 & 관리자 권한 설정표 행 스펙
// ==========================================================================
/** 시스템 초기 배포 시 적용되는 역할별 기본 권한 매트릭스 (최소 권한 원칙 기반) */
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

/** 관리자 설정 화면의 권한 매트릭스 테이블 한 행을 정의하는 메타데이터 */
export interface PermissionMatrixRowSpec {
  key: RoleFeatureKey;
  label: string;
  hint: string;
  /** true이면 요청자·검수자 체크박스를 비활성 잠금(항상 관리자 전용) */
  adminOnlyLocked?: boolean;
  /** true이면 요청자 체크박스만 비활성 잠금(자체 승인 방지용) */
  requesterLocked?: boolean;
}

/** 관리자 권한 매트릭스 UI 렌더링용 7개 기능 정의 목록 */
export const PERMISSION_MATRIX_ROWS: PermissionMatrixRowSpec[] = [
  {
    key: "createRequest",
    label: "영상 제작 요청 · 임시저장",
    hint: "제작 스튜디오 초안 저장, 자료 첨부 및 시안 선택",
  },
  {
    key: "downloadMp4",
    label: "완성 영상 MP4 로컬 다운로드",
    hint: "유튜브·SNS·공식 홈페이지 업로드용 MP4 내려받기 (기본: 관리자 전용 · 필요 시 검수자·담당자에게 체크 허용)",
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
    label: "홈페이지 직접 삽입 링크 발행 · 예약 · 취소 (선택)",
    hint: "MP4 업로드 대신 대학 홈페이지에 URL/iframe으로 직접 삽입할 때 사용 (관리자 전용)",
    adminOnlyLocked: true,
  },
  {
    key: "manageSettings",
    label: "사용자 · 일정 · 비용 정책 관리",
    hint: "계정 잠금해제, 입시 일정, 예산 상한, 권한 설정 (관리자 전용)",
    adminOnlyLocked: true,
  },
];

// ==========================================================================
// 2. 권한 정규화 & 실시간 권한 판별 함수
// ==========================================================================
/**
 * 비관리자 역할(REQUESTER/REVIEWER)의 원시 권한 객체를 보안 불변식에 맞게 정제합니다.
 * 백엔드/로컬스토리지 값이 오염되어 들어와도 관리 전용 3종과 요청자 자체 검수는 절대 true가 될 수 없습니다.
 */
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

/** 현재 사용자 역할(`role`)과 시스템 정책(`policy`) 기준으로 특정 기능(`feature`) 실행 가능 여부를 판정합니다. */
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

// ==========================================================================
// 3. S04 제작 현황 그룹 분리 및 다중 컬럼 정렬 유틸리티
// ==========================================================================
export type RequestGroupTab = "all" | "drafting" | "production";
export type RequestSortKey = "latest" | "title" | "status" | "cost" | "date";
export type SortDirection = "asc" | "desc";

/** 아직 실제 AI 영상 렌더링에 착수하지 않은 '기획·초안 작성' 단계 상태 집합 */
export const DRAFTING_STATUSES: ReadonlySet<RequestStatus> = new Set([
  "DRAFT",
  "PROPOSAL_READY",
  "REJECTED",
]);

/** 상태별 정렬 시 업무 파이프라인 진행 흐름 순서대로 나열하기 위한 단계 가중치 맵 */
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

/** 요청 상태를 제작 현황 상단 탭 그룹("drafting" | "production")으로 분류합니다. */
export function classifyRequestGroup(status: RequestStatus): Exclude<RequestGroupTab, "all"> {
  return DRAFTING_STATUSES.has(status) ? "drafting" : "production";
}

/** 컬럼 헤더 최초 클릭 시 자연스러운 기본 정렬 방향을 반환합니다(최신순·비용은 내림차순, 나머지는 오름차순). */
export function defaultSortDirectionFor(sortKey: RequestSortKey): SortDirection {
  if (sortKey === "latest" || sortKey === "cost") return "desc";
  return "asc";
}

/**
 * 요청 목록을 지정한 컬럼(`sortKey`)과 방향(`dir`)으로 원본 배열을 변경하지 않고 정렬합니다.
 * - 제목은 한국어 사전순(`localeCompare(..., "ko")`), 희망 배포일 미입력 항목은 `"9999-99-99"`로 취급해 오름차순 끝으로 보냅니다.
 * - 동률(`cmp === 0`) 시 최신 요청 ID 내림차순(`b.id - a.id`)을 보조 키로 사용해 행 순서 흔들림을 막습니다.
 */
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
