import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const args = process.argv.slice(2);
const fromEnv = args[0] === "--from-env";
if (fromEnv) args.shift();
const port = args[0] ?? "3000";
if (args.length > 1 || !/^[1-9]\d{0,4}$/u.test(port) || Number(port) > 65535) {
  console.error("Usage: npm run dev:deep -- [port]");
  process.exit(1);
}
const require = createRequire(import.meta.url);
const next = spawn(
  process.execPath,
  [
    require.resolve("next/dist/bin/next"),
    "dev",
    "--webpack",
    "--hostname",
    "127.0.0.1",
    "--port",
    port,
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      PINOCCHIO_LOCAL_DEEP: fromEnv ? "from-env" : "1",
      PINOCCHIO_LOCAL_DEEP_PORT: port,
    },
  },
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => next.kill(signal));
next.on("error", () => {
  process.exitCode = 1;
});
next.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal === "SIGINT" ? 130 : 1);
});
