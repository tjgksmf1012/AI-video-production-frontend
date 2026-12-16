import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  formatDiskFreeSummary,
  formatKlingQuota,
  SystemRuntimeCard,
} from "@/components/admin/system-runtime-card";
import type { KlingQuota, SystemRuntimeStatus } from "@/lib/api/types";

const getAdminSystemStatusApiMock = vi.fn();
const getKlingQuotaApiMock = vi.fn();

vi.mock("@/lib/api/admin", () => ({
  getAdminSystemStatusApi: (...args: unknown[]) => getAdminSystemStatusApiMock(...args),
  getKlingQuotaApi: (...args: unknown[]) => getKlingQuotaApiMock(...args),
}));

function makeQuota(overrides?: Partial<KlingQuota>): KlingQuota {
  return {
    state: "OK",
    remainingUnits: 622,
    totalUnits: 637,
    packs: [
      {
        name: "Trial-Video-Flagship-637Units",
        tier: "flagship",
        applicableModels: "Kling 4.0",
        totalQuantity: 637,
        remainingQuantity: 622,
        status: "online",
        expiresAtKst: "2027-01-10 23:59",
      },
    ],
    checkedAtKst: "2026-12-12 16:40",
    message: "",
    ...overrides,
  };
}

function makeStatus(overrides?: Partial<SystemRuntimeStatus>): SystemRuntimeStatus {
  return {
    appVersion: "v2.15",
    serverTimeKst: "2026-12-12 11:30:00",
    javaVersion: "21.0.13",
    aiMode: "stub",
    lipsyncMode: "kling-native",
    providers: {
      llmProvider: "ollama",
      llmModel: "exaone3.5:7.8b",
      llmConfigured: true,
      klingConfigured: false,
      klingAuthMode: "none",
      klingModel: "kling-4.0",
      nativeAudioMode: "kling-native",
    },
    ffmpeg: {
      available: true,
      binary: "ffmpeg",
      version: "ffmpeg version 7.1",
      fontPath: "/usr/share/fonts/NotoSansCJK.ttc",
      fontExists: true,
    },
    storage: {
      backend: "local",
      location: "./uploads",
      uploadsBytes: 1024 * 1024 * 12,
      usableBytes: 40 * 1024 ** 3,
      totalBytes: 100 * 1024 ** 3,
      bgmReadyCount: 3,
    },
    scheduler: {
      enabled: true,
      queuedJobs: 0,
      runningJobs: 0,
      doneJobs: 5,
      failedJobs: 0,
    },
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  getAdminSystemStatusApiMock.mockReset();
  getKlingQuotaApiMock.mockReset();
});

