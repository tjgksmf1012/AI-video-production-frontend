"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { InfoTip } from "@/components/ui/info-tip";
import { Modal } from "@/components/ui/modal";
import { ToastViewport } from "@/components/ui/toast-viewport";
import { IS_DEMO_MODE, PORTAL_META } from "@/lib/config";
import { useAppStore } from "@/lib/mock-store";
import type { UserRole } from "@/types/domain";

export default function LoginPage() {
  const router = useRouter();
  const { hydrated, currentUser, login, quickLoginAsRole, showToast } = useAppStore();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");

  useEffect(() => {
    if (hydrated && currentUser) {
      router.replace("/");
    }
  }, [hydrated, currentUser, router]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = login(email, password, remember);
    if (!res.ok) {
      setError(res.error ?? "로그인에 실패했습니다.");
      return;
    }
    router.push("/");
  };

  const handleQuick = (role: UserRole) => {
    quickLoginAsRole(role);
    router.push("/");
  };

  const handleReset = (e: FormEvent) => {
    e.preventDefault();
    if (!resetEmail.trim()) return;
    setResetOpen(false);
    setResetEmail("");
    showToast("입학홍보처 관리자에게 비밀번호 초기화 요청을 전달했어요.");
  };

  return (
    <div className="grid min-h-screen grid-cols-1 bg-[#F3F3EF] lg:grid-cols-12">
      {/* Left Brand Panel (Desktop) */}
      <div className="hidden flex-col justify-between bg-[#0F3D75] p-14 text-white lg:col-span-5 lg:flex">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-white text-base font-bold text-[#0F3D75]">
            충
          </span>
          <span className="text-base font-bold tracking-tight">{PORTAL_META.universityName}</span>
        </div>

        <div className="space-y-5">
          <h1 className="text-4xl leading-snug font-bold tracking-tight">
            입시 홍보영상
            <br />
            자동 제작 포털
          </h1>
          <p className="max-w-sm text-base leading-relaxed text-white/80">
            요청부터 시안 선택, 검수, 홈페이지 게시까지 한 곳에서 간편하게 관리합니다.
          </p>
        </div>

        <div className="text-sm text-white/65">
          {PORTAL_META.universityName} {PORTAL_META.departmentName} · 16:9 · 15~30초
        </div>
      </div>

      {/* Right Login Card */}
      <div className="flex flex-col items-center justify-center p-6 sm:p-8 lg:col-span-7">
        {/* Mobile & Tablet Brand Header */}
        <div className="mb-6 flex flex-col items-center gap-2 text-center lg:hidden">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0F3D75] text-base font-bold text-white shadow-xs">
            충
          </span>
          <div className="text-base font-bold tracking-tight text-[#111418]">
            {PORTAL_META.universityName}
          </div>
          <div className="text-[13px] text-[#525965]">입시 홍보영상 자동 제작 포털</div>
        </div>

        <div className="surface-panel w-full max-w-md p-7 sm:p-9">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-bold tracking-tight text-[#111418]">로그인</h2>
            <InfoTip
              align="right"
              text="발급받은 교내 계정으로 로그인합니다. 비밀번호 5회 연속 실패 시 보안상 자동 잠금되며 입학홍보처 관리자가 해제할 수 있습니다."
            />
          </div>

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            <div>
              <label
                htmlFor="login-email"
                className="mb-1.5 block text-[13px] font-semibold text-[#525965]"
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
                className="mb-1.5 block text-[13px] font-semibold text-[#525965]"
              >
                비밀번호
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="비밀번호를 입력하세요"
                className="h-11 w-full rounded-lg border hairline-strong bg-white px-3.5 text-[15px] outline-none focus:border-[#0F3D75] focus:ring-2 focus:ring-[#0F3D75]/15"
              />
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
                className="flex cursor-pointer items-center gap-2 text-[#525965]"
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
                className="cursor-pointer font-medium text-[#525965] hover:text-[#0F3D75] hover:underline"
              >
                비밀번호 초기화 요청
              </button>
            </div>

            <button
              type="submit"
              className="h-11 w-full cursor-pointer rounded-lg bg-[#0F3D75] text-[15px] font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C]"
            >
              로그인
            </button>
          </form>

          <p className="mt-6 border-t hairline pt-4 text-center text-xs text-[#525965]">
            계정 발급 및 잠금 해제 문의 · {PORTAL_META.departmentName} ({PORTAL_META.phone})
          </p>

          {IS_DEMO_MODE && (
            <div className="mt-5 border-t hairline pt-4">
              <div className="mb-2.5 text-xs font-semibold text-[#525965]">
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

      {/* Password Reset Modal (ARIA + ESC + Focus Trap) */}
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
              className="mb-1.5 block text-[13px] font-semibold text-[#525965]"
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
              className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white hover:bg-[#0A2E5C]"
            >
              요청하기
            </button>
          </div>
        </form>
      </Modal>

      <ToastViewport />
    </div>
  );
}
