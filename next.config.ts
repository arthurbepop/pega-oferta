import type { NextConfig } from "next";

const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");

const nextConfig: NextConfig = {
  distDir: (process.env.NEXT_DIST_DIR || "").trim() || ".next",
  poweredByHeader: false,
  devIndicators: false,
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["node:sqlite", "playwright-core"],
  webpack(config) {
    // dados/ guarda os backups do deploy (mais de 120 mil arquivos): o rastreio do build listava todos e ficava sem memoria.
    // outputFileTracingExcludes nao serve: so filtra depois da listagem.
    for (const plugin of config.plugins) {
      if (plugin?.constructor?.name === "TraceEntryPointsPlugin") plugin.traceIgnores.push("**/dados/**");
    }
    return config;
  },
  async headers() {
    const cabecalhos = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      { key: "Content-Security-Policy-Report-Only", value: CSP_REPORT_ONLY },
    ];
    if ((process.env.NEXT_PUBLIC_APP_URL || "").trim().toLowerCase().startsWith("https://")) {
      cabecalhos.push({ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" });
    }
    return [{ source: "/(.*)", headers: cabecalhos }];
  },
};

export default nextConfig;
