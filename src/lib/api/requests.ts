/**
 * 영상 제작 핵심 워크플로우 API 모듈
 * (S02 대시보드 · S03 스마트 제작 · S04 요청 목록/자동 규칙 · S05 진행 현황 · S06 검수실)
 *
 * 역할:
 * - 영상 제작 요청의 전체 수명주기(초안 생성 → 참고문서/사진 업로드 → AI 프롬프트 인터뷰 →
 *   3안 시안 생성/수정/선택 → 5단계 파이프라인 폴링·재시도 → 검수실 자막 편집·부분 재생성·승인/반려·MP4 다운로드)와
 *   입시 일정 기반 자동 생성 규칙(`/triggers`)을 Spring Boot REST API와 연결합니다.
 *
 * 연결 구성:
 * - 프론트엔드 화면: `/` (S02), `/requests/new` (S03), `/requests` (S04),
 *   `/requests/[id]` (S05), `/review/[id]` (S06), `AppStoreProvider`
 * - 백엔드 컨트롤러: `DashboardController`, `ContentRequestController`, `UploadController`, `TriggerController`
 *
 * 설계 포인트:
 * - 서버 응답의 nullable 컬렉션, Java `BigDecimal` 직렬화 숫자, 0-based 자막 인덱스를 프론트 진입 시점에
 *   `normalizeRequestItem` / `normalizeSubtitleCues`로 일관되게 정규화해 UI 방어 코드를 단순화합니다.
 * - 로컬 GPU LLM·FFmpeg·Kling 등 장시간 소요 작업은 작업 특성에 맞는 넉넉한 타임아웃(60~240초)을 지정합니다.
 */
