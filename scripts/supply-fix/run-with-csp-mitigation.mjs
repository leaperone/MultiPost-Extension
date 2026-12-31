#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { mitigatedEnv } from "./csp-parser-node-mitigation.mjs";

const argv = process.argv.slice(2);
if (argv.length === 0) {
  console.error("usage: run-with-csp-mitigation.mjs <command> [args...]");
  process.exit(2);
}

const [command, ...args] = argv;
const result = spawnSync(command, args, {
  stdio: "inherit",
  env: mitigatedEnv(),
  shell: false,
});
process.exit(result.status ?? 1);
