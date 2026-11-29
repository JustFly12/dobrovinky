import { fork } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import type { FocalPoint } from "../../lib/images/raster";
import type { PreparedRaster } from "../../lib/images/recipes";

const require = createRequire(import.meta.url);
const childPath = fileURLToPath(new URL("./raster-child.ts", import.meta.url));
const failed: PreparedRaster = { status: "hold", reason: "raster-worker-failed" };

export function decodeRaster(bytes: Buffer, focalPoint: FocalPoint): Promise<PreparedRaster> {
  if (bytes.length === 0 || bytes.length > 12_000_000) {
    return Promise.resolve({ status: "reject", reason: "raster-byte-limit" });
  }
  return new Promise(resolve => {
    const child = fork(childPath, {
      execArgv: ["--max-old-space-size=128", "--import", require.resolve("tsx")],
      serialization: "advanced",
      // Keep the decode subprocess free of application credentials and inherited Node flags.
      env: { NODE_ENV: "production", UV_THREADPOOL_SIZE: "1" },
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve(failed);
    }, 12_000);
    let result: PreparedRaster | undefined;
    child.once("message", (message: PreparedRaster) => { result = message; });
    child.once("error", () => {
      clearTimeout(timer);
      resolve(failed);
    });
    child.once("exit", code => {
      clearTimeout(timer);
      resolve(code === 0 && result ? result : failed);
    });
    child.send({ bytes, focalPoint }, error => {
      if (error) child.kill("SIGKILL");
    });
  });
}
