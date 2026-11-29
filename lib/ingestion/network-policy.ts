import { BlockList, isIP } from "node:net";

export class FetchError extends Error {
  constructor(readonly reason: string, readonly retryAt?: number) {
    super(reason);
  }
}

const denied = new BlockList();
for (const [prefix, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.31.196.0", 24], ["192.52.193.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["192.175.48.0", 24], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) denied.addSubnet(prefix, bits, "ipv4");
for (const [prefix, bits] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["2620:4f:8000::", 48], ["3fff::", 20],
] as const) denied.addSubnet(prefix, bits, "ipv6");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

export function publicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !denied.check(address, "ipv4");
  return family === 6 && !address.includes("%") && globalV6.check(address, "ipv6") && !denied.check(address, "ipv6");
}

export function httpsUrl(input: string, base?: URL): URL {
  let url: URL;
  try {
    if (input.length > 2048 || /[\u0000-\u0020\u007f\\]/.test(input)) throw new FetchError("url-invalid");
    url = new URL(input, base);
  } catch {
    throw new FetchError("url-invalid");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(url.hostname) ||
      url.hostname.length > 253 || isIP(url.hostname) ||
      /%(?:00|0a|0d|2f|5c|25)/i.test(url.pathname) ||
      /%(?![0-9a-f]{2})/i.test(url.pathname + url.search)) {
    throw new FetchError("url-invalid");
  }
  url.hash = "";
  return url;
}

export function matchesPath(pathname: string, pattern: string): boolean {
  return pathname === pattern || (pattern.endsWith("/") && pathname.startsWith(pattern));
}

export interface FetchScope {
  paths: readonly string[];
  minimumDelayMs?: number;
  robotsException?: { origin: string; path: string; at: number; reason: string } | null;
}

export function permitted(url: URL, scope: FetchScope): boolean {
  return scope.paths.some(value => {
    const rule = httpsUrl(value);
    return !rule.search && rule.origin === url.origin && matchesPath(url.pathname, rule.pathname);
  });
}

const unreserved = /^[a-z0-9._~-]$/i;
function robotsPath(value: string): string {
  // RFC 9309 compares octets, decoding unreserved escapes only.
  return value.replace(/[^\x00-\x7f]/gu, encodeURIComponent)
    .replace(/%[a-f0-9]{2}/gi, match => {
      const char = String.fromCharCode(parseInt(match.slice(1), 16));
      return unreserved.test(char) ? char : match.toUpperCase();
    });
}

interface RobotsRule {
  pattern: string;
  allow: boolean;
  specificity: number;
}

function matchesRobotsPath(rule: RobotsRule, pathname: string): boolean {
  const anchored = rule.pattern.endsWith("$");
  const parts = (anchored ? rule.pattern.slice(0, -1) : rule.pattern).split("*");
  const first = parts.shift()!;
  if (!pathname.startsWith(first)) return false;
  let index = first.length;
  if (parts.length === 0) return !anchored || index === pathname.length;
  const last = anchored ? parts.pop()! : "";
  const end = pathname.length - last.length;
  if (!pathname.endsWith(last)) return false;
  for (const part of parts) {
    const found = pathname.indexOf(part, index);
    if (found === -1 || found + part.length > end) return false;
    index = found + part.length;
  }
  return index <= end;
}

export function parseRobots(text: string, agent: string) {
  const groups: Array<{ agents: string[]; rules: RobotsRule[]; delayMs: number }> = [];
  let group: (typeof groups)[number] | undefined;
  let sawRules = false;
  for (const line of text.split(/\r\n?|\n/)) {
    const match = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(line);
    if (!match) continue;
    const name = match[1].toLowerCase();
    const value = match[2].trim();
    if (name === "user-agent" && /^[a-z_*_-]+$/i.test(value)) {
      if (!group || sawRules) {
        group = { agents: [], rules: [], delayMs: 0 };
        groups.push(group);
        sawRules = false;
      }
      group.agents.push(value.toLowerCase());
    }
    if (!group) continue;
    if (name === "allow" || name === "disallow") {
      sawRules = true;
      if (!value.startsWith("/")) continue;
      const path = robotsPath(value);
      group.rules.push({
        allow: name === "allow",
        pattern: path,
        specificity: path.replace(/%[a-f0-9]{2}/gi, "_").replace(/\*/g, "").replace(/\$$/, "").length,
      });
    } else if (name === "crawl-delay" && /^\d+(?:\.\d+)?$/.test(value)) {
      sawRules = true;
      group.delayMs = Math.max(group.delayMs, Math.min(Number.MAX_SAFE_INTEGER, Math.ceil(Number(value) * 1000)));
    }
  }
  const named = groups.filter(group => group.agents.includes(agent.toLowerCase()));
  const selected = named.length ? named : groups.filter(group => group.agents.includes("*"));
  const rules = selected.flatMap(group => group.rules)
    .sort((a, b) => b.specificity - a.specificity || Number(b.allow) - Number(a.allow));
  return {
    delayMs: Math.max(0, ...selected.map(group => group.delayMs)),
    allows: (url: URL) => rules.find(rule => matchesRobotsPath(rule, robotsPath(url.pathname + url.search)))?.allow ?? true,
  };
}
