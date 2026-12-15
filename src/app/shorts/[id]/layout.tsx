import type { Metadata } from "next";
import type { ReactNode } from "react";

import {
  API_BASE_URL,
  cleanPublicTitle,
  PORTAL_META,
  resolveMediaUrl,
  USE_MOCK_API,
} from "@/lib/config";
import { parsePositiveSafeId } from "@/lib/utils/public-viewer";

const DEFAULT_TITLE = `${PORTAL_META.universityName} 입시 홍보영상`;
const DEFAULT_DESC = `${PORTAL_META.universityName} ${PORTAL_META.departmentName} AI 기반 공식 입시 홍보영상 (2026 AI 기본법 제31조 고지)`;
const FALLBACK_OG_IMAGE = "/samples/campus/cnsu-campus-summer.jpg";

function resolveSafeOgImageUrl(raw?: string | null): string {
  const resolved = resolveMediaUrl(raw);
  if (!resolved) return FALLBACK_OG_IMAGE;
  if (resolved.startsWith("/")) return resolved;
  if (!/^https?:\/\//i.test(resolved)) return FALLBACK_OG_IMAGE;
  try {
    const parsed = new URL(resolved);
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]") {
      return FALLBACK_OG_IMAGE;
    }
    return resolved;
  } catch {
    return FALLBACK_OG_IMAGE;
  }
}

function resolveServerApiBase(): string {
  const internal = (process.env.INTERNAL_API_BASE_URL || "").trim();
  if (/^https?:\/\//i.test(internal)) {
    return internal.replace(/\/+$/, "");
  }
  if (/^https?:\/\//i.test(API_BASE_URL)) {
    return API_BASE_URL.replace(/\/+$/, "");
  }
  return "http://127.0.0.1:8080/api/v1";
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const fallback: Metadata = {
    title: { absolute: DEFAULT_TITLE },
    description: DEFAULT_DESC,
    openGraph: {
      title: DEFAULT_TITLE,
      description: DEFAULT_DESC,
      type: "video.other",
      siteName: `${PORTAL_META.universityName} ${PORTAL_META.departmentName}`,
      images: [{ url: "/samples/campus/cnsu-campus-summer.jpg", alt: DEFAULT_TITLE }],
    },
    twitter: {
      card: "summary_large_image",
      title: DEFAULT_TITLE,
      description: DEFAULT_DESC,
      images: ["/samples/campus/cnsu-campus-summer.jpg"],
    },
  };

  const safeId = parsePositiveSafeId(id);
  if (USE_MOCK_API || safeId === null) {
    return fallback;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(`${resolveServerApiBase()}/public/publications/${safeId}`, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) return fallback;
      const data = (await res.json()) as {
        title?: string;
        dept?: string;
        durationSec?: number;
        thumbnailUrl?: string | null;
        thumbImageUrl?: string | null;
      };
      const cleanTitle = cleanPublicTitle(data.title) || DEFAULT_TITLE;
      const fullTitle = `${cleanTitle} | ${PORTAL_META.universityName}`;
      const desc = data.dept
        ? `${PORTAL_META.universityName} ${data.dept} 공식 입시 홍보영상${data.durationSec ? ` (${data.durationSec}초)` : ""} · 2026 AI 기본법 고지`
        : DEFAULT_DESC;
      const ogImage = resolveSafeOgImageUrl(data.thumbnailUrl ?? data.thumbImageUrl);
      return {
        title: { absolute: fullTitle },
        description: desc,
        openGraph: {
          title: fullTitle,
          description: desc,
          type: "video.other",
          siteName: `${PORTAL_META.universityName} ${PORTAL_META.departmentName}`,
          images: [{ url: ogImage, alt: cleanTitle }],
        },
        twitter: {
          card: "summary_large_image",
          title: fullTitle,
          description: desc,
          images: [ogImage],
        },
      };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return fallback;
  }
}

export default function PublicShortsLayout({ children }: { children: ReactNode }) {
  return children;
}
