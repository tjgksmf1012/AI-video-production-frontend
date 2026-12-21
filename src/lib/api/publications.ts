import { apiFetch } from "@/lib/api/client";
import { normalizeSubtitleCues } from "@/lib/api/requests";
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

export async function unpublishPublicationApi(pubId: number): Promise<PublicationRecord | void> {
  return apiFetch<PublicationRecord | void>(`/publications/${pubId}/unpublish`, {
    method: "POST",
  });
}

/** 비인증 공개 배포 영상 목록 조회 (/api/v1/public/publications) */
export async function listPublicPublicationsApi(
  signal?: AbortSignal,
): Promise<PublicPublicationDetail[]> {
  try {
    const res = await apiFetch<ListApiResponse<PublicPublicationDetail>>("/public/publications", {
      method: "GET",
      skipAuthEvent: true,
      signal,
    });
    return unwrapListResponse(res);
  } catch {
    return [];
  }
}

/** 비인증 공개 배포 영상 조회 (/api/v1/public/publications/{requestId}) */
export async function getPublicPublicationApi(
  requestId: number,
  signal?: AbortSignal,
): Promise<PublicPublicationDetail> {
  const res = await apiFetch<PublicPublicationDetail>(`/public/publications/${requestId}`, {
    method: "GET",
    skipAuthEvent: true,
    signal,
  });
  const normalized = normalizeSubtitleCues(
    (Array.isArray(res.cues) ? res.cues : []).map((c, idx) => ({
      index: c.index ?? c.id ?? idx + 1,
      startSec: c.startSec,
      endSec: c.endSec,
      sceneLabel: c.sceneLabel,
      speaker: c.speaker ?? null,
      text: c.text,
    })),
  );
  return {
    ...res,
    cues: normalized.map((c) => ({
      id: c.index,
      index: c.index,
      startSec: c.startSec,
      endSec: c.endSec,
      sceneLabel: c.sceneLabel,
      speaker: c.speaker ?? null,
      text: c.text,
    })),
  };
}
