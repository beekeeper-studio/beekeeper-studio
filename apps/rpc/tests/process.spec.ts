import { describe, it, expect } from "vitest";
import { findBksProcess } from "../src/process";

describe("findBksProcess", () => {
  it("finds the agent through a script that runs bks", () => {
    const caller = findBksProcess([
      { pid: 4, ppid: 3, name: "bash", args: "bash report.sh" },
      { pid: 3, ppid: 2, name: "bash", args: "bash report.sh" },
      { pid: 2, ppid: 1, name: "bash", args: "/bin/bash -c bks tables" },
      { pid: 1, ppid: 0, name: "claude", args: "claude" },
    ]);
    expect(caller).toMatchObject({ pid: 1, name: "claude" });
  });

  it("treats a script run directly as the shell it runs in", () => {
    const caller = findBksProcess([
      { pid: 3, ppid: 2, name: "report.sh", args: "/bin/bash ./report.sh" },
      { pid: 2, ppid: 1, name: "bash", args: "/bin/bash -c bks tables" },
      { pid: 1, ppid: 0, name: "claude", args: "claude" },
    ]);
    expect(caller).toMatchObject({ pid: 1, name: "claude" });
  });

  it("finds the agent through npm run and a node script", () => {
    const caller = findBksProcess([
      { pid: 6, ppid: 5, name: "node", args: "node scripts/report.js" },
      { pid: 5, ppid: 4, name: "sh", args: "sh -c node scripts/report.js" },
      { pid: 4, ppid: 2, name: "npm", args: "npm run report" },
      { pid: 2, ppid: 1, name: "bash", args: "/bin/bash -c bks tables" },
      { pid: 1, ppid: 0, name: "claude", args: "claude" },
    ]);
    expect(caller).toMatchObject({ pid: 1, name: "claude" });
  });
});
