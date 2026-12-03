import { apiFetch, uploadToPresignedUrl } from "@/lib/api/client";
import {
  unwrapListResponse,
  type ClarifyRequestPayload,
  type ClarifyResponse,
  type DashboardSummaryResponse,
  type DownloadUrlResponse,
  type GenerateProposalsPayload,
  type GenerateProposalsResponse,
  type ListApiResponse,
  type PartialRegenPayload,
  type PresignPhotoPayload,
  type PresignPhotoResponse,
  type RequestListQuery,
  type RequestProgressResponse,
  type RequestUpsertPayload,
  type SelectProposalPayload,
  type SubmitReviewPayload,
  type UpdateProposalPayload,
} from "@/lib/api/types";
import type {
  AutoTrigger,
  ContentRequestItem,
  ProposalVariant,
  RequestDocument,
  SubtitleCue,
} from "@/types/domain";

/**
 * S02 대시보드 · S03 스마트 제작 · S04 요청/자동규칙 · S05 진행 · S06 검수 API
 */

export async function getDashboardSummaryApi(): Promise<DashboardSummaryResponse> {
  return apiFetch<DashboardSummaryResponse>("/dashboard/summary", { method: "GET" });
}

export async function listRequestsApi(query?: RequestListQuery): Promise<ContentRequestItem[]> {
  const res = await apiFetch<ListApiResponse<ContentRequestItem>>("/requests", {
    method: "GET",
    params: {
      q: query?.q,
      dept: query?.dept && query.dept !== "ALL" ? query.dept : undefined,
      status: query?.status && query.status !== "ALL" ? query.status : undefined,
      sort: query?.sort,
      page: query?.page,
      size: query?.size ?? 100,
    },
  });
  return unwrapListResponse(res);
}

export async function getRequestApi(id: number): Promise<ContentRequestItem> {
  return apiFetch<ContentRequestItem>(`/requests/${id}`, { method: "GET" });
}

export async function createRequestApi(
  payload: RequestUpsertPayload,
): Promise<ContentRequestItem> {
  return apiFetch<ContentRequestItem>("/requests", {
    method: "POST",
    body: payload,
  });
}

export async function updateRequestApi(
  id: number,
  payload: RequestUpsertPayload,
): Promise<ContentRequestItem> {
  return apiFetch<ContentRequestItem>(`/requests/${id}`, {
    method: "PUT",
    body: payload,
  });
}

export async function duplicateRequestApi(id: number): Promise<ContentRequestItem> {
  return apiFetch<ContentRequestItem>(`/requests/${id}/duplicate`, {
    method: "POST",
  });
}

export async function deleteRequestsBulkApi(ids: number[]): Promise<void> {
  await apiFetch<void>("/requests/bulk", {
    method: "DELETE",
    body: { ids },
  });
}

export async function cancelRequestApi(id: number): Promise<ContentRequestItem | void> {
  return apiFetch<ContentRequestItem | void>(`/requests/${id}/cancel`, {
    method: "POST",
  });
}

// ---------- 참고 문서 & 사진 업로드 (S03) ----------

export async function uploadRequestDocumentApi(
  requestId: number,
  file: File,
): Promise<RequestDocument> {
  const form = new FormData();
  form.append("file", file);
  return apiFetch<RequestDocument>(`/requests/${requestId}/documents`, {
    method: "POST",
    body: form,
    timeoutMs: 60_000,
  });
}

export async function deleteRequestDocumentApi(requestId: number, docId: string): Promise<void> {
  await apiFetch<void>(`/requests/${requestId}/documents/${encodeURIComponent(docId)}`, {
    method: "DELETE",
  });
}

export async function presignPhotoUploadApi(
  payload: PresignPhotoPayload,
): Promise<PresignPhotoResponse> {
  return apiFetch<PresignPhotoResponse>("/uploads/presign", {
    method: "POST",
    body: payload,
  });
}

export async function uploadPhotoAssetApi(
  file: File,
): Promise<{ publicUrl: string; fileKey?: string }> {
  const presigned = await presignPhotoUploadApi({
    fileName: file.name,
    contentType: file.type || "image/jpeg",
    sizeBytes: file.size,
  });
  await uploadToPresignedUrl(presigned.uploadUrl, file, presigned.headers);
  return { publicUrl: presigned.publicUrl, fileKey: presigned.fileKey };
}

