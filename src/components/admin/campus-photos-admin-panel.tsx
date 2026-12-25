"use client";

/**
 * [S08 관리자 설정 — 충남도립대학교 공식 사진함 (`www.cnsu.ac.kr`) 동기화 · 큐레이션 패널]
 */

import { CheckCircle2, Eye, EyeOff, RefreshCw, Sparkles } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  listCampusPhotosApi,
  patchCampusPhotoApi,
  syncCampusPhotosApi,
} from "@/lib/api/campus-photos";
import { resolveMediaUrl } from "@/lib/config";
import { cn } from "@/lib/utils/cn";
import type {
  CampusMediaAsset,
  CampusMediaDepartmentCount,
  CampusMediaSyncResult,
} from "@/types/domain";

export function CampusPhotosAdminPanel({ isMockMode }: { isMockMode: boolean }) {
  const [items, setItems] = useState<CampusMediaAsset[]>([]);
  const [deptCounts, setDeptCounts] = useState<CampusMediaDepartmentCount[]>([]);
  const [universityCount, setUniversityCount] = useState(0);
  const [departmentCount, setDepartmentCount] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [selectedDept, setSelectedDept] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);
  const loadAbortRef = useRef<AbortController | null>(null);
  const [togglingIds, setTogglingIds] = useState<Set<string>>(() => new Set());
  const [syncResult, setSyncResult] = useState<CampusMediaSyncResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAssets = useCallback(async () => {
    if (isMockMode) return;
    loadAbortRef.current?.abort();
    const ctrl = new AbortController();
    loadAbortRef.current = ctrl;
    setLoading(true);
    setError(null);
    try {
      const res = await listCampusPhotosApi(
        {
          scope: selectedDept ? "DEPARTMENT" : "ALL",
          deptSlug: selectedDept || undefined,
          includeInactive: true,
          limit: 200,
        },
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      setItems(res.items);
      setDeptCounts(res.departmentCounts);
      setUniversityCount(res.universityCount);
      setDepartmentCount(res.departmentCount);
      setLastSyncedAt(res.lastSyncedAt ?? null);
    } catch (e) {
      if (ctrl.signal.aborted) return;
      setError(e instanceof Error ? e.message : "공식 사진함 목록을 불러오지 못했습니다.");
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, [isMockMode, selectedDept]);

  useEffect(() => {
    void loadAssets();
    return () => loadAbortRef.current?.abort();
  }, [loadAssets]);

  const handleSync = async (scopes: ("UNIVERSITY" | "DEPARTMENT")[], deptSlug?: string) => {
    if (isMockMode || syncingRef.current || syncing) return;
    syncingRef.current = true;
    setSyncing(true);
    setError(null);
    setSyncResult(null);
    try {
      const res = await syncCampusPhotosApi({
        scopes,
        deptSlug: deptSlug || undefined,
        maxPostsPerDept: 8,
        maxGalleryPages: 4,
      });
      setSyncResult(res);
      await loadAssets();
    } catch (e) {
      setError(e instanceof Error ? e.message : "www.cnsu.ac.kr 동기화에 실패했습니다.");
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  };

  const handleToggleFlags = async (
    asset: CampusMediaAsset,
    patch: { cleanRecommended?: boolean; active?: boolean },
  ) => {
    if (togglingIds.has(asset.id)) return;
    setTogglingIds((prev) => new Set(prev).add(asset.id));
    try {
      const updated = await patchCampusPhotoApi(asset.id, patch);
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "사진 상태 변경에 실패했습니다.");
    } finally {
      setTogglingIds((prev) => {
        const next = new Set(prev);
        next.delete(asset.id);
        return next;
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="surface-panel p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#0F172A]">
              충남도립대학교 공식 사진함 (www.cnsu.ac.kr)
            </h2>
            <p className="mt-1 text-xs text-[#475569]">
              대학 공식 포토갤러리(DSLR 화보) · 캠퍼스맵 · 기숙사 · 14개 학과 앨범에서 공식 사진만 수집합니다. 타 대학(충남대 등) · 저화질 · 세로 포스터는 자동 차단됩니다.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[#475569]">
              <span>
                학교 전체 <strong className="text-[#0F172A]">{universityCount}장</strong>
              </span>
              <span>·</span>
              <span>
                14개 학과 <strong className="text-[#0F172A]">{departmentCount}장</strong>
              </span>
              {lastSyncedAt && (
                <>
                  <span>·</span>
                  <span>최근 동기화: {new Date(lastSyncedAt).toLocaleString("ko-KR")}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={syncing || isMockMode}
              onClick={() => void handleSync(["UNIVERSITY"])}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", syncing && "animate-spin")} />
              학교 전체 화보 동기화
            </button>
            <button
              type="button"
              disabled={syncing || isMockMode}
              onClick={() =>
                void handleSync(
                  selectedDept ? ["DEPARTMENT"] : ["UNIVERSITY", "DEPARTMENT"],
                  selectedDept || undefined,
                )
              }
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-3.5 text-xs font-semibold text-white hover:bg-[#0A2E5C] disabled:opacity-50"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", syncing && "animate-spin")} />
              {selectedDept ? "선택 학과만 동기화" : "전체(학교+14개 학과) 동기화"}
            </button>
          </div>
        </div>

        {syncResult && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
            <span>{syncResult.summary}</span>
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            {error}
          </div>
        )}

        {/* 14개 학과별 필터 칩 */}
        {deptCounts.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-1.5 border-t hairline pt-3">
            <button
              type="button"
              onClick={() => setSelectedDept("")}
              className={cn(
                "cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium",
                !selectedDept
                  ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                  : "border-slate-200 bg-white text-[#475569]",
              )}
            >
              전체 ({universityCount + departmentCount})
            </button>
            {deptCounts.map((d) => (
              <button
                key={d.slug}
                type="button"
                onClick={() => setSelectedDept(d.slug)}
                className={cn(
                  "cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium",
                  selectedDept === d.slug
                    ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                    : "border-slate-200 bg-white text-[#475569] hover:border-slate-300",
                )}
              >
                {d.name} ({d.count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 사진 큐레이션 그리드 */}
      <div className="surface-panel p-5">
        {loading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-44 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <p className="py-10 text-center text-xs text-[#475569]">
            등록된 공식 사진이 없습니다. 위 <strong>전체 동기화</strong> 버튼을 눌러 www.cnsu.ac.kr에서 최신 사진을 가져오세요.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((a) => (
              <div
                key={a.id}
                className={cn(
                  "overflow-hidden rounded-xl border bg-white transition",
                  a.active ? "border-slate-200" : "border-slate-200 opacity-55",
                )}
              >
                <div className="relative aspect-[16/10] bg-slate-100">
                  {(() => {
                    const safeSrc = resolveMediaUrl(a.thumbUrl || a.imageUrl) ?? resolveMediaUrl(a.imageUrl);
                    return safeSrc ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={safeSrc}
                        alt={a.title}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    ) : null;
                  })()}
                  <span className="absolute top-1.5 left-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {a.deptName} · {a.qualityScore}점
                  </span>
                </div>
                <div className="space-y-2 p-3">
                  <div className="line-clamp-1 text-xs font-bold text-[#0F172A]">{a.title}</div>
                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      disabled={togglingIds.has(a.id)}
                      onClick={() => void handleToggleFlags(a, { cleanRecommended: !a.cleanRecommended })}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold disabled:opacity-50",
                        a.cleanRecommended
                          ? "border-[#0F3D75] bg-[#EFF4FA] text-[#0F3D75]"
                          : "border-slate-200 text-[#475569]",
                      )}
                    >
                      <Sparkles className="h-3 w-3" />
                      {a.cleanRecommended ? "추천 ON" : "추천"}
                    </button>
                    <button
                      type="button"
                      disabled={togglingIds.has(a.id)}
                      onClick={() => void handleToggleFlags(a, { active: !a.active })}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-[#475569] hover:bg-slate-50 disabled:opacity-50"
                    >
                      {a.active ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                      {a.active ? "노출" : "숨김"}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
