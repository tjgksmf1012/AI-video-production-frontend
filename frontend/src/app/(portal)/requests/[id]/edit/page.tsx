"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { RequestStudio } from "@/components/requests/request-studio";
import { useAppStore } from "@/lib/mock-store";

function EditRequestContent() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const { requests } = useAppStore();

  const req = requests.find((r) => String(r.id) === params.id);
  const stepParam = Number(searchParams.get("step"));
  const initialStep: 1 | 2 | 3 = stepParam === 3 ? 3 : stepParam === 2 ? 2 : 1;

  if (!req) {
    return (
      <div className="mx-auto max-w-md py-20 text-center text-sm">
        <div className="font-bold">요청을 찾을 수 없어요.</div>
        <Link href="/requests" className="mt-3 inline-block text-xs font-semibold text-[#0F3D75] underline">
          목록으로 돌아가기
        </Link>
      </div>
    );
  }

  return <RequestStudio existing={req} initialStep={initialStep} />;
}

export default function EditRequestPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-[#525866]">불러오는 중…</div>}>
      <EditRequestContent />
    </Suspense>
  );
}
