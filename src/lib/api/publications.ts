/**
 * S07 배포 관리 및 비인증 공개 쇼츠 조회 API 모듈
 * (`/api/v1/publications/*`, `/api/v1/public/publications/*`)
 *
 * 역할:
 * - 검수 승인(`PUBLISH_PENDING`)된 영상을 대학 홈페이지 쇼츠 채널에 즉시 배포·예약 배포·예약 취소·게시 중단합니다.
 * - 외부 수험생·학부모가 로그인 없이 시청할 수 있는 공개 쇼츠 갤러리/플레이어 데이터를 조회합니다.
 *
 * 연결 구성:
 * - 내부 포털 화면: S07 배포 관리(`/publish`), `AppStoreProvider`
 * - 공개 뷰어 화면: `/shorts`(공개 영상 목록), `/shorts/[id]`(개별 영상 플레이어 및 iframe 임베드)
 * - 백엔드 컨트롤러: `PublicationController`, `PublicPublicationController`
 */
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

// ==========================================================================
// 1. 내부 포털 배포 관리 API (S07 · 인증 및 배포 권한 필요)
// ==========================================================================

/**
 * 배포 이력 목록을 조회합니다 (`GET /api/v1/publications`).
 * - 검색어(`q`)와 페이지 파라미터를 지원하며 기본 조회 크기는 100건입니다.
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

/**
 * 검수 승인 완료된 요청에 대해 즉시 배포 또는 예약 배포를 등록합니다 (`POST /api/v1/publications`).
 */
export async function createPublicationApi(
  payload: CreatePublicationPayload,
): Promise<PublicationRecord> {
  return apiFetch<PublicationRecord>("/publications", {
    method: "POST",
    body: payload,
  });
}

/**
 * 아직 게시되지 않은 예약 배포(`SCHEDULED`)를 취소합니다 (`POST /api/v1/publications/{pubId}/cancel`).
 */
export async function cancelPublicationApi(pubId: number): Promise<PublicationRecord | void> {
  return apiFetch<PublicationRecord | void>(`/publications/${pubId}/cancel`, {
    method: "POST",
  });
}

/**
 * 이미 공개 게시된 배포(`PUBLISHED`)를 내려 외부 비공개로 전환합니다 (`POST /api/v1/publications/{pubId}/unpublish`).
 */
export async function unpublishPublicationApi(pubId: number): Promise<PublicationRecord | void> {
  return apiFetch<PublicationRecord | void>(`/publications/${pubId}/unpublish`, {
    method: "POST",
  });
}

// ==========================================================================
// 2. 외부 수험생·학부모 공개 쇼츠 API (비인증 허용 · skipAuthEvent: true)
// ==========================================================================

/**
 * 비인증 공개 배포 영상 목록 조회 (`GET /api/v1/public/publications`).
 * - 공개 랜딩/쇼츠 갤러리에서 호출되므로 401 세션 만료 이벤트를 발생시키지 않으며,
 *   네트워크/서버 오류 시에도 화면이 깨지지 않도록 빈 배열로 안전하게 폴백합니다.
 */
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

/**
 * 비인증 공개 배포 영상 단건 상세 조회 (`GET /api/v1/public/publications/{requestId}`).
 * - 자막 큐(`cues`)의 인덱스·시작/종료 시각이 누락되거나 역전되어 있더라도 플레이어 자막 싱크가
 *   깨지지 않도록 `normalizeSubtitleCues`로 정규화해 반환합니다.
 */
export async function getPublicPublicationApi(
  requestId: number,
  signal?: AbortSignal,
): Promise<PublicPublicationDetail> {
  const res = await apiFetch<PublicPublicationDetail>(`/public/publications/${requestId}`, {
    method: "GET",
    skipAuthEvent: true,
    signal,
  });
  // 백엔드 단건 자막 배열을 1-based 인덱스·유효 시간 범위(endSec > startSec)로 정규화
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
