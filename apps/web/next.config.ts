import type { NextConfig } from "next";

// Next.js standalone tracing copies pnpm symlinks and fails on Windows
// (EPERM/ENOENT). Linux/Docker keeps the standalone output; Windows can opt in
// explicitly with NEXT_STANDALONE=1 when symlink creation is permitted.
const standalone =
  process.env.NEXT_STANDALONE === "1" ||
  (process.env.NEXT_STANDALONE !== "0" && process.platform !== "win32");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: standalone ? "standalone" : undefined,
};

export default nextConfig;