// ---------- AI 기획 질문 & 3안 시안 (S03 Step 2~3) ----------

export async function generateClarifyQuestionsApi(
  requestId: number,
  payload: ClarifyRequestPayload,
): Promise<ClarifyResponse> {
  return apiFetch<ClarifyResponse>(`/requests/${requestId}/clarify`, {
    method: "POST",
    body: payload,
    timeoutMs: 45_000,
  });
}

export async function generateProposalsApi(
  requestId: number,
  payload: GenerateProposalsPayload,
): Promise<GenerateProposalsResponse> {
  return apiFetch<GenerateProposalsResponse>(`/requests/${requestId}/proposals`, {
    method: "POST",
    body: payload,
    timeoutMs: 90_000,
  });
}

export async function updateProposalApi(
  requestId: number,
  proposalId: string,
  payload: UpdateProposalPayload,
): Promise<ProposalVariant> {
  return apiFetch<ProposalVariant>(
    `/requests/${requestId}/proposals/${encodeURIComponent(proposalId)}`,
    {
      method: "PATCH",
      body: payload,
    },
  );
}

export async function selectProposalApi(
  requestId: number,
  proposalId: string,
  payload?: SelectProposalPayload,
): Promise<ContentRequestItem> {
  return apiFetch<ContentRequestItem>(
    `/requests/${requestId}/proposals/${encodeURIComponent(proposalId)}/select`,
    {
      method: "POST",
      body: payload,
    },
  );
}

// ---------- 진행 현황 & 재시도 (S05) ----------

export async function getRequestProgressApi(id: number): Promise<RequestProgressResponse> {
  return apiFetch<RequestProgressResponse>(`/requests/${id}/progress`, {
    method: "GET",
  });
}

export async function retryFailedRequestApi(id: number): Promise<ContentRequestItem | void> {
  return apiFetch<ContentRequestItem | void>(`/requests/${id}/retry`, {
    method: "POST",
  });
}

// ---------- 검수실 (S06) ----------

export async function updateSubtitlesApi(
  id: number,
  version: number,
  cues: SubtitleCue[],
): Promise<ContentRequestItem | void> {
  return apiFetch<ContentRequestItem | void>(`/requests/${id}/versions/${version}/subtitles`, {
    method: "PATCH",
    body: { cues },
  });
}

export async function submitReviewApi(
  id: number,
  payload: SubmitReviewPayload,
): Promise<ContentRequestItem | void> {
  return apiFetch<ContentRequestItem | void>(`/requests/${id}/review`, {
    method: "POST",
    body: payload,
  });
}

export async function requestPartialRegenApi(
  id: number,
  payload: PartialRegenPayload,
): Promise<ContentRequestItem | void> {
  return apiFetch<ContentRequestItem | void>(`/requests/${id}/regenerate`, {
    method: "POST",
    body: payload,
  });
}

export async function getVideoDownloadUrlApi(
  id: number,
  version: number,
): Promise<DownloadUrlResponse> {
  return apiFetch<DownloadUrlResponse>(`/requests/${id}/versions/${version}/download`, {
    method: "GET",
  });
}

// ---------- 자동 생성 규칙 (S04 Tab 2) ----------

export async function listTriggersApi(): Promise<AutoTrigger[]> {
  const res = await apiFetch<ListApiResponse<AutoTrigger>>("/triggers", { method: "GET" });
  return unwrapListResponse(res);
}

export async function createTriggerApi(
  payload: Omit<AutoTrigger, "id" | "lastTriggeredAt">,
): Promise<AutoTrigger> {
  return apiFetch<AutoTrigger>("/triggers", {
    method: "POST",
    body: payload,
  });
}

export async function updateTriggerApi(
  id: number,
  payload: Omit<AutoTrigger, "id" | "lastTriggeredAt">,
): Promise<AutoTrigger> {
  return apiFetch<AutoTrigger>(`/triggers/${id}`, {
    method: "PUT",
    body: payload,
  });
}

export async function toggleTriggerApi(id: number, active: boolean): Promise<AutoTrigger> {
  return apiFetch<AutoTrigger>(`/triggers/${id}/toggle`, {
    method: "PATCH",
    body: { active },
  });
}

export async function deleteTriggerApi(id: number): Promise<void> {
  await apiFetch<void>(`/triggers/${id}`, { method: "DELETE" });
}
