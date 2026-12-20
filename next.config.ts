import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingIncludes: { "/*": ["./data/trends-snapshot.json"] },
  outputFileTracingExcludes: { "/*": ["./data/archive/**/*"], "next-server": ["./data/archive/**/*"] },
};

export default nextConfig;
