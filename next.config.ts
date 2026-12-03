import type { NextConfig } from "next";

// Google sign-in loads a script and an iframe from accounts.google.com and uses a popup,
// so the CSP is limited to frame-ancestors and no Cross-Origin-Opener-Policy is set.
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ headers: securityHeaders, source: "/:path*" }];
  },
  poweredByHeader: false,
  reactStrictMode: true,
};

export default nextConfig;