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
  const req = requests.find((r) => String(r.id) === params.id);
  const [fetching, setFetching] = useState(!isMockMode && !req && Number.isFinite(numericId));

  useEffect(() => {
    if (isMockMode || req || !Number.isFinite(numericId)) return;
    let active = true;
    (async () => {
      await refreshRequest(numericId);
      if (active) setFetching(false);
    })();
    return () => {
      active = false;
    };
  }, [isMockMode, req, numericId, refreshRequest]);

  const stepParam = Number(searchParams.get("step"));
  const initialStep: 1 | 2 | 3 = stepParam === 3 ? 3 : stepParam === 2 ? 2 : 1;

  if (fetching) {
    return (
      <div className="mx-auto max-w-[1440px] space-y-4 px-6 py-8">
        <div className="h-12 animate-pulse rounded-xl bg-white/80" />
        <div className="h-80 animate-pulse rounded-xl bg-white/80" />
      </div>
    );
  }

  if (!req) {
    return (
      <div className="mx-auto max-w-md py-20 text-center text-sm">
        <div className="font-bold">요청을 찾을 수 없어요.</div>
        <Link
          href="/requests"
          className="mt-3 inline-block text-sm font-semibold text-[#0F3D75] underline"
        >
          목록으로 돌아가기
        </Link>
      </div>
    );
  }

  return <RequestStudio existing={req} initialStep={initialStep} />;
}

export default function EditRequestPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1440px] space-y-4 px-6 py-8">
          <div className="h-12 animate-pulse rounded-xl bg-white/80" />
          <div className="h-80 animate-pulse rounded-xl bg-white/80" />
        </div>
      }
    >
      <EditRequestContent />
    </Suspense>
  );
}
