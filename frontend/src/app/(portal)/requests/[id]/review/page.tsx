"use client";

import { ChevronDown, ChevronRight, Pause, Play, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { StatusBadge } from "@/components/requests/status-badge";
import { InfoTip } from "@/components/ui/info-tip";
import { useAppStore } from "@/lib/mock-store";
import {
  REJECT_REASONS,
  type ContentRequestItem,
  type RejectReasonCode,
  type SubtitleCue,
} from "@/types/domain";

export default function RequestReviewPage() {
  const params = useParams<{ id: string }>();
  const { requests } = useAppStore();
  const req = requests.find((r) => String(r.id) === params.id);

  if (!req) {
    return (
      <div className="surface-panel p-10 text-center text-sm">
        <div className="font-bold">영상을 찾을 수 없어요.</div>
        <Link href="/requests" className="mt-3 inline-block text-xs font-semibold text-[#0F3D75] underline">
          목록으로
        </Link>
      </div>
    );
  }

  return <ReviewWorkspace key={req.id} req={req} />;
}

function ReviewWorkspace({ req }: { req: ContentRequestItem }) {
  const router = useRouter();
  const {
    currentUser,
    policy,
    updateSubtitlesLightweight,
    submitReview,
    requestPartialRegen,
    showToast,
  } = useAppStore();

  const [version, setVersion] = useState<1 | 2>(req.currentVersion >= 2 ? 2 : 1);
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [editedCues, setEditedCues] = useState<SubtitleCue[]>(req.cuesV2);
  const [cuesDirty, setCuesDirty] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);

  const [comment, setComment] = useState("");
  const [reasonCode, setReasonCode] = useState<RejectReasonCode | "">("");
  const [regenOpen, setRegenOpen] = useState(false);
  const [rejectConfirm, setRejectConfirm] = useState(false);

  const totalSec = req.durationSec;

  // Simulated playback timer
  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => {
      setCurrentSec((sec) => {
        if (sec + 0.25 >= totalSec) {
          setPlaying(false);
          return 0;
        }
        return +(sec + 0.25).toFixed(2);
      });
    }, 250);
    return () => window.clearInterval(t);
  }, [playing, totalSec]);

  // Keyboard shortcuts: Space (play/pause), Left/Right (2s seek)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setCurrentSec((sec) => Math.max(0, Math.min(totalSec, +(sec - 2).toFixed(1))));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setCurrentSec((sec) => Math.max(0, Math.min(totalSec, +(sec + 2).toFixed(1))));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [totalSec]);

  const canReview =
    (currentUser?.role === "REVIEWER" || currentUser?.role === "ADMIN") &&
    req.status === "REVIEW_PENDING";

  const activeCues = version === 1 && req.currentVersion >= 2 ? req.cuesV1 : editedCues;
  const activeCueIdx = Math.max(
    0,
    activeCues.findIndex((c) => currentSec >= c.startSec && currentSec < c.endSec),
  );
  const activeCue = activeCues[activeCueIdx] ?? activeCues[0];
  const remainingBudget = Math.max(0, policy.costLimitUsd - req.totalCostUsd);

  const handleApprove = () => {
    submitReview(req.id, "APPROVED", undefined, comment);
    router.push("/publications");
  };

  const handleReject = () => {
    if (!reasonCode) {
      showToast("반려 사유를 선택해 주세요.");
      return;
    }
    submitReview(req.id, "REJECTED", reasonCode, comment);
    setRejectConfirm(false);
    router.push("/requests");
  };

  const handleRegen = (target: "SCRIPT" | "TTS" | "CLIPS" | "SUBTITLE") => {
    requestPartialRegen(req.id, target, comment);
    setRegenOpen(false);
    router.push(`/requests/${req.id}/progress`);
  };

  return (
    <div className="space-y-6">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-[#111418]">{req.title}</h1>
          <StatusBadge status={req.status} />
          {req.currentVersion >= 2 && (
            <div className="inline-flex rounded-lg bg-[#ECEBE5] p-1 text-[13px]">
              <button
                type="button"
                onClick={() => setVersion(1)}
                className={`cursor-pointer rounded-md px-2.5 py-0.5 font-semibold ${
                  version === 1 ? "bg-white text-[#111418] shadow-xs" : "text-[#525965]"
                }`}
              >
                v1
              </button>
              <button
                type="button"
                onClick={() => setVersion(2)}
                className={`cursor-pointer rounded-md px-2.5 py-0.5 font-semibold ${
                  version === 2 ? "bg-white text-[#111418] shadow-xs" : "text-[#525965]"
                }`}
              >
                v2 (현재)
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 text-sm">
          <span className="tnum text-[#525965]">
            비용 <strong className="text-[#111418]">${req.totalCostUsd.toFixed(2)}</strong> / $
            {policy.costLimitUsd.toFixed(2)}
          </span>
          {canReview && (
            <button
              type="button"
              onClick={handleApprove}
              className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white shadow-xs hover:bg-[#0A2E5C]"
            >
              승인하고 배포로 넘기기
            </button>
          )}
          {req.status === "REJECTED" && (
            <Link
              href={`/requests/${req.id}/edit`}
              className="inline-flex h-10 items-center rounded-lg bg-[#0F3D75] px-5 font-semibold text-white"
            >
              수정 · 재제출
            </Link>
          )}
        </div>
      </div>

      {/* Main 60 / 40 Split Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Dark Cinema Player + Request Summary */}
        <div className="space-y-4 lg:col-span-7">
          <div
            className="overflow-hidden rounded-xl text-white shadow-md"
            style={{
              background: `linear-gradient(135deg, ${req.thumbColor} 0%, #0A0F18 75%)`,
            }}
          >
            <div className="flex aspect-video flex-col justify-between bg-black/35 p-6">
              <div className="tnum flex items-center justify-between text-[13px] text-white/85">
                <span className="rounded bg-black/45 px-2.5 py-1 font-medium">
                  00:{String(Math.floor(currentSec)).padStart(2, "0")}.
                  {Math.floor((currentSec % 1) * 10)} / 00:{String(totalSec).padStart(2, "0")}.0
                </span>
                {req.showAiWatermark && (
                  <span className="rounded bg-white/15 px-2.5 py-1 text-xs font-medium backdrop-blur-xs">
                    AI 생성 영상
                  </span>
                )}
              </div>

              <div className="space-y-2.5 text-center">
                {version === 1 && req.currentVersion >= 2 && (
                  <div className="inline-block rounded bg-amber-500/25 px-3 py-1 text-xs font-semibold text-amber-200">
                    이전 버전(v1)
                  </div>
                )}
                <div className="text-[13px] font-medium text-white/65">{activeCue?.sceneLabel}</div>
                <div>
                  <span className="inline-block rounded-md bg-black/75 px-5 py-2 text-base font-bold shadow-sm">
                    {activeCue?.text}
                  </span>
                </div>
              </div>

              {/* Controls & Scene Scrub Markers */}
              <div className="space-y-3">
                <div className="grid grid-cols-4 gap-1.5">
                  {activeCues.map((c, idx) => (
                    <button
                      key={c.index}
                      type="button"
                      onClick={() => setCurrentSec(c.startSec)}
                      title={c.sceneLabel}
                      className="h-2.5 cursor-pointer rounded-xs transition"
                      style={{
                        backgroundColor:
                          idx === activeCueIdx
                            ? "#38BDF8"
                            : idx < activeCueIdx
                              ? "rgba(255,255,255,0.55)"
                              : "rgba(255,255,255,0.22)",
                      }}
                    />
                  ))}
                </div>
                <div className="flex items-center justify-between text-[13px]">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPlaying((p) => !p)}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-white/15 px-3.5 font-semibold hover:bg-white/25"
                    >
                      {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                      <span>{playing ? "일시정지" : "재생"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPlaying(false);
                        setCurrentSec(0);
                      }}
                      aria-label="처음으로"
                      className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </button>
                  </div>
                  <span className="hidden text-xs font-medium text-white/80 sm:inline">
                    Space 재생 · ←/→ 2초 이동
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Collapsible Original Request Info */}
          <div className="surface-panel overflow-hidden text-sm">
            <button
              type="button"
              onClick={() => setInfoOpen((v) => !v)}
              className="flex w-full cursor-pointer items-center justify-between px-5 py-3.5 font-semibold hover:bg-[#FAF9F7]"
            >
              <span>
                요청 정보 · {req.dept} {req.requesterName} · {req.durationSec}초
              </span>
              {infoOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
            {infoOpen && (
              <div className="space-y-2 border-t hairline px-5 py-4 text-[13px] text-[#525965]">
                <div>
                  <strong className="text-[#111418]">목적:</strong> {req.purpose}
                </div>
                <div>
                  <strong className="text-[#111418]">희망 배포일:</strong> {req.desiredPublishDate}
                </div>
                <div>
                  <strong className="text-[#111418]">첨부:</strong> 문서 {req.documents.length}건 · 사진{" "}
                  {req.photos.length}장
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Synced Subtitle Editor ($0) + Review Decision */}
        <div className="surface-panel flex flex-col justify-between space-y-6 p-6 lg:col-span-5">
          {/* Subtitles */}
          <div className="space-y-3.5">
            <div className="flex items-center justify-between border-b hairline pb-2.5">
              <div className="flex items-center gap-2 text-base font-bold text-[#111418]">
                <span>자막</span>
                <InfoTip text="문장을 클릭하면 해당 시점으로 이동합니다. 오타를 고친 뒤 ‘자막만 다시 입히기’를 누르면 영상 재생성 없이 $0로 교체됩니다." />
              </div>
              {cuesDirty && canReview && (
                <button
                  type="button"
                  onClick={() => {
                    updateSubtitlesLightweight(req.id, editedCues);
                    setCuesDirty(false);
                  }}
                  className="cursor-pointer rounded-lg bg-[#157347] px-3 py-1.5 text-[13px] font-semibold text-white hover:opacity-90"
                >
                  자막만 다시 입히기 ($0)
                </button>
              )}
            </div>

            <div className="space-y-2">
              {activeCues.map((c, idx) => {
                const isActive = idx === activeCueIdx;
                return (
                  <div
                    key={c.index}
                    onClick={() => setCurrentSec(c.startSec)}
                    className={`cursor-pointer rounded-lg border p-3 transition ${
                      isActive
                        ? "border-[#0F3D75] bg-[#0F3D75]/[0.05]"
                        : "hairline bg-white hover:bg-[#FAF9F7]"
                    }`}
                  >
                    <div className="tnum text-xs text-[#525965]">
                      00:{String(c.startSec).padStart(2, "0")} ~ 00:{String(c.endSec).padStart(2, "0")}
                    </div>
                    <input
                      value={c.text}
                      readOnly={!canReview || (version === 1 && req.currentVersion >= 2)}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditedCues((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, text: val } : item)),
                        );
                        setCuesDirty(true);
                      }}
                      className="mt-1 w-full bg-transparent text-sm font-semibold text-[#111418] outline-none"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Review Controls (Reviewer / Admin only) */}
          {canReview ? (
            <div className="space-y-3.5 border-t hairline pt-5 text-sm">
              <textarea
                rows={2}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="검수 의견 (선택)"
                className="w-full resize-none rounded-lg border hairline bg-[#FAF9F7] p-3 text-sm outline-none focus:border-[#0F3D75] focus:bg-white"
              />

              <div className="grid grid-cols-2 gap-2.5 font-semibold">
                <button
                  type="button"
                  onClick={() => setRejectConfirm((v) => !v)}
                  className="h-10 cursor-pointer rounded-lg border border-[#C81E1E] text-[#C81E1E] hover:bg-red-50"
                >
                  수정 요청 (반려)
                </button>
                <button
                  type="button"
                  onClick={() => setRegenOpen((v) => !v)}
                  className="h-10 cursor-pointer rounded-lg border hairline-strong bg-[#FAF9F7] text-[#111418] hover:bg-[#ECEBE5]"
                >
                  부분 재생성 ▾
                </button>
              </div>

              {rejectConfirm && (
                <div className="space-y-2.5 rounded-lg border border-red-200 bg-red-50/70 p-3.5">
                  <select
                    value={reasonCode}
                    onChange={(e) => setReasonCode(e.target.value as RejectReasonCode)}
                    className="h-10 w-full rounded-lg border border-red-200 bg-white px-3 text-sm outline-none"
                  >
                    <option value="">반려 사유 선택 (필수)</option>
                    {REJECT_REASONS.map((rr) => (
                      <option key={rr.code} value={rr.code}>
                        {rr.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleReject}
                    className="h-10 w-full cursor-pointer rounded-lg bg-[#C81E1E] font-semibold text-white"
                  >
                    수정 요청 확정
                  </button>
                </div>
              )}

              {regenOpen && (
                <div className="space-y-2 rounded-lg border hairline bg-[#FAF9F7] p-3.5 text-[13px]">
                  <div className="tnum flex justify-between font-bold">
                    <span>재생성 요소 선택</span>
                    <span className="text-[#525965]">잔여 ${remainingBudget.toFixed(2)}</span>
                  </div>
                  {(
                    [
                      { key: "SUBTITLE", label: "자막만 다시 합성", cost: "$0.00" },
                      { key: "TTS", label: "음성 · 자막 재생성", cost: "~$0.01" },
                      { key: "CLIPS", label: "영상 클립만 재생성", cost: `~$${(req.durationSec * 0.084).toFixed(2)}` },
                      { key: "SCRIPT", label: "대본부터 전체 재생성", cost: `~$${(req.durationSec * 0.084 + 0.01).toFixed(2)}` },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleRegen(opt.key)}
                      className="flex w-full cursor-pointer items-center justify-between rounded-lg bg-white px-3 py-2 font-medium hover:bg-[#0F3D75] hover:text-white"
                    >
                      <span>{opt.label}</span>
                      <span className="tnum font-semibold">{opt.cost}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="border-t hairline pt-4 text-[13px] text-[#525965]">
              읽기 전용 모드입니다.
            </div>
          )}

          {/* Review History */}
          {req.reviews.length > 0 && (
            <div className="space-y-2 border-t hairline pt-4 text-[13px]">
              <div className="font-bold text-[#525965]">검수 이력</div>
              {req.reviews.map((rv) => (
                <div key={rv.id} className="rounded-lg bg-[#FAF9F7] px-3.5 py-2.5">
                  <div className="flex justify-between text-xs text-[#525965]">
                    <span>
                      v{rv.version} · {rv.reviewerName}
                    </span>
                    <span>{rv.createdAt}</span>
                  </div>
                  <div className="mt-1 text-[#111418]">{rv.comment}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
