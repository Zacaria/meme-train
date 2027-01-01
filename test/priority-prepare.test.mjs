import { test } from "node:test";
import { execFileSync } from "node:child_process";

test("prepare respects project priorities offline", () => {
  execFileSync("python3", ["-B", "-I", "test/priority_prepare_test.py"], { stdio: "pipe" });
});