describe("SystemRuntimeCard & Disk Formatting (P2-11)", () => {
  it("formats disk free summary safely for zero, NaN, overflow, and normal values", () => {
    expect(formatDiskFreeSummary(0, 0)).toBe("확인 불가");
    expect(formatDiskFreeSummary(Number.NaN, 1000)).toBe("확인 불가");
    expect(formatDiskFreeSummary(500, -1)).toBe("확인 불가");
    expect(formatDiskFreeSummary(200, 100)).toBe("100 B (100%)");
    expect(formatDiskFreeSummary(40 * 1024 ** 3, 100 * 1024 ** 3)).toBe("40.0 GB (40%)");
  });

  it("renders mock guidance card without calling backend API", () => {
    render(<SystemRuntimeCard isMockMode={true} />);
    expect(screen.getByText("로컬 목업 모드")).toBeTruthy();
    expect(getAdminSystemStatusApiMock).not.toHaveBeenCalled();
    expect(getKlingQuotaApiMock).not.toHaveBeenCalled();
  });

  it("formats Kling remaining units with low-balance warning, NaN guard, and fallbacks", () => {
    expect(formatKlingQuota(null).text).toBe("확인 중…");
    expect(formatKlingQuota(makeQuota({ state: "NOT_CONFIGURED" })).text).toBe("키 없음");
    expect(formatKlingQuota(makeQuota({ state: "ERROR" })).tone).toBe("warn");
    expect(formatKlingQuota(makeQuota({ remainingUnits: Number.NaN })).text).toBe("조회 실패");
    expect(formatKlingQuota(makeQuota({ totalUnits: Number.POSITIVE_INFINITY })).text).toBe("조회 실패");
    expect(formatKlingQuota(makeQuota())).toEqual({ text: "622 / 637 유닛", tone: "ok" });
    expect(formatKlingQuota(makeQuota({ remainingUnits: 20 })).tone).toBe("warn");
  });

  it("shows Kling remaining units next to the AI adapter status", async () => {
    getAdminSystemStatusApiMock.mockResolvedValue(makeStatus());
    getKlingQuotaApiMock.mockResolvedValue(makeQuota());
    render(<SystemRuntimeCard isMockMode={false} />);
    await waitFor(() => {
      expect(screen.getByText("622 / 637 유닛")).toBeTruthy();
    });
    expect(screen.getByText("622 / 637 유닛").className).toContain("text-[#157347]");
    expect(getKlingQuotaApiMock).toHaveBeenCalledWith(false, expect.anything());
  });

  it("disables refresh during initial load, displays '확인 불가' on 0 totalBytes, and styles partial BGM amber", async () => {
    let resolveInitial!: (v: SystemRuntimeStatus) => void;
    getAdminSystemStatusApiMock.mockImplementationOnce(
      () =>
        new Promise<SystemRuntimeStatus>((resolve) => {
          resolveInitial = resolve;
        }),
    );

    render(<SystemRuntimeCard isMockMode={false} />);
    const refreshBtn = screen.getByRole("button", { name: "새로고침" }) as HTMLButtonElement;
    expect(refreshBtn.disabled).toBe(true);

    resolveInitial(
      makeStatus({
        storage: {
          backend: "local",
          location: "./uploads",
          uploadsBytes: 2048,
          usableBytes: 0,
          totalBytes: 0,
          bgmReadyCount: 1,
        },
      }),
    );

    await waitFor(() => {
      expect(screen.getByText("확인 불가")).toBeTruthy();
    });
    expect(refreshBtn.disabled).toBe(false);
    expect(screen.queryByText(/0 B \(100%\)/)).toBeNull();

    const bgmLabel = screen.getByText("1 / 3 준비됨");
    expect(bgmLabel.className).toContain("text-[#B45309]");

    // Manual refresh updates cleanly and displays v2.13 Ollama + Kling native audio rows
    getAdminSystemStatusApiMock.mockResolvedValueOnce(makeStatus({ appVersion: "v2.13" }));
    fireEvent.click(refreshBtn);
    await waitFor(() => {
      expect(screen.getByText("3 / 3 준비됨")).toBeTruthy();
    });
    expect(screen.getByText("3 / 3 준비됨").className).toContain("text-[#157347]");
    expect(screen.getByText(/로컬 GPU/)).toBeTruthy();
    expect(screen.getByText("Kling 네이티브 통합")).toBeTruthy();
    expect(screen.getByText("연속 멀티샷 (최대 30초)")).toBeTruthy();
  });

  it("displays hybrid badge when llmMode is live while aiMode is stub", async () => {
    getAdminSystemStatusApiMock.mockResolvedValueOnce(
      makeStatus({
        aiMode: "stub",
        providers: {
          llmProvider: "ollama",
          llmModel: "exaone3.5:7.8b",
          llmConfigured: true,
          llmMode: "live",
          klingConfigured: false,
          klingAuthMode: "legacy-jwt-unsupported",
          klingModel: "kling-4.0",
          nativeAudioMode: "kling-native",
        },
      }),
    );

    render(<SystemRuntimeCard isMockMode={false} />);
    await waitFor(() => {
      expect(screen.getByText("LLM 실연동 · 영상 STUB")).toBeTruthy();
      expect(screen.getByText("4.0 Bearer 키 필요")).toBeTruthy();
    });
  });

  it("treats active Tier 2 ffmpeg-silencedetect subtitle alignment as ready instead of amber fallback (v2.29)", async () => {
    getAdminSystemStatusApiMock.mockResolvedValueOnce(
      makeStatus({
        ffmpeg: {
          available: true,
          binary: "ffmpeg",
          version: "ffmpeg version 9.1",
          fontPath: "C:/Windows/Fonts/malgun.ttf",
          fontExists: true,
          whisperModelReady: false,
          subtitleAlignMode: "ffmpeg-silencedetect",
        },
      }),
    );

    render(<SystemRuntimeCard isMockMode={false} />);
    await waitFor(() => {
      expect(screen.getByText("음성 구간 정렬")).toBeTruthy();
    });
    expect(screen.queryByText("균등 분배 폴백")).toBeNull();
  });
});
