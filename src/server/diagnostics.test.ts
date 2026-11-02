import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("process diagnostics", () => {
  it("records the signal and the last route when the process is stopped", () => {
    const script = `
      import { installProcessDiagnostics, noteRoute } from "./src/server/diagnostics.ts";
      installProcessDiagnostics();
      noteRoute("POST", "/api/deals/example?body=hidden");
      process.kill(process.pid, "SIGTERM");
      setTimeout(() => {}, 500);
    `;
    const result = spawnSync(
      process.execPath,
      ["--experimental-strip-types", "--input-type=module", "--eval", script],
      { cwd: path.resolve("."), encoding: "utf8" },
    );
    const lines = result.stderr.trim().split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line) as {
      event: string;
      signal?: string;
      lastRoute: string;
      code?: number;
    });
    expect(result.status).toBe(143);
    expect(lines.map((line) => line.event)).toEqual(["signal", "exit"]);
    expect(lines[0]?.signal).toBe("SIGTERM");
    expect(lines.every((line) => line.lastRoute === "POST /api/deals/example")).toBe(true);
    expect(lines[1]?.code).toBe(143);
    expect(result.stderr).not.toContain("hidden");
  });
});