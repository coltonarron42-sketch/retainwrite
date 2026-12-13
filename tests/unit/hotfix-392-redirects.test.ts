import { describe, expect, it } from "vitest";
import nextConfig from "@/next.config";

describe("hotfix 392: legacy paper routes redirect to /chat", () => {
  it("maps the four deleted paper sub-routes to /app/papers/:paperId/chat with permanent false", async () => {
    expect(typeof nextConfig.redirects).toBe("function");
    const list = await nextConfig.redirects!();
    const expectedSources = [
      "/app/papers/:paperId/stage/:n",
      "/app/papers/:paperId/draft",
      "/app/papers/:paperId/flow-checks",
      "/app/papers/:paperId/pau-grade",
    ];
    for (const source of expectedSources) {
      const rule = list.filter((entry) => entry.source === source)[0];
      expect(rule, `missing redirect for ${source}`).toBeDefined();
      expect(rule?.destination).toBe("/app/papers/:paperId/chat");
      expect(rule?.permanent).toBe(false);
    }
  });

  it("keeps existing NextConfig keys intact", () => {
    expect(nextConfig.serverExternalPackages).toContain("ws");
    expect(nextConfig.serverExternalPackages).toContain("pdfjs-dist");
    expect(nextConfig.outputFileTracingIncludes?.["/api/**/*"]).toBeDefined();
  });
});
