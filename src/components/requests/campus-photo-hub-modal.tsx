"use client";

/**
 * [충남도립대학교 공식 사진함 v2 모달 (`CampusPhotoHubModal`)]
 * - 역할: `www.cnsu.ac.kr` 공식 포토갤러리(DSLR 화보) · 캠퍼스맵 · 기숙사 · 14개 학과 앨범에서
 *   수집·검증된 실제 사진만 `[전체 보기] | [학교 전체] | [학과별 보기]` 탭으로 탐색·다중 첨부합니다.
 * - 가짜 AI 샘플 건물은 전면 제거하고, 공식 실사 + 추천(현수막/잡동사니 없음) 배지를 제공합니다.
 */

import { Check, ExternalLink, ImageIcon, Search, Sparkles, Wand2, X, ZoomIn } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { getRecommendedCampusPhotosApi, listCampusPhotosApi } from "@/lib/api/campus-photos";
import { resolveMediaUrl } from "@/lib/config";
import { cn } from "@/lib/utils/cn";
import {
  CAMPUS_PHOTO_LIBRARY,
  getPhotoSceneTagLabel,
  type CampusMediaAsset,
  type CampusMediaDepartmentCount,
  type RequestPhoto,
} from "@/types/domain";

interface CampusPhotoHubModalProps {
  open: boolean;
  onClose: () => void;
  activeDept: string;
  selectedPhotos: RequestPhoto[];
  maxPhotos?: number;
  isMockMode?: boolean;
  onTogglePhoto: (asset: CampusMediaAsset) => void;
  onAutoPickRecommended?: (assets: CampusMediaAsset[], notice?: string) => void;
}

const FALLBACK_OFFICIAL_ASSETS: CampusMediaAsset[] = CAMPUS_PHOTO_LIBRARY.filter(
  (p) => p.official,
).map((p) => ({
  id: p.id,
  scope: p.sceneTag === "CLASSROOM_LAB" ? "DEPARTMENT" : "UNIVERSITY",
  deptSlug: p.sceneTag === "CLASSROOM_LAB" ? "computer" : null,
  deptName: p.sceneTag === "CLASSROOM_LAB" ? "컴퓨터공학과" : "학교 전체",
  title: p.name.replace(/\.jpg$/i, ""),
  description: p.description,
  sceneTag: p.sceneTag,
  imageUrl: p.imageUrl,
  thumbUrl: p.imageUrl,
  width: 1920,
  height: 1080,
  qualityScore: 95,
  cleanRecommended: true,
  hasBannerText: false,
  sourceType: "OFFICIAL_DSLR",
  active: true,
}));

