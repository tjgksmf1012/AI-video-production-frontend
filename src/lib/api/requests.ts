import { apiFetch, uploadToPresignedUrl } from "@/lib/api/client";
import { sanitizeFileName } from "@/lib/config";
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
  SubtitleStyleCode,
} from "@/types/domain";

/**
 * 백엔드 단건/목록 응답에서 nullable 컬렉션·BigDecimal 비용·0-based 자막 인덱스를 안전하게 정규화합니다.
 */
export function normalizeSubtitleCues(cues?: SubtitleCue[] | null): SubtitleCue[] {
  if (!Array.isArray(cues)) return [];
  return cues.map((c, idx) => {
    const startSec = Number.isFinite(Number(c.startSec)) ? Math.max(0, Number(c.startSec)) : idx * 5;
    const rawEnd = Number.isFinite(Number(c.endSec)) ? Number(c.endSec) : startSec + 5;
    const endSec = rawEnd > startSec ? rawEnd : startSec + 1;
    return {
      ...c,
      index: idx + 1,
      startSec,
      endSec,
      sceneLabel: c.sceneLabel ?? `${idx + 1}컷`,
      text: c.text ?? "",
    };
  });
}

export function normalizeRequestItem(raw: ContentRequestItem): ContentRequestItem {
  const totalCostUsd = Number(raw.totalCostUsd ?? 0);
  return {
    ...raw,
    totalCostUsd: Number.isFinite(totalCostUsd) ? totalCostUsd : 0,
    documents: Array.isArray(raw.documents)
      ? raw.documents.map((d) => ({ ...d, facts: Array.isArray(d.facts) ? d.facts : [] }))
      : [],
    photos: Array.isArray(raw.photos) ? raw.photos : [],
    proposals: Array.isArray(raw.proposals)
      ? raw.proposals.map((p) => ({ ...p, scenes: Array.isArray(p.scenes) ? p.scenes : [] }))
      : [],
    clarifyAnswers:
      raw.clarifyAnswers && typeof raw.clarifyAnswers === "object" ? raw.clarifyAnswers : {},
    selectedFacts: Array.isArray(raw.selectedFacts) ? raw.selectedFacts : [],
    steps: Array.isArray(raw.steps)
      ? raw.steps.map((s) => ({ ...s, costUsd: Number(s.costUsd ?? 0) || 0 }))
      : [],
    versions: Array.isArray(raw.versions)
      ? raw.versions.map((v) => ({ ...v, cues: normalizeSubtitleCues(v.cues) }))
      : [],
    reviews: Array.isArray(raw.reviews) ? raw.reviews : [],
  };
}

/**
 * S02 대시보드 · S03 스마트 제작 · S04 요청/자동규칙 · S05 진행 · S06 검수 API
 */

export async function getDashboardSummaryApi(): Promise<DashboardSummaryResponse> {
  return apiFetch<DashboardSummaryResponse>("/dashboard/summary", { method: "GET" });
}

export async function listRequestsApi(
  query?: RequestListQuery,
  signal?: AbortSignal,
): Promise<ContentRequestItem[]> {
  const res = await apiFetch<ListApiResponse<ContentRequestItem>>("/requests", {
    method: "GET",
    signal,
    params: {
      q: query?.q,
      dept: query?.dept && query.dept !== "ALL" ? query.dept : undefined,
      status: query?.status && query.status !== "ALL" ? query.status : undefined,
      sort: query?.sort,
      page: query?.page,
      size: query?.size ?? 200,
    },
  });
  return unwrapListResponse(res).map(normalizeRequestItem);
}

export async function getRequestApi(id: number, signal?: AbortSignal): Promise<ContentRequestItem> {
  const item = await apiFetch<ContentRequestItem>(`/requests/${id}`, { method: "GET", signal });
  return normalizeRequestItem(item);
}

