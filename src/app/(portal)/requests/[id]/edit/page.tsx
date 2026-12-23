"use client";

/**
 * S03 영상 요청 수정 스튜디오 진입 화면(`/requests/[id]/edit`).
 *
 * - 연결 흐름: S04 제작 현황(`/requests`) 또는 S05 진행 현황(`/requests/[id]/progress`)에서
 *   임시저장(DRAFT), 시안 선택 대기(PROPOSAL_READY), 검수 반려(REJECTED) 상태의 요청을
 *   편집할 때 진입하며, 최신 단건 데이터를 확보한 뒤 `RequestStudio`로 위임한다.
 * - URL 쿼리 파라미터:
 *   - `?step=1|2|3`: 초기 스튜디오 단계 지정. 단, `step=3`은 생성된 AI 시안(`proposals`)이
 *     실제로 존재할 때만 허용해 빈 시안 화면으로의 오진입을 방지한다.
 * - 역할 및 보안 규칙:
 *   - 실서버 모드에서는 스토어 캐시의 구버전 데이터로 폼이 먼저 열리지 않도록 매 진입 시
 *     최신 단건 조회 완료 후에 `RequestStudio`를 마운트한다(반려 사유·버전·권한 동기화).
 *   - 타인 요청 접근 시 서버 403 응답을 감지해 전용 권한 안내 화면을 표시한다.
 *   - 타 탭 계정 전환·세션 만료 후 재로그인 복구 시에도 자동으로 재조회 시퀀스를 증가시킨다.
 */
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { RequestStudio } from "@/components/requests/request-studio";
import { ApiError } from "@/lib/api/client";
import { PORTAL_META } from "@/lib/config";
import { useAppActions, useAuthPolicy, useRequestsStore } from "@/lib/mock-store";

// ==========================================================================
// 1. 단건 요청 검증 · 실서버 최신 동기화 게이트(EditRequestContent)
// ==========================================================================

/**
 * 경로 파라미터(`[id]`) 검증, 실서버 단건 재조회, 오류 상태 분기를 담당한 뒤
 * 검증이 끝난 요청을 `RequestStudio`에 전달하는 내부 컴포넌트.
 */
