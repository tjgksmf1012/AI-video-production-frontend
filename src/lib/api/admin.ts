/**
 * 알림 및 S08 관리자 설정 API 모듈 (`/api/v1/notifications/*`, `/api/v1/admin/*`)
 *
 * 역할:
 * - 로그인한 사용자의 헤더 알림 조회/읽음 처리와,
 *   관리자(ADMIN) 전용 기능(사용자 계정·입시 기준일·시나리오 프리셋·시스템 정책·감사 로그·서버 상태/Kling 잔여량)을
 *   Spring Boot 백엔드와 연동합니다.
 *
 * 연결 구성:
 * - 프론트엔드 화면: `AppShell`(상단 알림 드롭다운), `AppStoreProvider`, S03 스마트 제작(활성 프리셋 조회),
 *   S08 관리자 설정(`/admin`의 계정·일정·프리셋·정책·감사·시스템 진단 탭)
 * - 백엔드 컨트롤러: `NotificationController`, `AdminController`, `ScenarioPresetController` 등
 *
 * 권한 주의:
 * - `/notifications/*` 및 활성 프리셋 조회는 일반 로그인 사용자도 호출할 수 있으나,
 *   나머지 `/admin/*` 엔드포인트는 백엔드에서 `ADMIN` 역할 권한을 검증합니다.
 */
import { apiFetch } from "@/lib/api/client";
import {
  unwrapListResponse,
  type AuditListQuery,
  type CreatedUserResponse,
  type CreateUserPayload,
  type KlingQuota,
  type ListApiResponse,
  type SystemRuntimeStatus,
  type TempPasswordResponse,
  type UpdateUserPayload,
} from "@/lib/api/types";
import type {
  AdmissionSchedule,
  AspectRatioCode,
  AuditLogItem,
  BgmPresetCode,
  CinemaColorLookCode,
  NotificationItem,
  ScenarioPreset,
  ScenarioPresetCategory,
  ScenarioPresetPhoto,
  SubtitleStyleCode,
  SystemPolicy,
  TvcfTemplateCode,
  UserStatus,
  UserSummary,
  VideoDurationSec,
} from "@/types/domain";

// ==========================================================================
// 1. 사용자 알림 (상단 헤더 알림 벨 · /api/v1/notifications/*)
// ==========================================================================

/** 현재 로그인 사용자의 알림 목록 조회 (`GET /api/v1/notifications`) */
export async function listNotificationsApi(): Promise<NotificationItem[]> {
  const res = await apiFetch<ListApiResponse<NotificationItem>>("/notifications", {
    method: "GET",
  });
  return unwrapListResponse(res);
}

/** 단건 알림 읽음 처리 (`PATCH /api/v1/notifications/{id}/read`) */
export async function markNotificationReadApi(id: number): Promise<void> {
  await apiFetch<void>(`/notifications/${id}/read`, { method: "PATCH" });
}

/** 현재 사용자의 미확인 알림 전체 일괄 읽음 처리 (`POST /api/v1/notifications/read-all`) */
export async function markAllNotificationsReadApi(): Promise<void> {
  await apiFetch<void>("/notifications/read-all", { method: "POST" });
}

// ==========================================================================
// 2. 사용자 계정 관리 (S08 사용자 탭 · /api/v1/admin/users/*)
// ==========================================================================

/** 포털 전체 사용자 계정 목록 조회 (`GET /api/v1/admin/users`) */
export async function listUsersApi(): Promise<UserSummary[]> {
  const res = await apiFetch<ListApiResponse<UserSummary>>("/admin/users", { method: "GET" });
  return unwrapListResponse(res);
}

/**
 * 신규 사용자 계정을 생성하고 1회용 임시 비밀번호를 발급받습니다 (`POST /api/v1/admin/users`).
 * - 임시 비밀번호(`tempPassword`)는 이 응답에서 1회만 반환되므로 관리자 UI 모달에서 즉시 복사 안내합니다.
 */
export async function createUserApi(payload: CreateUserPayload): Promise<CreatedUserResponse> {
  return apiFetch<CreatedUserResponse>("/admin/users", {
    method: "POST",
    body: payload,
  });
}

/** 기존 사용자의 이름·소속 학과/부서·역할(`REQUESTER`/`REVIEWER`/`ADMIN`)을 수정합니다 (`PATCH /api/v1/admin/users/{id}`) */
export async function updateUserApi(id: number, payload: UpdateUserPayload): Promise<UserSummary> {
  return apiFetch<UserSummary>(`/admin/users/${id}`, {
    method: "PATCH",
    body: payload,
  });
}

