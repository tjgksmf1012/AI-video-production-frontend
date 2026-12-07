import { apiFetch } from "@/lib/api/client";
import {
  unwrapListResponse,
  type CreatePublicationPayload,
  type ListApiResponse,
  type PublicationListQuery,
  type PublicPublicationDetail,
} from "@/lib/api/types";
import type { PublicationRecord } from "@/types/domain";

/**
 * S07 배포 관리 API (/api/v1/publications/*)
 */

export async function listPublicationsApi(
  query?: PublicationListQuery,
): Promise<PublicationRecord[]> {
  const res = await apiFetch<ListApiResponse<PublicationRecord>>("/publications", {
    method: "GET",
    params: {
      q: query?.q,
      page: query?.page,
      size: query?.size ?? 100,
    },
  });
  return unwrapListResponse(res);
}

export async function createPublicationApi(
  payload: CreatePublicationPayload,
): Promise<PublicationRecord> {
  return apiFetch<PublicationRecord>("/publications", {
    method: "POST",
    body: payload,
  });
}

export async function cancelPublicationApi(pubId: number): Promise<PublicationRecord | void> {
  return apiFetch<PublicationRecord | void>(`/publications/${pubId}/cancel`, {
    method: "POST",
  });
}

/** 비인증 공개 배포 영상 조회 (/api/v1/public/publications/{requestId}) */
export async function getPublicPublicationApi(
  requestId: number,
): Promise<PublicPublicationDetail> {
  return apiFetch<PublicPublicationDetail>(`/public/publications/${requestId}`, {
    method: "GET",
    skipAuthEvent: true,
  });
}