export function CampusPhotoHubModal({
  open,
  onClose,
  activeDept,
  selectedPhotos,
  maxPhotos = 6,
  isMockMode = false,
  onTogglePhoto,
  onAutoPickRecommended,
}: CampusPhotoHubModalProps) {
  const isSpecificDept = Boolean(
    activeDept &&
      activeDept.trim() &&
      activeDept !== "충남도립대학교" &&
      activeDept !== "전체" &&
      activeDept !== "학교 전체",
  );
  const [scope, setScope] = useState<"ALL" | "UNIVERSITY" | "DEPARTMENT">(
    isSpecificDept ? "DEPARTMENT" : "ALL",
  );
  const [deptSlug, setDeptSlug] = useState<string>("");
  const [recommendedOnly, setRecommendedOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [autoPicking, setAutoPicking] = useState(false);
  const [autoPickError, setAutoPickError] = useState<string | null>(null);
  const [items, setItems] = useState<CampusMediaAsset[]>(FALLBACK_OFFICIAL_ASSETS);
  const [universityCount, setUniversityCount] = useState(2);
  const [departmentCount, setDepartmentCount] = useState(2);
  const [deptCounts, setDeptCounts] = useState<CampusMediaDepartmentCount[]>([]);
  const [previewAsset, setPreviewAsset] = useState<CampusMediaAsset | null>(null);
  const prevOpenRef = useRef(false);
  const autoPreselectedDeptRef = useRef(false);

  // 모달 검색 280ms 디바운스 (키 입력마다 과도한 API 호출 차단)
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 280);
    return () => window.clearTimeout(timer);
  }, [search]);

  // Escape 키 닫기 및 배경 스크롤 잠금
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (previewAsset) setPreviewAsset(null);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, previewAsset, onClose]);

  // 모달이 열릴 때 특정 학과가 선택되어 있으면 바로 '학과별 보기' + 해당 학과로 자동 진입 (6~9클릭 -> 1클릭!)
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      autoPreselectedDeptRef.current = false;
      setAutoPickError(null);
      if (isSpecificDept) {
        setScope("DEPARTMENT");
        setDeptSlug("");
      } else {
        setScope("ALL");
        setDeptSlug("");
      }
      setSearch("");
      setDebouncedSearch("");
    }
    prevOpenRef.current = open;
  }, [open, isSpecificDept]);

  const handleQuickRecommended = async () => {
    if (autoPicking) return;
    setAutoPicking(true);
    setAutoPickError(null);
    try {
      const res = await getRecommendedCampusPhotosApi(activeDept || "충남도립대학교", Math.min(4, maxPhotos));
      if (onAutoPickRecommended) {
        onAutoPickRecommended(res.items, res.notice);
      } else {
        for (const asset of res.items) {
          if (!selectedPhotos.some((p) => p.imageUrl === asset.imageUrl)) {
            onTogglePhoto(asset);
          }
        }
      }
      onClose();
    } catch {
      setAutoPickError("추천 화보 자동 담기에 실패했습니다. 아래 목록에서 직접 선택해 주세요.");
    } finally {
      setAutoPicking(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    if (isMockMode) {
      const qLower = debouncedSearch.toLowerCase();
      const filtered = FALLBACK_OFFICIAL_ASSETS.filter((a) => {
        if (scope !== "ALL" && a.scope !== scope) return false;
        if (recommendedOnly && !a.cleanRecommended) return false;
        if (
          qLower &&
          !`${a.title} ${a.description} ${a.deptName}`.toLowerCase().includes(qLower)
        ) {
          return false;
        }
        return true;
      });
      setItems(filtered);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    listCampusPhotosApi(
      {
        scope,
        deptSlug: scope === "DEPARTMENT" && deptSlug ? deptSlug : undefined,
        recommendedOnly,
        q: debouncedSearch || undefined,
        limit: 200,
      },
      controller.signal,
    )
      .then((res) => {
        setItems(res.items.length > 0 || debouncedSearch || deptSlug ? res.items : FALLBACK_OFFICIAL_ASSETS);
        setUniversityCount(res.universityCount);
        setDepartmentCount(res.departmentCount);
        setDeptCounts(res.departmentCounts ?? []);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setItems(FALLBACK_OFFICIAL_ASSETS);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, scope, deptSlug, recommendedOnly, debouncedSearch, isMockMode]);

  // 구 학과명 별칭 포함 매칭 헬퍼 (스마트농업학과→스마트농생명학과, 스마트기술융합학과→첨단기술융합학부)
  const matchDeptByActiveName = useMemo(() => {
    const canonical =
      activeDept === "스마트농업학과" || activeDept === "스마트팜학과"
        ? "스마트농생명학과"
        : activeDept === "스마트기술융합학과"
          ? "첨단기술융합학부"
          : activeDept;
    return deptCounts.find((d) => d.name === canonical && d.count > 0);
  }, [deptCounts, activeDept]);

  // 학과별 탭 최초 진입 1회만 현재 학과 슬러그 자동 선택 (이후 사용자가 '14개 학과 전체'를 누르면 되돌아가지 않도록 Ref 가드)
  useEffect(() => {
    if (!open || scope !== "DEPARTMENT" || autoPreselectedDeptRef.current || deptCounts.length === 0) return;
    autoPreselectedDeptRef.current = true;
    if (matchDeptByActiveName) {
      setDeptSlug(matchDeptByActiveName.slug);
    }
  }, [open, scope, deptCounts, matchDeptByActiveName]);

  const selectedUrls = useMemo(
    () => new Set(selectedPhotos.map((p) => p.imageUrl).filter(Boolean)),
    [selectedPhotos],
  );

  if (!open) return null;

  const totalCount = universityCount + departmentCount;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="충남도립대학교 공식 사진함"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 상단 헤더 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b hairline px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-[#0F172A]">충남도립대학교 공식 사진함</h2>
              <span className="rounded-full bg-[#EFF4FA] px-2.5 py-0.5 text-[0.75rem] font-semibold text-[#0F3D75]">
                cnsu.ac.kr 실사 전용
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#475569]">
              대학 공식 포토갤러리·캠퍼스맵·14개 학과 앨범에서 동기화된 실제 사진만 제공합니다. ({selectedPhotos.length}/{maxPhotos}장 선택)
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!isMockMode && (
              <button
                type="button"
                disabled={autoPicking}
                onClick={() => void handleQuickRecommended()}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F3D75] px-3 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#0A2E5C] disabled:opacity-60"
              >
                <Wand2 className="h-3.5 w-3.5" />
                {autoPicking
                  ? "추천 화보 담는 중..."
                  : `${isSpecificDept ? activeDept : "캠퍼스"} 추천 4장 바로 담기`}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="닫기"
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[#475569] hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 3단 범위 탭 + 검색 + 깨끗한 사진 추천 필터 */}
        <div className="space-y-3 border-b hairline bg-[#F8FAFC] px-6 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              {(
                [
                  { id: "ALL", label: `전체 보기 (${totalCount})` },
                  { id: "UNIVERSITY", label: `학교 전체 (${universityCount})` },
                  { id: "DEPARTMENT", label: `학과별 보기 (${departmentCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    if (tab.id === "DEPARTMENT") {
                      setDeptSlug(matchDeptByActiveName ? matchDeptByActiveName.slug : "");
                    } else {
                      setDeptSlug("");
                    }
                    setScope(tab.id);
                  }}
                  className={cn(
                    "cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold transition",
                    scope === tab.id
                      ? "bg-[#0F3D75] text-white shadow-2xs"
                      : "text-[#475569] hover:text-[#0F172A]",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="학과·건물·실습실 검색..."
                  className="h-8 w-48 rounded-lg border border-slate-200 bg-white pr-2.5 pl-8 text-xs text-[#0F172A] focus:border-[#0F3D75] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setRecommendedOnly((v) => !v)}
                className={cn(
                  "inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition",
                  recommendedOnly
                    ? "border-[#0F3D75] bg-[#EFF4FA] text-[#0F3D75]"
                    : "border-slate-200 bg-white text-[#475569] hover:bg-slate-50",
                )}
              >
                <Sparkles className="h-3.5 w-3.5" />
                깨끗한 추천만
              </button>
            </div>
          </div>

          {/* 학과별 보기 선택 시 14개 학과 칩 표시 */}
          {scope === "DEPARTMENT" && deptCounts.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => setDeptSlug("")}
                className={cn(
                  "cursor-pointer rounded-full border px-2.5 py-1 text-[0.75rem] font-medium transition",
                  !deptSlug
                    ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                    : "border-slate-200 bg-white text-[#475569] hover:border-slate-300",
                )}
              >
                14개 학과 전체
              </button>
              {deptCounts.map((d) => (
                <button
                  key={d.slug}
                  type="button"
                  onClick={() => setDeptSlug(d.slug)}
                  className={cn(
                    "cursor-pointer rounded-full border px-2.5 py-1 text-[0.75rem] font-medium transition",
                    deptSlug === d.slug
                      ? "border-[#0F3D75] bg-[#0F3D75] text-white"
                      : d.name === activeDept
                        ? "border-[#0F3D75]/40 bg-[#EFF4FA] text-[#0F3D75]"
                        : "border-slate-200 bg-white text-[#475569] hover:border-slate-300",
                  )}
                >
                  {d.name} <span className="opacity-75">({d.count})</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 사진 그리드 본문 */}
        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="h-52 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-14 text-center">
              <ImageIcon className="h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm font-semibold text-[#0F172A]">
                조건에 맞는 공식 사진이 아직 없습니다.
              </p>
              <p className="mt-1 text-xs text-[#475569]">
                관리자 설정 &gt; 공식 사진함 관리에서 www.cnsu.ac.kr 최신 동기화를 실행하면 14개 학과 앨범과 캠퍼스 화보가 자동으로 채워집니다.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {autoPickError && (
                <div className="col-span-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  {autoPickError}
                </div>
              )}
              {items.map((asset) => {
                const isSelected = selectedUrls.has(asset.imageUrl);
                const disabledAdd = !isSelected && selectedPhotos.length >= maxPhotos;
                const imgSrc =
                  resolveMediaUrl(asset.thumbUrl || asset.imageUrl) ?? resolveMediaUrl(asset.imageUrl);
                return (
                  <div
                    key={asset.id}
                    className={cn(
                      "group relative flex flex-col overflow-hidden rounded-xl border bg-white transition",
                      isSelected
                        ? "border-[#0F3D75] ring-2 ring-[#0F3D75]/20"
                        : "border-slate-200 hover:border-slate-300 hover:shadow-sm",
                    )}
                  >
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100">
                      {imgSrc ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={imgSrc}
                          alt={asset.title}
                          loading="lazy"
                          className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-slate-300">
                          <ImageIcon className="h-7 w-7" />
                        </div>
                      )}
                      <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                        {asset.sourceType === "OFFICIAL_DSLR" || asset.sourceType === "DRONE_SEED" ? (
                          <span className="rounded bg-[#157347]/90 px-1.5 py-0.5 text-[0.6875rem] font-bold text-white">
                            공식 화보
                          </span>
                        ) : (
                          <span className="rounded bg-[#0F3D75]/85 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-white">
                            {asset.deptName}
                          </span>
                        )}
                        {asset.cleanRecommended && (
                          <span className="rounded bg-white/90 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-[#0F3D75]">
                            추천
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setPreviewAsset(asset)}
                        aria-label={`${asset.title} 크게 보기`}
                        className="absolute right-2 bottom-2 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-black/55 text-white opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 hover:bg-black/75"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-3">
                      <div>
                        <div className="line-clamp-1 text-xs font-bold text-[#0F172A]">{asset.title}</div>
                        <p className="mt-1 line-clamp-2 text-[0.75rem] leading-snug text-[#475569]">
                          {asset.description}
                        </p>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-2 border-t hairline pt-2.5">
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[0.6875rem] font-medium text-[#475569]">
                          {getPhotoSceneTagLabel(asset.sceneTag)}
                        </span>
                        <button
                          type="button"
                          disabled={disabledAdd}
                          onClick={() => onTogglePhoto(asset)}
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40",
                            isSelected
                              ? "bg-[#0F3D75] text-white"
                              : "border border-slate-200 bg-white text-[#0F3D75] hover:bg-[#EFF4FA]",
                          )}
                        >
                          {isSelected ? (
                            <>
                              <Check className="h-3.5 w-3.5" /> 선택됨
                            </>
                          ) : (
                            "+ 선택"
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 하단 푸터 */}
        <div className="flex items-center justify-between border-t hairline bg-[#F8FAFC] px-6 py-3">
          <span className="text-xs text-[#475569]">
            출처: 충남도립대학교 공식 홈페이지(www.cnsu.ac.kr) · 타 대학 이미지 자동 차단 적용
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 cursor-pointer items-center rounded-lg bg-[#0F3D75] px-4 text-xs font-semibold text-white hover:bg-[#0A2E5C]"
          >
            선택 완료 ({selectedPhotos.length}/{maxPhotos})
          </button>
        </div>
      </div>

      {/* 원본 확대 라이트박스 */}
      {previewAsset && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/80 p-6"
          onClick={() => setPreviewAsset(null)}
        >
          <div className="max-w-4xl space-y-3" onClick={(e) => e.stopPropagation()}>
            {resolveMediaUrl(previewAsset.imageUrl) ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={resolveMediaUrl(previewAsset.imageUrl) ?? undefined}
                alt={previewAsset.title}
                className="max-h-[75vh] w-auto rounded-xl object-contain shadow-2xl"
              />
            ) : null}
            <div className="flex items-center justify-between rounded-xl bg-slate-900/90 px-4 py-3 text-white">
              <div>
                <div className="text-sm font-bold">{previewAsset.title}</div>
                <div className="text-xs text-slate-300">
                  {previewAsset.deptName} · {previewAsset.width}×{previewAsset.height}px
                </div>
              </div>
              <div className="flex items-center gap-2">
                {previewAsset.sourcePageUrl &&
                  previewAsset.sourcePageUrl.startsWith("https://www.cnsu.ac.kr/") && (
                    <a
                      href={previewAsset.sourcePageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
                    >
                      원본 보기 <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                <button
                  type="button"
                  onClick={() => setPreviewAsset(null)}
                  className="cursor-pointer rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold hover:bg-white/25"
                >
                  닫기
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