function EditRequestContent() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const { currentUser, isMockMode, sessionExpired } = useAuthPolicy();
  const { requests } = useRequestsStore();
  const { refreshRequest } = useAppActions();

  // 양의 정수 형태의 안전한 요청 ID만 허용해 잘못된 URL 경로의 불필요한 API 호출을 차단
  const rawId = (params.id ?? "").trim();
  const numericId = /^[1-9]\d*$/.test(rawId) ? Number(rawId) : Number.NaN;
  const isValidId = Number.isSafeInteger(numericId) && numericId > 0;
  const req = isValidId ? requests.find((r) => r.id === numericId) : undefined;
  const currentUserId = currentUser?.id ?? null;
  const [reloadSeq, setReloadSeq] = useState(0);
  const [prevId, setPrevId] = useState(numericId);
  const [prevUserId, setPrevUserId] = useState(currentUserId);
  const [prevSessionExpired, setPrevSessionExpired] = useState(sessionExpired);
  const [fetchState, setFetchState] = useState<{
    id: number | null;
    seq: number;
    status: "idle" | "ok" | "forbidden" | "not_found" | "network";
    message?: string;
  }>({ id: null, seq: 0, status: "idle" });
  // 현재 렌더의 ID·재조회 시퀀스와 일치하는 응답만 유효한 상태로 판정해 race condition 방지
  const isCurrentFetch = fetchState.id === numericId && fetchState.seq === reloadSeq;
  // 실서버 모드에서는 캐시된 구버전으로 RequestStudio가 먼저 마운트되지 않도록 최신 조회 완료 후 마운트
  const fetching = !isMockMode && isValidId && !isCurrentFetch;
  const isForbidden = isCurrentFetch && fetchState.status === "forbidden";
  const isNotFound = isCurrentFetch && fetchState.status === "not_found";
  const isNetworkError = isCurrentFetch && fetchState.status === "network";

  // 요청 ID 전환, 타 탭 계정 전환, 또는 세션 만료 재로그인 복구 시 렌더 단계에서 즉시 재조회 시퀀스 증가 (v2.29)
  if (!Object.is(prevId, numericId)) {
    setPrevId(numericId);
    setReloadSeq((prev) => prev + 1);
  }
  if (prevUserId !== currentUserId) {
    setPrevUserId(currentUserId);
    if (currentUserId !== null) {
      setReloadSeq((prev) => prev + 1);
    }
  }
  if (prevSessionExpired !== sessionExpired) {
    setPrevSessionExpired(sessionExpired);
    if (prevSessionExpired && !sessionExpired) {
      setReloadSeq((prev) => prev + 1);
    }
  }

  // 실서버 모드에서는 캐시된 항목이 있어도 최신 반려 사유·권한·버전 동기화를 위해 요청 ID 전환 시 항상 조회
  useEffect(() => {
    if (isMockMode || !isValidId) return;
    const controller = new AbortController();
    let active = true;
    (async () => {
      try {
        const loaded = await refreshRequest(numericId, controller.signal, { throwOnError: true });
        if (!active || controller.signal.aborted) return;
        if (loaded) {
          setFetchState({ id: numericId, seq: reloadSeq, status: "ok" });
        } else {
          setFetchState({
            id: numericId,
            seq: reloadSeq,
            status: "network",
            message: "세션이 변경되었거나 최신 요청 정보를 확인하지 못했습니다. 다시 시도해 주세요.",
          });
        }
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 403) {
          setFetchState({ id: numericId, seq: reloadSeq, status: "forbidden" });
        } else if (err instanceof ApiError && err.status === 404) {
          setFetchState({ id: numericId, seq: reloadSeq, status: "not_found" });
        } else {
          setFetchState({
            id: numericId,
            seq: reloadSeq,
            status: "network",
            message:
              err instanceof Error && err.message
                ? err.message
                : "일시적인 연결 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
          });
        }
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [isMockMode, isValidId, numericId, reloadSeq, refreshRequest]);

  // ?step=3 직행은 AI 시안이 실제로 존재할 때만 허용하고, 그 외에는 2단계 또는 1단계로 안전 보정
  const stepParam = Number(searchParams.get("step"));
  const hasProposals = Array.isArray(req?.proposals) && req.proposals.length > 0;
  const initialStep: 1 | 2 | 3 =
    stepParam === 3 && hasProposals ? 3 : stepParam === 2 ? 2 : 1;

  // ==========================================================================
  // 2. 로딩 · 오류(403/네트워크/404) 분기 및 스튜디오 마운트
  // ==========================================================================

  if (fetching) {
    return (
      <div
        role="status"
        aria-busy="true"
        className="mx-auto max-w-[1440px] space-y-4 px-6 py-8"
      >
        <span className="sr-only">요청 정보를 불러오는 중입니다.</span>
        <div className="h-12 animate-pulse rounded-xl bg-white/80" />
        <div className="h-80 animate-pulse rounded-xl bg-white/80" />
      </div>
    );
  }

  if (isForbidden) {
    return (
      <div className="mx-auto max-w-md px-6 py-16">
        <div className="surface-panel space-y-4 p-8 text-center">
          <h1 className="text-lg font-bold text-[#0F172A]">열람·수정 권한이 없는 요청입니다</h1>
          <p className="text-sm leading-relaxed text-[#475569]">
            본인이 작성한 영상 요청만 편집할 수 있습니다.
            <br />
            권한이 필요한 경우 충남도립대학교 관리자({PORTAL_META.phone})에 문의해 주세요.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Link
              href="/requests"
              className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
            >
              내 요청 목록으로
            </Link>
            <Link
              href="/"
              className="inline-flex h-10 items-center rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#334155] hover:bg-[#F8FAFC]"
            >
              홈으로
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (isNetworkError) {
    return (
      <div className="mx-auto max-w-md px-6 py-16">
        <div role="alert" className="surface-panel space-y-4 p-8 text-center">
          <h1 className="text-lg font-bold text-[#0F172A]">요청 정보를 불러오지 못했습니다</h1>
          <p className="text-sm leading-relaxed text-[#475569]">
            {fetchState.message ?? "일시적인 연결 오류가 발생했습니다. 잠시 후 다시 시도해 주세요."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setReloadSeq((prev) => prev + 1)}
              className="inline-flex h-10 cursor-pointer items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
            >
              다시 시도
            </button>
            <Link
              href="/requests"
              className="inline-flex h-10 items-center rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#334155] hover:bg-[#F8FAFC]"
            >
              목록으로 이동
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (isNotFound || !req) {
    return (
      <div className="mx-auto max-w-md px-6 py-16">
        <div className="surface-panel space-y-4 p-8 text-center">
          <h1 className="text-lg font-bold text-[#0F172A]">요청을 찾을 수 없습니다</h1>
          <p className="text-sm text-[#475569]">
            삭제되었거나 존재하지 않는 영상 요청입니다.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Link
              href="/requests"
              className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
            >
              목록으로 돌아가기
            </Link>
            <Link
              href="/"
              className="inline-flex h-10 items-center rounded-lg border hairline-strong bg-white px-4 text-sm font-semibold text-[#334155] hover:bg-[#F8FAFC]"
            >
              홈으로
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // key에 요청 ID를 바인딩해 다른 요청으로 이동 시 스튜디오 내부 입력 상태를 완전히 초기화
  return <RequestStudio key={req.id} existing={req} initialStep={initialStep} />;
}

// ==========================================================================
// 3. 페이지 엔트리(Suspense 래퍼)
// ==========================================================================

/**
 * `useSearchParams()` 사용을 위해 `Suspense` 경계로 감싼 S03 요청 수정 페이지 엔트리.
 */
export default function EditRequestPage() {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          aria-busy="true"
          className="mx-auto max-w-[1440px] space-y-4 px-6 py-8"
        >
          <span className="sr-only">화면을 불러오는 중입니다.</span>
          <div className="h-12 animate-pulse rounded-xl bg-white/80" />
          <div className="h-80 animate-pulse rounded-xl bg-white/80" />
        </div>
      }
    >
      <EditRequestContent />
    </Suspense>
  );
}