export async function createRequestApi(
  payload: RequestUpsertPayload,
  idempotencyKey?: string,
): Promise<ContentRequestItem> {
  const key =
    idempotencyKey ??
    (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  const item = await apiFetch<ContentRequestItem>("/requests", {
    method: "POST",
    body: payload,
    headers: { "Idempotency-Key": key },
  });
  return normalizeRequestItem(item);
}

export async function updateRequestApi(
  id: number,
  payload: RequestUpsertPayload,
): Promise<ContentRequestItem> {
  const item = await apiFetch<ContentRequestItem>(`/requests/${id}`, {
    method: "PUT",
    body: payload,
  });
  return normalizeRequestItem(item);
}

export async function duplicateRequestApi(id: number): Promise<ContentRequestItem> {
  const item = await apiFetch<ContentRequestItem>(`/requests/${id}/duplicate`, {
    method: "POST",
  });
  return normalizeRequestItem(item);
}

export async function deleteRequestsBulkApi(ids: number[]): Promise<void> {
  await apiFetch<void>("/requests/bulk", {
    method: "DELETE",
    body: { ids },
  });
}

export async function cancelRequestApi(id: number): Promise<ContentRequestItem | void> {
  const item = await apiFetch<ContentRequestItem | void>(`/requests/${id}/cancel`, {
    method: "POST",
  });
  return item ? normalizeRequestItem(item) : undefined;
}

// ---------- 참고 문서 & 사진 업로드 (S03) ----------

export async function uploadRequestDocumentApi(
  requestId: number,
  file: File,
): Promise<RequestDocument> {
  const form = new FormData();
  form.append("file", file);
  const doc = await apiFetch<RequestDocument>(`/requests/${requestId}/documents`, {
    method: "POST",
    body: form,
    timeoutMs: 60_000,
  });
  return { ...doc, facts: Array.isArray(doc.facts) ? doc.facts : [] };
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

function inferImageContentType(file: File): string {
  if (file.type && file.type.startsWith("image/")) {
    return file.type;
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

export async function uploadPhotoAssetApi(
  file: File,
  portraitConsentConfirmed?: boolean,
): Promise<{ publicUrl: string; fileKey?: string }> {
  const contentType = inferImageContentType(file);
  const presigned = await presignPhotoUploadApi({
    fileName: sanitizeFileName(file.name, "photo.jpg").slice(0, 255),
    contentType,
    sizeBytes: file.size,
    portraitConsentConfirmed,
  });
  await uploadToPresignedUrl(presigned.uploadUrl, file, presigned.headers, 60_000, contentType);
  return { publicUrl: presigned.publicUrl, fileKey: presigned.fileKey };
}

// ---------- AI 기획 질문 & 3안 시안 (S03 Step 2~3) ----------

export async function generateClarifyQuestionsApi(
  requestId: number,
  payload: ClarifyRequestPayload,
  signal?: AbortSignal,
): Promise<ClarifyResponse> {
  const res = await apiFetch<ClarifyResponse>(`/requests/${requestId}/clarify`, {
    method: "POST",
    body: payload,
    timeoutMs: 110_000,
    signal,
  });
  return {
    ...res,
    extractedFacts: Array.isArray(res.extractedFacts) ? res.extractedFacts : [],
    questions: Array.isArray(res.questions)
      ? res.questions.map((q) => ({ ...q, chips: Array.isArray(q.chips) ? q.chips : [] }))
      : [],
    slots: Array.isArray(res.slots) ? res.slots : [],
  };
}

export async function generateProposalsApi(
  requestId: number,
  payload: GenerateProposalsPayload,
  signal?: AbortSignal,
): Promise<GenerateProposalsResponse> {
  const res = await apiFetch<GenerateProposalsResponse>(`/requests/${requestId}/proposals`, {
    method: "POST",
    body: payload,
    timeoutMs: 180_000,
    signal,
  });
  return {
    ...res,
    proposals: Array.isArray(res.proposals)
      ? res.proposals.map((p) => ({ ...p, scenes: Array.isArray(p.scenes) ? p.scenes : [] }))
      : [],
  };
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
  const item = await apiFetch<ContentRequestItem>(
    `/requests/${requestId}/proposals/${encodeURIComponent(proposalId)}/select`,
    {
      method: "POST",
      body: payload,
    },
  );
  return normalizeRequestItem(item);
}

// ---------- 진행 현황 & 재시도 (S05) ----------

export async function getRequestProgressApi(
  id: number,
  signal?: AbortSignal,
): Promise<RequestProgressResponse> {
  const res = await apiFetch<RequestProgressResponse>(`/requests/${id}/progress`, {
    method: "GET",
    signal,
  });
  return {
    ...res,
    totalCostUsd: Number(res.totalCostUsd ?? 0) || 0,
    steps: Array.isArray(res.steps)
      ? res.steps.map((s) => ({ ...s, costUsd: Number(s.costUsd ?? 0) || 0 }))
      : [],
  };
}

export async function retryFailedRequestApi(id: number): Promise<ContentRequestItem | void> {
  const item = await apiFetch<ContentRequestItem | void>(`/requests/${id}/retry`, {
    method: "POST",
  });
  return item ? normalizeRequestItem(item) : undefined;
}

// ---------- 검수실 (S06) ----------

export async function updateSubtitlesApi(
  id: number,
  version: number,
  cues: SubtitleCue[],
  options?: {
    subtitleStyle?: SubtitleStyleCode;
    autoAlignTiming?: boolean;
    includeEndingCard?: boolean;
  },
): Promise<ContentRequestItem | void> {
  const normalized = normalizeSubtitleCues(cues);
  const body: Record<string, unknown> = { cues: normalized };
  if (options?.subtitleStyle) body.subtitleStyle = options.subtitleStyle;
  if (options?.autoAlignTiming) body.autoAlignTiming = true;
  if (typeof options?.includeEndingCard === "boolean") {
    body.includeEndingCard = options.includeEndingCard;
  }
  const item = await apiFetch<ContentRequestItem | void>(
    `/requests/${id}/versions/${version}/subtitles`,
    {
      method: "PATCH",
      body,
      timeoutMs: 210_000,
    },
  );
  return item ? normalizeRequestItem(item) : undefined;
}

export async function submitReviewApi(
  id: number,
  payload: SubmitReviewPayload,
): Promise<ContentRequestItem | void> {
  const item = await apiFetch<ContentRequestItem | void>(`/requests/${id}/review`, {
    method: "POST",
    body: payload,
  });
  return item ? normalizeRequestItem(item) : undefined;
}

export async function requestPartialRegenApi(
  id: number,
  payload: PartialRegenPayload,
): Promise<ContentRequestItem | void> {
  const item = await apiFetch<ContentRequestItem | void>(`/requests/${id}/regenerate`, {
    method: "POST",
    body: payload,
    timeoutMs: 240_000,
  });
  return item ? normalizeRequestItem(item) : undefined;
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
