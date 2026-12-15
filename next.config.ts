import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

const apiOrigin = (() => {
  const raw = (process.env.NEXT_PUBLIC_API_BASE_URL ?? (isDev ? "http://localhost:8080/api/v1" : "")).trim();
  // 상대 프록시 경로('/api/v1') 또는 미설정 운영 환경에서는 'self'가 포괄하므로 운영 CSP에 localhost:8080을 넣지 않음
  if (!raw || raw.startsWith("/")) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return isDev ? "http://localhost:8080" : "";
  }
})();

const uploadOrigin = (() => {
  const raw = process.env.NEXT_PUBLIC_UPLOAD_ORIGIN?.trim();
  if (!raw || raw.startsWith("/")) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
})();

const imgSrc = ["'self'", "data:", "blob:", "https:", apiOrigin].filter(Boolean).join(" ");
const mediaSrc = ["'self'", "blob:", "https:", apiOrigin].filter(Boolean).join(" ");
const devConnectSrc = ["'self'", "https:", "http://localhost:*", "http://127.0.0.1:*", apiOrigin]
  .filter(Boolean)
  .join(" ");
const prodConnectSrc = ["'self'", apiOrigin, uploadOrigin].filter(Boolean).join(" ");

const baseCspDirectives = [
  "default-src 'self'",
  isDev ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'" : "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  `img-src ${imgSrc}`,
  `media-src ${mediaSrc}`,
  isDev ? `connect-src ${devConnectSrc}` : `connect-src ${prodConnectSrc}`,
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
];

const portalCsp = [...baseCspDirectives, "frame-ancestors 'none'"].join("; ");
const publicShortsCsp = [
  ...baseCspDirectives,
  "frame-ancestors 'self' https://cnsu.ac.kr https://*.cnsu.ac.kr",
].join("; ");

const commonSecurityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
  ...(!isDev
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=31536000; includeSubDomains",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        // 로그인·포털·관리자 전 경로: 클릭재킹 원천 차단 (X-Frame-Options: DENY + frame-ancestors 'none')
        source: "/((?!shorts(?:/|$)).*)",
        headers: [
          { key: "Content-Security-Policy", value: portalCsp },
          { key: "X-Frame-Options", value: "DENY" },
          ...commonSecurityHeaders,
        ],
      },
      {
        // 공개 배포 영상 뷰어(/shorts/[id]): 충남도립대 홈페이지(*.cnsu.ac.kr) 및 동일 오리진 iframe 임베드 허용
        source: "/shorts/:path*",
        headers: [
          { key: "Content-Security-Policy", value: publicShortsCsp },
          ...commonSecurityHeaders,
        ],
      },
    ];
  },
};

export default nextConfig;