/** 사용자 계정의 활성/비활성(`ACTIVE`/`INACTIVE`) 상태를 전환합니다 (`PATCH /api/v1/admin/users/{id}/status`) */
export async function toggleUserStatusApi(id: number, status: UserStatus): Promise<UserSummary> {
  return apiFetch<UserSummary>(`/admin/users/${id}/status`, {
    method: "PATCH",
    body: { status },
  });
}

/** 로그인 5회 실패 등으로 잠긴 계정(`LOCKED`)의 잠금을 해제하고 실패 횟수를 초기화합니다 (`POST /api/v1/admin/users/{id}/unlock`) */
export async function unlockUserApi(id: number): Promise<UserSummary | void> {
  return apiFetch<UserSummary | void>(`/admin/users/${id}/unlock`, { method: "POST" });
}

/** 대상 계정의 비밀번호를 강제 초기화하고 새 1회용 임시 비밀번호를 발급합니다 (`POST /api/v1/admin/users/{id}/reset-password`) */
export async function resetUserPasswordApi(id: number): Promise<TempPasswordResponse> {
  return apiFetch<TempPasswordResponse>(`/admin/users/${id}/reset-password`, {
    method: "POST",
  });
}

// ==========================================================================
// 3. 입시 기준 일정 관리 (S08 일정 탭 · S04 자동 생성 규칙 D-N 기준일)
// ==========================================================================

/** 등록된 입시 기준 일정 목록 조회 (`GET /api/v1/admin/schedules`) */
export async function listSchedulesApi(): Promise<AdmissionSchedule[]> {
  const res = await apiFetch<ListApiResponse<AdmissionSchedule>>("/admin/schedules", {
    method: "GET",
  });
  return unwrapListResponse(res);
}

/** 신규 입시 기준 일정 등록 (`POST /api/v1/admin/schedules`, `baseDate`는 `YYYY-MM-DD` 형식) */
export async function createScheduleApi(payload: {
  name: string;
  baseDate: string;
}): Promise<AdmissionSchedule> {
  return apiFetch<AdmissionSchedule>("/admin/schedules", {
    method: "POST",
    body: payload,
  });
}

/** 기존 입시 기준 일정명·기준일 수정 (`PUT /api/v1/admin/schedules/{id}`) */
export async function updateScheduleApi(
  id: number,
  payload: { name: string; baseDate: string },
): Promise<AdmissionSchedule> {
  return apiFetch<AdmissionSchedule>(`/admin/schedules/${id}`, {
    method: "PUT",
    body: payload,
  });
}

/** 입시 기준 일정 삭제 (`DELETE /api/v1/admin/schedules/{id}`) */
export async function deleteScheduleApi(id: number): Promise<void> {
  await apiFetch<void>(`/admin/schedules/${id}`, { method: "DELETE" });
}

// ==========================================================================
// 4. 시나리오 프리셋 관리 (DB V9 · S03 스마트 제작 원클릭 템플릿)
// ==========================================================================

/** 시나리오 프리셋 생성·수정 요청 본문 */
export interface ScenarioPresetPayload {
  /** S03 프리셋 버튼에 표시되는 짧은 이름 */
  label: string;
  /** 프리셋 분류 (`STORY` | `DEPT` | `ADMISSION` | `CUSTOM`) */
  category: ScenarioPresetCategory;
  /** 자동 채워질 담당 학과/부서명 */
  dept: string;
  /** 자동 채워질 영상 제목 초안 */
  title: string;
  /** 영상 제작 목적·기획 의도(스토리 프리셋은 컷별 전개 포함 가능) */
  purpose: string;
  /** 기본 영상 길이(10~30초, 5초 단위) */
  durationSec: VideoDurationSec;
  /** 기본 대본 초안 */
  scriptText: string;
  /** AI 프롬프트 인터뷰에 전달할 권장 음성·화자 연출 힌트 */
  voicePreset?: string | null;
  /** AI 프롬프트 인터뷰에 전달할 권장 등장인물·복장 힌트 */
  charPreset?: string | null;
  /** 프리셋 선택 시 대학 공식 캠퍼스 사진을 자동 첨부할지 여부 (하위 호환용) */
  autoOfficialPhotos: boolean;
  /** 프리셋별 맞춤 참조 사진 목록 (최대 6장, V11) */
  photos?: ScenarioPresetPhoto[];
  /** 화면 노출 정렬 순서(오름차순) */
  sortOrder: number;
  /** S03 스마트 제작 화면 노출 활성화 여부 */
  active: boolean;
  /** V16 풀번들 옵션: 기본 TVCF 모션 템플릿 */
  tvcfTemplate?: TvcfTemplateCode | null;
  /** V16 풀번들 옵션: 기본 자막 스타일 */
  subtitleStyle?: SubtitleStyleCode | null;
  /** V16 풀번들 옵션: 기본 화면 비율 (16:9 | 9:16) */
  aspectRatio?: AspectRatioCode | null;
  /** V16 풀번들 옵션: 기본 BGM 프리셋 */
  bgmPreset?: BgmPresetCode | null;
  /** V16 풀번들 옵션: 기본 시네마 색보정 룩 */
  colorLook?: CinemaColorLookCode | null;
}

