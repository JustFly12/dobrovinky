import "server-only";
import { createReader } from "./reader";

export function openWebReader() {
  const primaryUrl = process.env.DOBROVINKY_READER_PRIMARY_URL;
  const token = process.env.DOBROVINKY_READER_TOKEN;
  if (primaryUrl || token) {
    if (!primaryUrl || !token || process.env.DOBROVINKY_HOSTED_READER_VERIFIED !== "1") {
      throw new Error("Hosted reader requires a verified primary and read credential");
    }
    return createReader({ kind: "hosted", primaryUrl, token });
  }
  return createReader({ kind: "local", filename: process.env.DOBROVINKY_LOCAL_DB || ".local/db/dobrovinky.sqlite" });
}
