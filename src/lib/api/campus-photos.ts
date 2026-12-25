/**
 * 충남도립대학교 공식 사진함 (`www.cnsu.ac.kr` 동기화 자산) REST API 모듈 (v2.0)
 */
import { apiFetch } from "@/lib/api/client";
import type {
  CampusMediaAsset,
  CampusMediaListResponse,
  CampusMediaSyncResult,
  CampusPhotoRecommendedResponse,
  DepartmentDnaResponse,
} from "@/types/domain";

export interface CampusPhotoQuery {
  scope?: "ALL" | "UNIVERSITY" | "DEPARTMENT";
  deptSlug?: string;
  deptName?: string;
  sceneTag?: string;
  recommendedOnly?: boolean;
  q?: string;
  includeInactive?: boolean;
  limit?: number;
  offset?: number;
}

export async function listCampusPhotosApi(
  query?: CampusPhotoQuery,
  signal?: AbortSignal,
): Promise<CampusMediaListResponse> {
  return apiFetch<CampusMediaListResponse>("/campus-photos", {
    method: "GET",
    signal,
    params: {
      scope: query?.scope ?? "ALL",
      deptSlug: query?.deptSlug || undefined,
      deptName: query?.deptName || undefined,
      sceneTag: query?.sceneTag && query.sceneTag !== "ALL" ? query.sceneTag : undefined,
      recommendedOnly: query?.recommendedOnly ? "true" : undefined,
      q: query?.q?.trim() || undefined,
      includeInactive: query?.includeInactive ? "true" : undefined,
      limit: query?.limit ?? 120,
      offset: query?.offset ?? 0,
    },
  });
}

/** v5.0 S03 1클릭 "학과 추천 공식 화보 자동 담기" (`GET /api/v1/campus-photos/recommended`) */
export async function getRecommendedCampusPhotosApi(
  deptName: string,
  limit = 4,
  signal?: AbortSignal,
): Promise<CampusPhotoRecommendedResponse> {
  return apiFetch<CampusPhotoRecommendedResponse>("/campus-photos/recommended", {
    method: "GET",
    signal,
    params: { deptName, limit },
  });
}

/** v5.0 14개 학과 스토리텔링 DNA 및 1클릭 초안 추천 조회 (`GET /api/v1/department-dna`) */
export async function getDepartmentDnaApi(
  dept: string,
  signal?: AbortSignal,
): Promise<DepartmentDnaResponse> {
  return apiFetch<DepartmentDnaResponse>("/department-dna", {
    method: "GET",
    signal,
    params: { dept },
  });
}

export interface CampusPhotoSyncPayload {
  scopes?: ("UNIVERSITY" | "DEPARTMENT")[];
  deptSlug?: string;
  maxPostsPerDept?: number;
  maxGalleryPages?: number;
}

export async function syncCampusPhotosApi(
  payload?: CampusPhotoSyncPayload,
): Promise<CampusMediaSyncResult> {
  return apiFetch<CampusMediaSyncResult>("/admin/campus-photos/sync", {
    method: "POST",
    body: payload ?? {},
    timeoutMs: 180_000,
  });
}

export interface CampusPhotoAdminPatchPayload {
  title?: string;
  description?: string;
  sceneTag?: string;
  cleanRecommended?: boolean;
  hasBannerText?: boolean;
  active?: boolean;
}

export async function patchCampusPhotoApi(
  id: string,
  payload: CampusPhotoAdminPatchPayload,
): Promise<CampusMediaAsset> {
  return apiFetch<CampusMediaAsset>(`/admin/campus-photos/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: payload,
  });
}
