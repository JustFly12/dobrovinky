import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { appendAttemptJournal } from "../../lib/db/attempt-journal";
import type { Fence, SourceItemState } from "../../lib/db/types";
import type { PublicationWriter } from "../../lib/db/writer";
import type { ModelPrompt } from "./policy";

export class EditorialBudgetPause extends Error {}

export interface ModelRate {
  model: string;
  priceVersion: string;
  expiresAt: number;
  contextTokens: number;
  maxOutputTokens: number;
  inputMicroUsdPerMillion: number;
  outputMicroUsdPerMillion: number;
}

export type ModelPurpose = "summary" | "full" | "translation" | "fidelity" | "image";
export interface ModelCall {
  subject: string;
  item?: SourceItemState;
  purpose: ModelPurpose;
  attempt: 0 | 1;
  prompt: ModelPrompt;
  images?: ReadonlyArray<{ mime: string; bytes: Buffer }>;
  signal?: AbortSignal;
}
export interface ModelResult { output: unknown; model: string; usageId: string }
export interface EditorialModel {
  strongerModel?: string;
  request(fence: Fence, call: ModelCall): Promise<ModelResult>;
}
export const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export function editorialRequestIdentity(subject: string, purpose: ModelPurpose, attempt: ModelCall["attempt"]) {
  const logicalWorkId = hash(JSON.stringify([subject, purpose, attempt]));
  return { logicalWorkId, requestId: "editorial-" + logicalWorkId };
}

function validRate(value: unknown): ModelRate {
  if (!value || typeof value !== "object") throw new Error("Missing model price card");
  const rate = value as ModelRate;
  if (!/^[a-zA-Z0-9._-]{1,120}$/.test(rate.model ?? "") || typeof rate.priceVersion !== "string" ||
      !rate.priceVersion.trim() || !Number.isSafeInteger(rate.expiresAt) ||
      ![rate.contextTokens, rate.maxOutputTokens, rate.inputMicroUsdPerMillion, rate.outputMicroUsdPerMillion]
        .every(n => Number.isSafeInteger(n) && n > 0) || rate.contextTokens > 10_000_000 ||
      rate.maxOutputTokens >= rate.contextTokens) throw new Error("Invalid model price card");
  return rate;
}

export function readModelRates(filename: string): { primary: ModelRate; stronger?: ModelRate } {
  const values = JSON.parse(readFileSync(filename, "utf8"));
  const primary = validRate(values.primary);
  const stronger = values.stronger === undefined ? undefined : validRate(values.stronger);
  if (stronger?.model === primary.model) throw new Error("Escalation requires a different model");
  return { primary, stronger };
}

function cost(input: number, output: number, rate: ModelRate) {
  const units = BigInt(input) * BigInt(rate.inputMicroUsdPerMillion) + BigInt(output) * BigInt(rate.outputMicroUsdPerMillion);
  const microUsd = Number((units + 999_999n) / 1_000_000n);
  if (!Number.isSafeInteger(microUsd)) throw new Error("Model cost exceeds supported range");
  return microUsd;
}

