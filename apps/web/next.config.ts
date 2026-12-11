import type { NextConfig } from "next";

// Next.js standalone tracing copies pnpm symlinks and fails on Windows
// (EPERM/ENOENT). Linux/Docker keeps the standalone output; Windows can opt in
// explicitly with NEXT_STANDALONE=1 when symlink creation is permitted.
const standalone =
  process.env.NEXT_STANDALONE === "1" ||
  (process.env.NEXT_STANDALONE !== "0" && process.platform !== "win32");

/**
 * Security headers are emitted by the Next server so they also apply to the
 * image/route handlers, not only to pages. The CSP deliberately keeps
 * `unsafe-inline` / `unsafe-eval` for scripts: Next streams inline bootstrap
 * scripts and the dev runtime needs eval, so a nonce-less stricter policy would
 * break hydration. Browser uploads PUT straight to Supabase Storage, hence the
 * wildcard in `connect-src`.
 */
const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "manifest-src 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: standalone ? "standalone" : undefined,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
