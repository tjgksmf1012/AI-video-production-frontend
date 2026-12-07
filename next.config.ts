import type { NextConfig } from "next";

const apiOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080/api/v1").origin;
  } catch {
    return "http://localhost:8080";
  }
})();

const isDev = process.env.NODE_ENV !== "production";

const baseCspDirectives = [
  "default-src 'self'",
  isDev ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'" : "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  `img-src 'self' data: blob: https: ${apiOrigin}`,
  `media-src 'self' blob: https: ${apiOrigin}`,
  isDev
    ? `connect-src 'self' https: http://localhost:* http://127.0.0.1:* ${apiOrigin}`
    : `connect-src 'self' https: ${apiOrigin}`,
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
