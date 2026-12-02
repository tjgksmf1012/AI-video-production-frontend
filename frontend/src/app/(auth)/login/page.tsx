"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { InfoTip } from "@/components/ui/info-tip";
import { ToastViewport } from "@/components/ui/toast-viewport";
import { useAppStore } from "@/lib/mock-store";
import type { UserRole } from "@/types/domain";

export default function LoginPage() {
  const router = useRouter();
  const { login, quickLoginAsRole, showToast } = useAppStore();

  const [email, setEmail] = useState("admin@cnsu.ac.kr");
  const [password, setPassword] = useState("cnsu2027!");
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = login(email, password);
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
    showToast("관리자에게 비밀번호 초기화를 요청했어요.");
  };

  return (
    <div className="grid min-h-screen grid-cols-1 bg-[#F3F3EF] lg:grid-cols-12">
      {/* Left Brand Panel — Minimal & Calm */}
      <div className="hidden flex-col justify-between bg-[#0F3D75] p-14 text-white lg:col-span-5 lg:flex">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-white text-base font-bold text-[#0F3D75]">
            충
          </span>
          <span className="text-base font-bold tracking-tight">충남도립대학교</span>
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

        <div className="text-sm text-white/65">충남도립대학교 입학홍보처 · 16:9 · 15~30초</div>
      </div>

      {/* Right Login Card */}
      <div className="flex items-center justify-center p-8 lg:col-span-7">
        <div className="surface-panel w-full max-w-md p-9">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-bold tracking-tight text-[#111418]">로그인</h2>
            <InfoTip
              align="right"
              text="교내 계정으로 로그인합니다. 비밀번호 5회 연속 실패 시 보안상 자동 잠금되며 관리자가 해제할 수 있습니다."
            />
          </div>

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            <div>
              <label className="mb-1.5 block text-[13px] font-semibold text-[#525965]">이메일</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@cnsu.ac.kr"
                className="h-11 w-full rounded-lg border hairline-strong bg-white px-3.5 text-[15px] outline-none focus:border-[#0F3D75]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-[13px] font-semibold text-[#525965]">비밀번호</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="h-11 w-full rounded-lg border hairline-strong bg-white px-3.5 text-[15px] outline-none focus:border-[#0F3D75]"
              />
            </div>

            {error && (
              <div className="rounded-lg bg-red-50 px-4 py-2.5 text-[13px] font-medium text-[#C81E1E]">
                {error}
              </div>
            )}

            <div className="flex items-center justify-between text-[13px]">
              <label className="flex cursor-pointer items-center gap-2 text-[#525965]">
                <input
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
                비밀번호 찾기
              </button>
            </div>

            <button
              type="submit"
              className="h-11 w-full cursor-pointer rounded-lg bg-[#0F3D75] text-[15px] font-semibold text-white shadow-xs transition hover:bg-[#0A2E5C]"
            >
              로그인
            </button>
          </form>

          {/* Demo Role Shortcuts */}
          <div className="mt-7 border-t hairline pt-5">
            <div className="mb-2.5 flex items-center justify-between text-xs font-semibold text-[#525965]">
              <span>테스트 바로 로그인</span>
              <InfoTip
                align="right"
                text="개발·시연용 빠른 로그인입니다. 비밀번호에 fail을 입력하면 5회 잠금을 테스트할 수 있습니다."
              />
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
        </div>
      </div>

      {/* Password Reset Modal */}
      {resetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setResetOpen(false)}
        >
          <form
            onSubmit={handleReset}
            onClick={(e) => e.stopPropagation()}
            className="surface-panel w-full max-w-md space-y-4 p-6 shadow-xl"
          >
            <h3 className="text-lg font-bold">비밀번호 초기화 요청</h3>
            <input
              type="email"
              required
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="가입 이메일 입력"
              className="h-10 w-full rounded-lg border hairline-strong px-3.5 text-sm outline-none focus:border-[#0F3D75]"
            />
            <div className="flex justify-end gap-2 text-sm">
              <button
                type="button"
                onClick={() => setResetOpen(false)}
                className="h-10 cursor-pointer rounded-lg border hairline-strong px-4 font-semibold"
              >
                취소
              </button>
              <button
                type="submit"
                className="h-10 cursor-pointer rounded-lg bg-[#0F3D75] px-5 font-semibold text-white"
              >
                요청하기
              </button>
            </div>
          </form>
        </div>
      )}

      <ToastViewport />
    </div>
  );
}