/**
 * 시나리오 프리셋 목록 조회 (`GET /api/v1/admin/scenario-presets`).
 * - `activeOnly=true`: S03 스마트 제작 화면에서 활성화된 프리셋만 조회
 * - `activeOnly=false`: S08 관리자 화면에서 비활성 포함 전체 프리셋 관리
 */
export async function listScenarioPresetsApi(activeOnly = false): Promise<ScenarioPreset[]> {
  const res = await apiFetch<ListApiResponse<ScenarioPreset>>("/admin/scenario-presets", {
    method: "GET",
    params: { activeOnly: activeOnly ? true : undefined },
  });
  return unwrapListResponse(res);
}

/** 신규 시나리오 프리셋 등록 (`POST /api/v1/admin/scenario-presets`) */
export async function createScenarioPresetApi(
  payload: ScenarioPresetPayload,
): Promise<ScenarioPreset> {
  return apiFetch<ScenarioPreset>("/admin/scenario-presets", {
    method: "POST",
    body: payload,
  });
}

/** 기존 시나리오 프리셋 전체 수정 (`PUT /api/v1/admin/scenario-presets/{id}`) */
export async function updateScenarioPresetApi(
  id: number,
  payload: ScenarioPresetPayload,
): Promise<ScenarioPreset> {
  return apiFetch<ScenarioPreset>(`/admin/scenario-presets/${id}`, {
    method: "PUT",
    body: payload,
  });
}

/** 시나리오 프리셋 삭제 (`DELETE /api/v1/admin/scenario-presets/{id}`) */
export async function deleteScenarioPresetApi(id: number): Promise<void> {
  await apiFetch<void>(`/admin/scenario-presets/${id}`, { method: "DELETE" });
}

// ==========================================================================
// 5. 시스템 정책 · 감사 로그 · 런타임 상태 & Kling 쿼터 진단
// ==========================================================================

/** 비용 한도·월간 예산·AI 워터마크 강제 여부·역할별 기능 권한 매트릭스 조회 (`GET /api/v1/admin/policy`) */
export async function getPolicyApi(): Promise<SystemPolicy> {
  return apiFetch<SystemPolicy>("/admin/policy", { method: "GET" });
}

/** 시스템 운영 정책 저장 (`PUT /api/v1/admin/policy`) */
export async function updatePolicyApi(policy: SystemPolicy): Promise<SystemPolicy> {
  return apiFetch<SystemPolicy>("/admin/policy", {
    method: "PUT",
    body: policy,
  });
}

/**
 * 관리자 감사 로그(계정 변경·검수 승인/반려·배포·정책 수정 등) 조회 (`GET /api/v1/admin/audit-logs`).
 * - 기본 200건까지 조회하며, 검색어 디바운스 중 이전 요청을 취소할 수 있도록 `AbortSignal`을 받습니다.
 */
export async function listAuditLogsApi(
  query?: AuditListQuery,
  signal?: AbortSignal,
): Promise<AuditLogItem[]> {
  const res = await apiFetch<ListApiResponse<AuditLogItem>>("/admin/audit-logs", {
    method: "GET",
    signal,
    params: {
      q: query?.q,
      page: query?.page,
      size: query?.size ?? 200,
    },
  });
  return unwrapListResponse(res);
}

/**
 * 서버 런타임 진단 상태 조회 (`GET /api/v1/admin/system-status`).
 * - AI 프로바이더(Ollama/LLM·Kling) 연동 여부, FFmpeg·한글 폰트·Whisper 자막 정렬 준비 상태,
 *   스토리지 디스크 여유량, 작업 스케줄러 큐 현황을 반환합니다.
 */
export async function getAdminSystemStatusApi(signal?: AbortSignal): Promise<SystemRuntimeStatus> {
  return apiFetch<SystemRuntimeStatus>("/admin/system-status", {
    method: "GET",
    signal,
  });
}

/** Kling 남은 유닛 조회 (`GET /api/v1/admin/system-status/kling-quota` — 서버 5분 캐시, `refresh=true`면 즉시 다시 조회) */
export async function getKlingQuotaApi(refresh = false, signal?: AbortSignal): Promise<KlingQuota> {
  return apiFetch<KlingQuota>("/admin/system-status/kling-quota", {
    method: "GET",
    params: { refresh: refresh ? true : undefined },
    signal,
  });
}
