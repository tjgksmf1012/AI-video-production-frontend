"use client";

import { AlertTriangle, Eye, EyeOff, Play } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react";

import { CnsuLogo } from "@/components/ui/cnsu-logo";
import { InfoTip } from "@/components/ui/info-tip";
import { Modal } from "@/components/ui/modal";
import { ToastViewport } from "@/components/ui/toast-viewport";
import { IS_DEMO_MODE, PORTAL_META } from "@/lib/config";
import { useAppStore } from "@/lib/mock-store";
import type { UserRole } from "@/types/domain";

export default function LoginPage() {
  const router = useRouter();
  const { hydrated, currentUser, login, quickLoginAsRole, requestPasswordReset } = useAppStore();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [remember, setRemember] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetSubmitting, setResetSubmitting] = useState(false);

  useEffect(() => {
    document.title = "로그인 | 충남도립대학교 입시 홍보영상 포털";
  }, []);

  useEffect(() => {
    if (hydrated && currentUser) {
      router.replace("/");
    }
  }, [hydrated, currentUser, router]);

  const checkCapsLock = (e: KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === "function") {
      setCapsLockOn(e.getModifierState("CapsLock"));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await login(email, password, remember);
      if (!res.ok) {
        setError(res.error ?? "로그인에 실패했습니다.");
        return;
      }
      router.push("/");
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuick = (role: UserRole) => {
    quickLoginAsRole(role);
    router.push("/");
  };

  const handleReset = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetEmail.trim() || resetSubmitting) return;
    setResetSubmitting(true);
    try {
      const res = await requestPasswordReset(resetEmail);
      if (res.ok) {
        setResetOpen(false);
        setResetEmail("");
      }
    } finally {
      setResetSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-screen grid-cols-1 bg-[#F4F4F1] lg:grid-cols-12">
      {/* Left Brand Panel (Real Campus Backdrop + Subtle Navy Overlay + Showcase Card) */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-[#0F3D75] p-12 text-white lg:col-span-5 lg:flex xl:p-14">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/samples/campus/campus-autumn.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#0A2A52]/95 via-[#0F3D75]/88 to-[#0B1E38]/95"
        />

        <div className="relative z-10 flex items-center gap-3">
          <CnsuLogo inverted className="h-10 w-10" />
          <div className="leading-tight">
            <div className="text-base font-bold tracking-tight">{PORTAL_META.universityName}</div>
            <div className="text-xs text-white/75">{PORTAL_META.departmentName}</div>
          </div>
        </div>

        <div className="relative z-10 space-y-6">
          <div className="space-y-4">
            <h1 className="text-3xl leading-snug font-bold tracking-tight xl:text-4xl">
              입시 홍보영상
              <br />
              자동 제작 포털
            </h1>
            <p className="max-w-sm text-[15px] leading-relaxed text-white/80">
              학과 요청부터 AI 3안 시안 비교, 자막 검수, 대학 홈페이지 게시까지 한 곳에서 간편하게
              관리합니다.
            </p>
          </div>

          {/* Editorial Promo Video Showcase Card */}
          <div className="max-w-sm overflow-hidden rounded-xl border border-white/15 bg-white/10 p-3 backdrop-blur-sm">
            <div className="relative aspect-video overflow-hidden rounded-lg">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/samples/campus/dormitory.jpg"
                alt="충남도립대학교 입시 홍보영상 예시"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
              <span className="absolute top-2.5 left-2.5 rounded bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white">
                16:9 · 20초 쇼츠
              </span>
              <span className="absolute top-2.5 right-2.5 rounded bg-white/20 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
                AI 생성 영상
              </span>
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/25 text-white ring-1 ring-white/40 backdrop-blur-xs">
                  <Play className="ml-0.5 h-4 w-4 fill-current" />
                </span>
              </div>
              <div className="absolute inset-x-3 bottom-2.5 text-xs font-bold text-white">
                2027 수시 1차 전액장학금 · 신축 생활관 안내
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-white/70">
          {PORTAL_META.universityName} {PORTAL_META.departmentName} · 16:9 · 15~30초
        </div>
      </div>

      {/* Right Login Card */}
      <div className="flex flex-col items-center justify-center p-6 sm:p-8 lg:col-span-7">
        {/* Mobile & Tablet Brand Header */}
        <div className="mb-6 flex flex-col items-center gap-2 text-center lg:hidden">
          <CnsuLogo className="h-11 w-11" />
          <div className="text-base font-bold tracking-tight text-[#111827]">
            {PORTAL_META.universityName}
          </div>
          <div className="text-[13px] text-[#4B5563]">입시 홍보영상 자동 제작 포털</div>
        </div>

        <div className="surface-panel w-full max-w-md p-7 sm:p-9">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-bold tracking-tight text-[#111827]">로그인</h2>
            <InfoTip
              align="right"
              text="발급받은 교내 계정으로 로그인합니다. 비밀번호 5회 연속 실패 시 보안상 자동 잠금되며 입학홍보처 관리자가 해제할 수 있습니다."
            />
          </div>

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            <div>
              <label
                htmlFor="login-email"
                className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]"
              >
                교내 이메일
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@cnsu.ac.kr"
                className="h-11 w-full rounded-lg border hairline-strong bg-white px-3.5 text-[15px] outline-none focus:border-[#0F3D75] focus:ring-2 focus:ring-[#0F3D75]/15"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]"
              >
                비밀번호
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyUp={checkCapsLock}
                  onKeyDown={checkCapsLock}
                  placeholder="비밀번호를 입력하세요"
                  className="h-11 w-full rounded-lg border hairline-strong bg-white pr-11 pl-3.5 text-[15px] outline-none focus:border-[#0F3D75] focus:ring-2 focus:ring-[#0F3D75]/15"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "비밀번호 숨기기" : "비밀번호 표시"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-md p-1.5 text-[#6B7280] hover:bg-[#ECEBE5] hover:text-[#111827]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {capsLockOn && (
                <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-[#B45309]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>Caps Lock이 켜져 있습니다. 대소문자를 확인해 주세요.</span>
                </div>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-[13px] font-medium text-[#C81E1E]"
              >
                {error}
              </div>
            )}

            <div className="flex items-center justify-between text-[13px]">
              <label
                htmlFor="login-remember"
                className="flex cursor-pointer items-center gap-2 text-[#4B5563]"
              >
                <input
                  id="login-remember"
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="h-4 w-4 accent-[#0F3D75]"
                />
                <span>로그인 유지</span>
              </label>
              <button
                type="button"
                onClick={() => setResetOpen(true)}
                className="cursor-pointer font-medium text-[#4B5563] hover:text-[#0F3D75] hover:underline"
              >
                비밀번호 초기화 요청
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="h-11 w-full cursor-pointer rounded-lg bg-[#0F3D75] text-[15px] font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? "로그인 중…" : "로그인"}
            </button>
          </form>

          <p className="mt-6 border-t hairline pt-4 text-center text-xs leading-relaxed text-[#6B7280]">
            계정 발급 및 잠금 해제 문의 · {PORTAL_META.departmentName}{" "}
            <a
              href={`tel:${PORTAL_META.phone}`}
              className="whitespace-nowrap font-semibold text-[#4B5563] hover:text-[#0F3D75] hover:underline"
            >
              ({PORTAL_META.phone})
            </a>
          </p>

          {IS_DEMO_MODE && (
            <div className="mt-5 border-t hairline pt-4">
              <div className="mb-2.5 text-xs font-semibold text-[#4B5563]">
                개발자 빠른 로그인 (DEMO)
              </div>
              <div className="grid grid-cols-3 gap-2 text-[13px]">
                <button
                  type="button"
                  onClick={() => handleQuick("REQUESTER")}
                  className="h-9 cursor-pointer rounded-lg border hairline-strong font-semibold hover:bg-[#ECEBE5]"
                >
                  요청자
                </button>
                <button
                  type="button"
                  onClick={() => handleQuick("REVIEWER")}
                  className="h-9 cursor-pointer rounded-lg border hairline-strong font-semibold hover:bg-[#ECEBE5]"
                >
                  검수자
                </button>
                <button
                  type="button"
                  onClick={() => handleQuick("ADMIN")}
                  className="h-9 cursor-pointer rounded-lg border hairline-strong font-semibold hover:bg-[#ECEBE5]"
                >
                  관리자
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Password Reset Modal (Radix Dialog) */}
      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="비밀번호 초기화 요청"
        description="가입된 교내 이메일을 입력하시면 관리자가 임시 비밀번호를 발급해 드립니다."
      >
        <form onSubmit={handleReset} className="space-y-4">
          <div>
            <label
              htmlFor="reset-email"
              className="mb-1.5 block text-[13px] font-semibold text-[#4B5563]"
            >
              교내 이메일
            </label>
            <input
              id="reset-email"
              type="email"
              required
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="name@cnsu.ac.kr"
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 text-sm outline-none focus:border-[#0F3D75]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1 text-sm">
            <button
              type="button"
              onClick={() => setResetOpen(false)}
              className="h-10 cursor-pointer rounded-lg border hairline-strong px-4 font-semibold"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={resetSubmitting}
              className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C] disabled:opacity-60"
            >
              {resetSubmitting ? "전송 중…" : "요청하기"}
            </button>
          </div>
        </form>
      </Modal>

      <ToastViewport />
    </div>
  );
}
