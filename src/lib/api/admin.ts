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
  AuditLogItem,
  NotificationItem,
  ScenarioPreset,
  ScenarioPresetCategory,
  SystemPolicy,
  UserStatus,
  UserSummary,
  VideoDurationSec,
} from "@/types/domain";

/**
 * 알림 & S08 관리자 설정 API (/api/v1/notifications/*, /api/v1/admin/*)
 */

// ---------- Notifications ----------

export async function listNotificationsApi(): Promise<NotificationItem[]> {
  const res = await apiFetch<ListApiResponse<NotificationItem>>("/notifications", {
    method: "GET",
  });
  return unwrapListResponse(res);
}

export async function markNotificationReadApi(id: number): Promise<void> {
  await apiFetch<void>(`/notifications/${id}/read`, { method: "PATCH" });
}

export async function markAllNotificationsReadApi(): Promise<void> {
  await apiFetch<void>("/notifications/read-all", { method: "POST" });
}

// ---------- Users ----------

export async function listUsersApi(): Promise<UserSummary[]> {
  const res = await apiFetch<ListApiResponse<UserSummary>>("/admin/users", { method: "GET" });
  return unwrapListResponse(res);
}

export async function createUserApi(payload: CreateUserPayload): Promise<CreatedUserResponse> {
  return apiFetch<CreatedUserResponse>("/admin/users", {
    method: "POST",
    body: payload,
  });
}

export async function updateUserApi(id: number, payload: UpdateUserPayload): Promise<UserSummary> {
  return apiFetch<UserSummary>(`/admin/users/${id}`, {
    method: "PATCH",
    body: payload,
  });
}

export async function toggleUserStatusApi(id: number, status: UserStatus): Promise<UserSummary> {
  return apiFetch<UserSummary>(`/admin/users/${id}/status`, {
    method: "PATCH",
    body: { status },
  });
}

export async function unlockUserApi(id: number): Promise<UserSummary | void> {
  return apiFetch<UserSummary | void>(`/admin/users/${id}/unlock`, { method: "POST" });
}

export async function resetUserPasswordApi(id: number): Promise<TempPasswordResponse> {
  return apiFetch<TempPasswordResponse>(`/admin/users/${id}/reset-password`, {
    method: "POST",
  });
}

// ---------- Admission Schedules ----------

export async function listSchedulesApi(): Promise<AdmissionSchedule[]> {
  const res = await apiFetch<ListApiResponse<AdmissionSchedule>>("/admin/schedules", {
    method: "GET",
  });
  return unwrapListResponse(res);
}

export async function createScheduleApi(payload: {
  name: string;
  baseDate: string;
}): Promise<AdmissionSchedule> {
  return apiFetch<AdmissionSchedule>("/admin/schedules", {
    method: "POST",
    body: payload,
  });
}

export async function updateScheduleApi(
  id: number,
  payload: { name: string; baseDate: string },
): Promise<AdmissionSchedule> {
  return apiFetch<AdmissionSchedule>(`/admin/schedules/${id}`, {
    method: "PUT",
    body: payload,
  });
}

export async function deleteScheduleApi(id: number): Promise<void> {
  await apiFetch<void>(`/admin/schedules/${id}`, { method: "DELETE" });
}

// ---------- Scenario Presets (V9) ----------

export interface ScenarioPresetPayload {
  label: string;
  category: ScenarioPresetCategory;
  dept: string;
  title: string;
  purpose: string;
  durationSec: VideoDurationSec;
  scriptText: string;
  voicePreset?: string | null;
  charPreset?: string | null;
  autoOfficialPhotos: boolean;
  sortOrder: number;
  active: boolean;
}

export async function listScenarioPresetsApi(activeOnly = false): Promise<ScenarioPreset[]> {
  const res = await apiFetch<ListApiResponse<ScenarioPreset>>("/admin/scenario-presets", {
    method: "GET",
    params: { activeOnly: activeOnly ? true : undefined },
  });
  return unwrapListResponse(res);
}

export async function createScenarioPresetApi(
  payload: ScenarioPresetPayload,
): Promise<ScenarioPreset> {
  return apiFetch<ScenarioPreset>("/admin/scenario-presets", {
    method: "POST",
    body: payload,
  });
}

export async function updateScenarioPresetApi(
  id: number,
  payload: ScenarioPresetPayload,
): Promise<ScenarioPreset> {
  return apiFetch<ScenarioPreset>(`/admin/scenario-presets/${id}`, {
    method: "PUT",
    body: payload,
  });
}

export async function deleteScenarioPresetApi(id: number): Promise<void> {
  await apiFetch<void>(`/admin/scenario-presets/${id}`, { method: "DELETE" });
}

// ---------- Policy & Audit Logs ----------

export async function getPolicyApi(): Promise<SystemPolicy> {
  return apiFetch<SystemPolicy>("/admin/policy", { method: "GET" });
}

export async function updatePolicyApi(policy: SystemPolicy): Promise<SystemPolicy> {
  return apiFetch<SystemPolicy>("/admin/policy", {
    method: "PUT",
    body: policy,
  });
}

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

export async function getAdminSystemStatusApi(signal?: AbortSignal): Promise<SystemRuntimeStatus> {
  return apiFetch<SystemRuntimeStatus>("/admin/system-status", {
    method: "GET",
    signal,
  });
}

/** Kling 남은 유닛 (서버 5분 캐시, refresh=true면 즉시 다시 조회) */
export async function getKlingQuotaApi(refresh = false, signal?: AbortSignal): Promise<KlingQuota> {
  return apiFetch<KlingQuota>("/admin/system-status/kling-quota", {
    method: "GET",
    params: { refresh: refresh ? true : undefined },
    signal,
  });
}