import { apiFetch, uploadToPresignedUrl } from "@/lib/api/client";
import { sanitizeFileName } from "@/lib/config";
import {
  unwrapListResponse,
  type ClarifyRequestPayload,
  type ClarifyResponse,
  type CloneDepartmentPayload,
  type DashboardSummaryResponse,
  type DownloadUrlResponse,
  type ExportAspectPayload,
  type GenerateProposalsPayload,
  type GenerateProposalsResponse,
  type ListApiResponse,
  type PartialRegenPayload,
  type PresignPhotoPayload,
  type PresignPhotoResponse,
  type ProposalAppealAuditResponse,
  type ProposalStoryBoostResponse,
  type RecomposeMotionPayload,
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

// ==========================================================================
// 1. 백엔드 응답 방어적 정규화 유틸리티
// ==========================================================================

/**
 * 백엔드 단건/목록 응답의 자막 큐 배열을 안전하게 정규화합니다.
 * - `index`를 항상 1-based 순번(`1, 2, 3...`)으로 통일합니다.
 * - `startSec`/`endSec`가 비정상(NaN·음수·역전)이면 5초 간격 또는 최소 1초 길이를 보장해
 *   검수실 자막 편집기 및 플레이어 오버레이 오류를 방지합니다.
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

/**
 * 백엔드 `ContentRequestItem` 응답의 nullable 컬렉션과 `BigDecimal` 비용 필드를 정규화합니다.
 * - DB 마이그레이션 직후나 DRAFT 단계에서 `documents`, `photos`, `proposals`, `steps`, `versions`, `reviews`가
 *   `null`/`undefined`로 내려와도 프론트 화면에서 안전하게 `.map()`/`.length`를 호출할 수 있게 보장합니다.
 */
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

// ==========================================================================
// 2. 대시보드 요약 & 영상 제작 요청 기본 CRUD (S02 · S04)
// ==========================================================================

/** S02 대시보드 상단 상태별 건수 및 월간 누적 API 비용 요약 조회 (`GET /api/v1/dashboard/summary`) */
export async function getDashboardSummaryApi(): Promise<DashboardSummaryResponse> {
  return apiFetch<DashboardSummaryResponse>("/dashboard/summary", { method: "GET" });
}

/**
 * 영상 제작 요청 페이지 단위 조회 (`GET /api/v1/requests`) — 전체 건수(`total`) 포함 (v6.2).
 * 200건 초과 운영 환경에서도 "더 불러오기"로 과거 요청이 잘리지 않고 이어서 조회되도록 지원합니다.
 */
export async function listRequestsPagedApi(
  query?: RequestListQuery,
  signal?: AbortSignal,
): Promise<{ items: ContentRequestItem[]; total: number; page: number; size: number }> {
  const page = query?.page ?? 0;
  const size = query?.size ?? 200;
  const res = await apiFetch<ListApiResponse<ContentRequestItem>>("/requests", {
    method: "GET",
    signal,
    params: {
      q: query?.q,
      dept: query?.dept && query.dept !== "ALL" ? query.dept : undefined,
      status: query?.status && query.status !== "ALL" ? query.status : undefined,
      sort: query?.sort,
      page,
      size,
    },
  });
  const items = unwrapListResponse(res).map(normalizeRequestItem);
  let total = items.length;
  if (res && !Array.isArray(res)) {
    if ("totalElements" in res && typeof res.totalElements === "number") {
      total = res.totalElements;
    } else if ("total" in res && typeof res.total === "number") {
      total = res.total;
    }
  }
  return { items, total, page, size };
}

/**
 * 영상 제작 요청 목록 조회 (`GET /api/v1/requests`).
 * - `dept`/`status`가 `"ALL"`이면 필터 쿼리를 생략해 전체 항목을 조회합니다.
 */
export async function listRequestsApi(
  query?: RequestListQuery,
  signal?: AbortSignal,
): Promise<ContentRequestItem[]> {
  const { items } = await listRequestsPagedApi(query, signal);
  return items;
}

/** 영상 제작 요청 단건 상세 조회 (`GET /api/v1/requests/{id}`) */
export async function getRequestApi(id: number, signal?: AbortSignal): Promise<ContentRequestItem> {
  const item = await apiFetch<ContentRequestItem>(`/requests/${id}`, { method: "GET", signal });
  return normalizeRequestItem(item);
}

/**
 * 신규 영상 제작 요청 생성 (`POST /api/v1/requests`).
 * - 더블클릭이나 네트워크 재전송으로 동일 요청이 중복 생성되는 것을 방지하기 위해
 *   `Idempotency-Key` 헤더(미전달 시 UUID 자동 생성)를 항상 첨부합니다.
 */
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

/** 기존 영상 제작 요청(임시저장·기획 설정·사진·대본 등) 수정 (`PUT /api/v1/requests/{id}`) */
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

/** 기존 요청의 설정·대본·사진을 복제해 새 임시저장(`DRAFT`) 요청을 생성 (`POST /api/v1/requests/{id}/duplicate`) */
export async function duplicateRequestApi(id: number): Promise<ContentRequestItem> {
  const item = await apiFetch<ContentRequestItem>(`/requests/${id}/duplicate`, {
    method: "POST",
  });
  return normalizeRequestItem(item);
}

/** S04 요청 목록에서 체크 선택한 다건 요청 일괄 삭제 (`DELETE /api/v1/requests/bulk`) */
export async function deleteRequestsBulkApi(ids: number[]): Promise<void> {
  await apiFetch<void>("/requests/bulk", {
    method: "DELETE",
    body: { ids },
  });
}

/** 대기(`QUEUED`) 또는 제작 중(`GENERATING`) 요청을 취소 상태로 전환 (`POST /api/v1/requests/{id}/cancel`) */
export async function cancelRequestApi(id: number): Promise<ContentRequestItem | void> {
  const item = await apiFetch<ContentRequestItem | void>(`/requests/${id}/cancel`, {
    method: "POST",
  });
  return item ? normalizeRequestItem(item) : undefined;
}

// ==========================================================================
// 3. 참고 문서 업로드 및 사진 Presigned 업로드 (S03 Step 1)
// ==========================================================================

/**
 * 입시요강·홍보자료(PDF/DOCX/HWP/TXT 등)를 업로드하고 핵심 팩트(`facts`)를 자동 추출합니다 (`POST /api/v1/requests/{requestId}/documents`).
 * - 서버 측 문서 텍스트 파싱 + LLM 팩트 추출 시간을 고려해 60초 타임아웃을 사용합니다.
 */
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

/** 요청에 첨부된 참고 문서 삭제 (`DELETE /api/v1/requests/{requestId}/documents/{docId}`) */
export async function deleteRequestDocumentApi(requestId: number, docId: string): Promise<void> {
  await apiFetch<void>(`/requests/${requestId}/documents/${encodeURIComponent(docId)}`, {
    method: "DELETE",
  });
}

/** 사진 직접 업로드용 1회성 Presigned PUT URL 발급 요청 (`POST /api/v1/uploads/presign`) */
export async function presignPhotoUploadApi(
  payload: PresignPhotoPayload,
): Promise<PresignPhotoResponse> {
  return apiFetch<PresignPhotoResponse>("/uploads/presign", {
    method: "POST",
    body: payload,
  });
}

/** 브라우저가 `File.type`을 비워 보낸 경우(일부 OS/드래그앤드롭) 확장자로 이미지 MIME 타입을 추론 */
function inferImageContentType(file: File): string {
  if (file.type && file.type.startsWith("image/")) {
    return file.type;
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

/**
 * 캠퍼스·인물 참조 사진 2단계 업로드 헬퍼:
 * 1) 파일명 보안 정제(`sanitizeFileName`) 후 `/uploads/presign`으로 업로드 서명 URL 발급
 * 2) `uploadToPresignedUrl`로 스토리지(로컬/S3/MinIO)에 바이너리 직접 PUT 전송
 * 3) 요청 JSON에 저장할 `publicUrl` 및 `fileKey` 반환
 */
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

// ==========================================================================
// 4. AI 프롬프트 코치 인터뷰 & 3안 시안 생성/선택 (S03 Step 2~3)
// ==========================================================================

/**
 * AI 프롬프트 코치(Clarify) 질의 및 슬롯 완성도 평가 요청 (`POST /api/v1/requests/{requestId}/clarify`).
 * - 로컬 GPU LLM(Ollama exaone3.5) 추론 대기 시간을 고려해 110초 타임아웃을 부여합니다.
 */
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

/**
 * A/B/C 3가지 톤의 컷별 시안(스토리보드·한국어 내레이션·영문 영상 프롬프트) 생성 (`POST /api/v1/requests/{requestId}/proposals`).
 * - 3개 시안 × 다수 컷 JSON을 일괄 생성하므로 최대 180초 타임아웃을 허용합니다.
 */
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

/** S03 Step 3에서 사용자가 특정 시안의 컷별 대사·영문 프롬프트·참조 사진을 직접 수정 저장 (`PATCH /api/v1/requests/{requestId}/proposals/{proposalId}`) */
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

/** v6.0 Step 3 결제 전 $0 Pre-Flight 수험생·공모전 심사위원 스토리 사전 진단 (`POST /requests/{id}/proposals/{proposalId}/audit-appeal`) */
export async function auditProposalAppealApi(
  requestId: number,
  proposalId: string,
): Promise<ProposalAppealAuditResponse> {
  return apiFetch<ProposalAppealAuditResponse>(
    `/requests/${requestId}/proposals/${encodeURIComponent(proposalId)}/audit-appeal`,
    {
      method: "POST",
      timeoutMs: 65_000,
    },
  );
}

/** v6.0 Step 3 결제 전 $0 1클릭 대상급 스토리 자동 강화 (`POST /requests/{id}/proposals/{proposalId}/boost-story`) */
export async function boostProposalStoryApi(
  requestId: number,
  proposalId: string,
): Promise<ProposalStoryBoostResponse> {
  return apiFetch<ProposalStoryBoostResponse>(
    `/requests/${requestId}/proposals/${encodeURIComponent(proposalId)}/boost-story`,
    {
      method: "POST",
      timeoutMs: 95_000,
    },
  );
}

/**
 * 최종 시안 1개를 확정하고 비동기 5단계 영상 제작 파이프라인을 시작(큐 등록)합니다 (`POST /api/v1/requests/{requestId}/proposals/{proposalId}/select`).
 * - 선택 시점의 최종 화질(`720p`/`1080p`), 화면비율, BGM 프리셋을 함께 전달할 수 있습니다.
 */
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

// ==========================================================================
// 5. 파이프라인 진행 폴링 및 실패 단계 재시도 (S05)
// ==========================================================================

/** S05 진행 현황 화면에서 주기적으로 폴링하는 경량 5단계 상태·누적 비용 조회 (`GET /api/v1/requests/{id}/progress`) */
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

/** 생성 실패(`FAILED`)한 요청을 마지막 실패 단계부터 재시도 큐에 투입 (`POST /api/v1/requests/{id}/retry`) */
export async function retryFailedRequestApi(id: number): Promise<ContentRequestItem | void> {
  const item = await apiFetch<ContentRequestItem | void>(`/requests/${id}/retry`, {
    method: "POST",
  });
  return item ? normalizeRequestItem(item) : undefined;
}

// ==========================================================================
// 6. 검수실 — 자막 편집 · 승인/반려 · 부분 재생성 · 다운로드 (S06)
// ==========================================================================

/**
 * S06 검수실에서 수정한 자막 큐·자막 스타일·엔딩카드 여부를 저장하고 영상을 재합성합니다
 * (`PATCH /api/v1/requests/{id}/versions/{version}/subtitles`).
 * - `autoAlignTiming: true` 시 서버가 Whisper 음성 인식 정렬 + FFmpeg 자막 번인을 수행하므로
 *   210초의 긴 타임아웃을 설정합니다.
 */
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

/**
 * S06 검수실 $0 TVCF 모션그래픽·자막·SFX 즉시 재합성 (`POST /api/v1/requests/{id}/versions/{version}/recompose-motion`).
 * - Kling AI를 재호출하지 않고 클린 마스터(-raw.mp4) + 캐시된 RVM 인물 매트 위에서 모션/자막/효과음만 다시 합성합니다.
 */
export async function recomposeMotionApi(
  id: number,
  version: number,
  payload: RecomposeMotionPayload,
): Promise<ContentRequestItem | void> {
  const item = await apiFetch<ContentRequestItem | void>(
    `/requests/${id}/versions/${version}/recompose-motion`,
    {
      method: "POST",
      body: payload,
      timeoutMs: 240_000,
    },
  );
  return item ? normalizeRequestItem(item) : undefined;
}

/** v5.0 1클릭 학과 시리즈 복제("이 컨셉으로 다른 학과 버전 만들기") (`POST /api/v1/requests/{id}/clone-for-department`) */
export async function cloneRequestForDepartmentApi(
  id: number,
  payload: CloneDepartmentPayload,
): Promise<ContentRequestItem> {
  const item = await apiFetch<ContentRequestItem>(
    `/requests/${id}/clone-for-department`,
    {
      method: "POST",
      body: payload,
    },
  );
  return normalizeRequestItem(item);
}

/**
 * S06 검수실 $0 1클릭 멀티포맷 마스터 변환 (`POST /api/v1/requests/{id}/versions/{version}/export-aspect`).
 * - Kling 재결제 없이 16:9 ↔ 9:16 스마트 리프레임 + 대상 비율 Remotion/ASS 안전영역 마스터를 새 버전으로 즉시 생성합니다.
 */
export async function exportAspectRatioApi(
  id: number,
  version: number,
  payload: ExportAspectPayload,
): Promise<ContentRequestItem | void> {
  const item = await apiFetch<ContentRequestItem | void>(
    `/requests/${id}/versions/${version}/export-aspect`,
    {
      method: "POST",
      body: payload,
      timeoutMs: 240_000,
    },
  );
  return item ? normalizeRequestItem(item) : undefined;
}

/**
 * S06 검수실 $0 온디맨드 AI 음성(Whisper/scdet) + 화면(RTX 4090 qwen2.5vl:7b) 정밀 품질 검수 (`POST /api/v1/requests/{id}/versions/{version}/run-qa`).
 */
export async function runVersionQaApi(
  id: number,
  version: number,
): Promise<ContentRequestItem | void> {
  const item = await apiFetch<ContentRequestItem | void>(
    `/requests/${id}/versions/${version}/run-qa`,
    {
      method: "POST",
      timeoutMs: 180_000,
    },
  );
  return item ? normalizeRequestItem(item) : undefined;
}

/** 검수자 최종 승인(`APPROVED` → 배포 대기) 또는 반려(`REJECTED` → 수정 요청) 제출 (`POST /api/v1/requests/{id}/review`) */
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

/**
 * 검수실 부분 재생성 요청 (`POST /api/v1/requests/{id}/regenerate`).
 * - 전체를 처음부터 다시 만들지 않고 지정한 단계(`SCRIPT` | `TTS` | `CLIPS` | `SUBTITLE`) 또는
 *   특정 컷(`sceneNos`)만 재생성한 뒤 새 버전(`vN+1`)으로 재합성합니다(타임아웃 240초).
 */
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

/** 특정 버전 최종 MP4 파일의 서명된 다운로드 URL 발급 (`GET /api/v1/requests/{id}/versions/{version}/download`) */
export async function getVideoDownloadUrlApi(
  id: number,
  version: number,
): Promise<DownloadUrlResponse> {
  return apiFetch<DownloadUrlResponse>(`/requests/${id}/versions/${version}/download`, {
    method: "GET",
  });
}

// ==========================================================================
// 7. 입시 일정 기반 자동 생성 규칙 CRUD (S04 Tab 2 · /api/v1/triggers/*)
// ==========================================================================

/** 등록된 자동 영상 생성 규칙 목록 조회 (`GET /api/v1/triggers`) */
export async function listTriggersApi(): Promise<AutoTrigger[]> {
  const res = await apiFetch<ListApiResponse<AutoTrigger>>("/triggers", { method: "GET" });
  return unwrapListResponse(res);
}

/** 신규 자동 생성 규칙 등록 (`POST /api/v1/triggers`) */
export async function createTriggerApi(
  payload: Omit<AutoTrigger, "id" | "lastTriggeredAt">,
): Promise<AutoTrigger> {
  return apiFetch<AutoTrigger>("/triggers", {
    method: "POST",
    body: payload,
  });
}

/** 기존 자동 생성 규칙 수정 (`PUT /api/v1/triggers/{id}`) */
export async function updateTriggerApi(
  id: number,
  payload: Omit<AutoTrigger, "id" | "lastTriggeredAt">,
): Promise<AutoTrigger> {
  return apiFetch<AutoTrigger>(`/triggers/${id}`, {
    method: "PUT",
    body: payload,
  });
}

/** 자동 생성 규칙 활성/비활성 토글 (`PATCH /api/v1/triggers/{id}/toggle`) */
export async function toggleTriggerApi(id: number, active: boolean): Promise<AutoTrigger> {
  return apiFetch<AutoTrigger>(`/triggers/${id}/toggle`, {
    method: "PATCH",
    body: { active },
  });
}

/** 자동 생성 규칙 삭제 (`DELETE /api/v1/triggers/{id}`) */
export async function deleteTriggerApi(id: number): Promise<void> {
  await apiFetch<void>(`/triggers/${id}`, { method: "DELETE" });
}
