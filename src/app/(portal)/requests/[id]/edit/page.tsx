"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { RequestStudio } from "@/components/requests/request-studio";
import { useAppStore } from "@/lib/mock-store";

function EditRequestContent() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const { requests, isMockMode, refreshRequest } = useAppStore();

  const numericId = Number(params.id);
  const isValidId = Number.isInteger(numericId) && numericId > 0;
  const req = requests.find((r) => String(r.id) === params.id);
  // 실서버 모드에서는 캐시된 구버전으로 RequestStudio가 먼저 마운트되지 않도록 최신 조회 완료 후 마운트
  const [fetchedId, setFetchedId] = useState<number | null>(null);
  const fetching = !isMockMode && isValidId && fetchedId !== numericId;

  // 실서버 모드에서는 캐시된 항목이 있어도 최신 반려 사유·버전 동기화를 위해 요청 ID 전환 시 항상 조회
  useEffect(() => {
    if (isMockMode || !isValidId) return;
    const controller = new AbortController();
    let active = true;
    (async () => {
      await refreshRequest(numericId, controller.signal);
      if (active) setFetchedId(numericId);
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [isMockMode, isValidId, numericId, refreshRequest]);

  const stepParam = Number(searchParams.get("step"));
  const hasProposals = Array.isArray(req?.proposals) && req.proposals.length > 0;
  const initialStep: 1 | 2 | 3 =
    stepParam === 3 && hasProposals ? 3 : stepParam === 2 ? 2 : 1;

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

  if (!req) {
    return (
      <div className="mx-auto max-w-md px-6 py-20 text-center text-sm">
        <h1 className="text-lg font-bold text-[#0F172A]">요청을 찾을 수 없습니다</h1>
        <p className="mt-2 text-sm text-[#475569]">
          삭제되었거나 존재하지 않는 영상 요청입니다.
        </p>
        <Link
          href="/requests"
          className="mt-4 inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 text-sm font-semibold text-white hover:bg-[#0A2E5C]"
        >
          목록으로 돌아가기
        </Link>
      </div>
    );
  }

  return <RequestStudio key={req.id} existing={req} initialStep={initialStep} />;
}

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
