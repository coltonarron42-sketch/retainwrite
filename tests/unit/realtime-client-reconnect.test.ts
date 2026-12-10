import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const client = readFileSync("lib/voice/realtime/client.ts", "utf8");

describe("realtime client reconnect screen context", () => {
  it("sends rw.screen before rw.start only on the first open", () => {
    const open = client.slice(client.indexOf("ws.onopen"), client.indexOf("ws.onmessage"));
    const first = open.slice(open.indexOf("if (!this.started)"), open.indexOf("} else if (this.screenMsg)"));
    expect(first.indexOf("this.screenMsg")).toBeLessThan(first.indexOf("rw.start"));
  });

  it("re-sends rw.screen on later opens when started is already true (non-flow-check reconnect)", () => {
    const open = client.slice(client.indexOf("ws.onopen"), client.indexOf("ws.onmessage"));
    expect(open).toContain("} else if (this.screenMsg) {");
    const reconnectBranch = open.slice(open.indexOf("} else if (this.screenMsg)"));
    expect(reconnectBranch).toContain("followUp: false");
    expect(reconnectBranch).not.toContain('type: "rw.start"');
  });
});