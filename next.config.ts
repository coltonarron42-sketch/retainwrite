import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Grok Voice relay uses ws through @vercel/functions upgradeWebSocket().
  serverExternalPackages: ["ws", "pdfjs-dist"],
  outputFileTracingIncludes: {
    "/api/**/*": [
      "./node_modules/pdfjs-dist/legacy/build/pdf.mjs",
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
      "./node_modules/pdfjs-dist/standard_fonts/**",
      "./node_modules/pdfjs-dist/cmaps/**",
    ],
  },
  async redirects() {
    return [
      {
        source: "/app/papers/:paperId/stage/:n",
        destination: "/app/papers/:paperId/chat",
        permanent: false,
      },
      {
        source: "/app/papers/:paperId/draft",
        destination: "/app/papers/:paperId/chat",
        permanent: false,
      },
      {
        source: "/app/papers/:paperId/flow-checks",
        destination: "/app/papers/:paperId/chat",
        permanent: false,
      },
      {
        source: "/app/papers/:paperId/pau-grade",
        destination: "/app/papers/:paperId/chat",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