async function boundedResponse(response: Response) {
  if (!response.ok || !response.body) throw new Error("Model service did not return a result");
  const chunks: Buffer[] = [];
  let size = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 1_000_000) {
        await reader.cancel();
        throw new Error("Model result exceeds byte limit");
      }
      chunks.push(Buffer.from(part.value));
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function createEditorialModel(options: {
  writer: PublicationWriter; apiKey: string; projectId: string; primary: ModelRate; stronger?: ModelRate;
  journalPath: string; now?: () => number; transport?: typeof fetch;
}): EditorialModel {
  const { writer, apiKey, journalPath, now = Date.now, transport = fetch } = options;
  const primary = validRate(options.primary);
  const stronger = options.stronger && validRate(options.stronger);
  if (!apiKey || !/^proj_[a-zA-Z0-9_-]+$/.test(options.projectId) || !journalPath || stronger?.model === primary.model) throw new Error("Invalid model configuration");

  return { strongerModel: stronger?.model, async request(fence, call) {
    const rate = call.attempt === 1 ? stronger : primary;
    const at = now();
    const timeoutMs = call.purpose === "translation" || call.purpose === "fidelity" ? 90_000 : 10_000;
    const billingWindowMs = timeoutMs + 5_000;
    const day = new Date(at).toISOString().slice(0, 10);
    if (!rate || at + billingWindowMs >= rate.expiresAt || new Date(at + billingWindowMs).toISOString().slice(0, 10) !== day) {
      throw new EditorialBudgetPause("Model billing window unavailable");
    }
    const { instructions, input, schema, schemaName } = call.prompt;
    if (Buffer.byteLength(input) > 160_000 || (call.images?.length ?? 0) > 6 ||
        call.images?.some(b => b.bytes.length > 12_000_000 || !["image/webp", "image/jpeg", "image/png"].includes(b.mime))) throw new Error("Model input exceeds limit");
    const content = [{ type: "input_text", text: input } as Record<string, string>,
      ...(call.images ?? []).map(b => ({ type: "input_image", image_url: "data:" + b.mime + ";base64," + b.bytes.toString("base64"), detail: "low" }))];
    const payload = JSON.stringify({ model: rate.model, instructions, input: [{ role: "user", content }],
      tools: [], store: false, service_tier: "default", max_output_tokens: rate.maxOutputTokens, truncation: "disabled",
      text: { format: { type: "json_schema", name: schemaName, strict: true, schema } } });
    // The verified context limit bounds billed input even for image tokenization.
    const maxInput = call.images?.length ? rate.contextTokens :
      Math.min(rate.contextTokens, 4096 + 4 * Buffer.byteLength(payload));
    const fingerprint = hash(payload);
    const evidenceDigest = call.purpose === "fidelity" ? JSON.parse(input).evidenceDigest : fingerprint;
    if (typeof evidenceDigest !== "string" || !/^[a-f0-9]{64}$/.test(evidenceDigest)) throw new Error("Missing model evidence");
    const { logicalWorkId, requestId } = editorialRequestIdentity(call.subject, call.purpose, call.attempt);
    const reservation = { requestId, logicalWorkId, purpose: call.purpose, model: rate.model,
      priceVersion: rate.priceVersion, maxInputTokens: maxInput, maxOutputTokens: rate.maxOutputTokens,
      otherBillableUnits: 0, evidenceDigest, boundMicroUsd: cost(maxInput, rate.maxOutputTokens, rate), possibleChargedDays: [day] };
    call.signal?.throwIfAborted();
    const previous = await writer.editorialResult(requestId, fingerprint);
    if (previous) return { output: previous.output, model: rate.model, usageId: requestId };
    const reserved = await writer.reserveEditorialUsage(fence, reservation, call.item).catch(error => {
      if (error instanceof Error && error.message === "Current cost budget cannot authorize this attempt") {
        throw new EditorialBudgetPause("Current cost budget cannot authorize this attempt");
      }
      throw error;
    });
    if (!reserved.created) throw new Error("Model attempt already consumed");
    let settled = false;
    try {
      appendAttemptJournal(journalPath, { kind: "usage", at, attempt: reservation });
      await writer.authorizeEditorialDispatch(fence, requestId, call.item);
      const dispatchAt = now();
      if (dispatchAt < at || dispatchAt + billingWindowMs >= rate.expiresAt ||
          new Date(dispatchAt + billingWindowMs).toISOString().slice(0, 10) !== day) {
        throw new EditorialBudgetPause("Reserved billing window ended before dispatch");
      }
      const timeout = AbortSignal.timeout(timeoutMs);
      const signal = call.signal ? AbortSignal.any([call.signal, timeout]) : timeout;
      const response = await transport("https://api.openai.com/v1/responses", { method: "POST", redirect: "error", signal,
        headers: { authorization: "Bearer " + apiKey, "OpenAI-Project": options.projectId, "content-type": "application/json" }, body: payload });
      const body = await boundedResponse(response);
      const used = body?.usage;
      if (body?.model !== rate.model || typeof body.id !== "string" || !body.id ||
          !Number.isSafeInteger(used?.input_tokens) || used.input_tokens < 0 ||
          !Number.isSafeInteger(used.output_tokens) || used.output_tokens < 0) throw new Error("Incomplete billing receipt");
      const actual = cost(used.input_tokens, used.output_tokens, rate);
      const receipt = { kind: "confirmed" as const, chargedDay: day,
        inputTokens: used.input_tokens, cachedTokens: 0, outputTokens: used.output_tokens,
        actualOtherBillableUnits: 0, actualMicroUsd: actual, evidence: body.id };
      const messages = Array.isArray(body.output) ? body.output.filter((item: { type?: string }) => item?.type === "message") : [];
      const parts = messages[0]?.content;
      let output: unknown;
      if (used.input_tokens <= maxInput && used.output_tokens <= rate.maxOutputTokens && actual <= reservation.boundMicroUsd &&
          body.status === "completed" && messages.length === 1 && Array.isArray(parts) && parts.length === 1 &&
          parts[0]?.type === "output_text" && typeof parts[0].text === "string") {
        try { output = JSON.parse(parts[0].text); } catch { /* Invalid output still incurs its observed cost. */ }
      }
      if (!output || typeof output !== "object" || Array.isArray(output)) {
        await writer.settleUsage(fence, requestId, receipt);
        settled = true;
        throw new Error("Model output unavailable");
      }
      await writer.confirmEditorialResult(fence, requestId, fingerprint, output, receipt);
      settled = true;
      return { output, model: rate.model, usageId: requestId };
    } catch (error) {
      if (!settled) await writer.settleUsage(fence, requestId, { kind: "unknown" });
      throw error;
    }
  } };
}
