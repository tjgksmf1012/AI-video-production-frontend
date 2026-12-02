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
    <div className="grid min-h-screen grid-cols-1 bg-[#F7F7F5] lg:grid-cols-12">
      {/* Left Brand Panel — Minimal & Calm */}
      <div className="hidden flex-col justify-between bg-[#0F3D75] p-12 text-white lg:col-span-5 lg:flex">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-white text-sm font-bold text-[#0F3D75]">
            충
          </span>
          <span className="text-sm font-bold tracking-tight">충남도립대학교</span>
        </div>

        <div className="space-y-4">
          <h1 className="text-3xl leading-snug font-bold tracking-tight">
            입시 홍보영상
            <br />
            자동 제작 포털
          </h1>
          <p className="max-w-xs text-sm leading-relaxed text-white/75">
            요청부터 시안 선택, 검수, 홈페이지 게시까지 한 곳에서 간편하게 관리합니다.
          </p>
        </div>

        <div className="text-xs text-white/60">충남도립대학교 입학홍보처 · 16:9 · 15~30초</div>
      </div>

      {/* Right Login Card */}
      <div className="flex items-center justify-center p-6 lg:col-span-7">
        <div className="surface-panel w-full max-w-sm p-7">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold tracking-tight text-[#111315]">로그인</h2>
            <InfoTip
              align="right"
              text="교내 계정으로 로그인합니다. 비밀번호 5회 연속 실패 시 보안상 자동 잠금되며 관리자가 해제할 수 있습니다."
            />
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#525866]">이메일</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@cnsu.ac.kr"
                className="w-full rounded-md border hairline-strong bg-white px-3 py-2 text-sm outline-none focus:border-[#0F3D75]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#525866]">비밀번호</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-md border hairline-strong bg-white px-3 py-2 text-sm outline-none focus:border-[#0F3D75]"
              />
            </div>

            {error && (
              <div className="rounded-md bg-red-50 px-3 py-2 text-xs font-medium text-[#C81E1E]">
                {error}
              </div>
            )}

            <div className="flex items-center justify-between text-xs">
              <label className="flex cursor-pointer items-center gap-1.5 text-[#525866]">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                />
                <span>로그인 유지</span>
              </label>
              <button
                type="button"
                onClick={() => setResetOpen(true)}
                className="cursor-pointer font-medium text-[#525866] hover:text-[#0F3D75] hover:underline"
              >
                비밀번호 찾기
              </button>
            </div>

            <button
              type="submit"
              className="w-full cursor-pointer rounded-md bg-[#0F3D75] py-2.5 text-sm font-semibold text-white transition hover:bg-[#0A2E5C]"
            >
              로그인
            </button>
          </form>

          {/* Demo Role Shortcuts */}
          <div className="mt-6 border-t hairline pt-4">
            <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-[#525866]">
              <span>테스트 바로 로그인</span>
              <InfoTip
                align="right"
                text="개발·시연용 빠른 로그인입니다. 비밀번호에 fail을 입력하면 5회 잠금을 테스트할 수 있습니다."
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => handleQuick("REQUESTER")}
                className="cursor-pointer rounded-md border hairline-strong py-1.5 font-semibold hover:bg-[#F0EFEA]"
              >
                요청자
              </button>
              <button
                type="button"
                onClick={() => handleQuick("REVIEWER")}
                className="cursor-pointer rounded-md border hairline-strong py-1.5 font-semibold hover:bg-[#F0EFEA]"
              >
                검수자
              </button>
              <button
                type="button"
                onClick={() => handleQuick("ADMIN")}
                className="cursor-pointer rounded-md border hairline-strong py-1.5 font-semibold hover:bg-[#F0EFEA]"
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
            className="surface-panel w-full max-w-sm space-y-4 p-6 shadow-xl"
          >
            <h3 className="text-base font-bold">비밀번호 초기화 요청</h3>
            <input
              type="email"
              required
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="가입 이메일 입력"
              className="w-full rounded-md border hairline-strong px-3 py-2 text-sm outline-none focus:border-[#0F3D75]"
            />
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setResetOpen(false)}
                className="cursor-pointer rounded-md border hairline-strong px-3 py-1.5 font-semibold"
              >
                취소
              </button>
              <button
                type="submit"
                className="cursor-pointer rounded-md bg-[#0F3D75] px-4 py-1.5 font-semibold text-white"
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
