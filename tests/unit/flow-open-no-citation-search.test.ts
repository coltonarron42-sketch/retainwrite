import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("flow open stays off grok-research", () => {
  it("open route and citation attach do not import article search", () => {
    const open = readFileSync("app/api/papers/[paperId]/flow-checks/open/route.ts", "utf8");
    const attach = readFileSync("lib/server/flow-checks/attach-citation-coaching.ts", "utf8");
    for (const src of [open, attach]) {
      expect(src).not.toMatch(/grok-research/);
      expect(src).not.toMatch(/citation-article-search/);
      expect(src).not.toMatch(/runCitationArticleSearch/);
    }
  });
});