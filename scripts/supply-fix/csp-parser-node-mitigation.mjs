/**
 * GHSA-w2cq-g8g3-gm83: content-security-policy-parser <0.6.0 prototype pollution.
 * Official workaround: Node --disable-proto=delete (see advisory JSON in supply-fix evidence).
 * Lockfile may still pin 0.5.x for Plasmo object-index API; execution path is mitigated only.
 */
export const CSP_PARSER_PROTO_MITIGATION_FLAG = "--disable-proto=delete";

export function appendDisableProtoNodeOptions(nodeOptions = "") {
  const trimmed = nodeOptions.trim();
  if (/(?:^|\s)--disable-proto=delete(?:\s|$)/.test(trimmed)) return trimmed;
  return [trimmed, CSP_PARSER_PROTO_MITIGATION_FLAG].filter(Boolean).join(" ");
}

export function mitigatedEnv(baseEnv = process.env) {
  return {
    ...baseEnv,
    NODE_OPTIONS: appendDisableProtoNodeOptions(baseEnv.NODE_OPTIONS ?? ""),
  };
}
