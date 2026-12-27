export interface RedactionRule {
  readonly id: string;
  readonly pattern: RegExp;
  readonly replacement: string;
  readonly description: string;
}

export interface RedactionResult {
  readonly value: string;
  readonly redacted: boolean;
  readonly matchCount: number;
  readonly ruleIds: readonly string[];
}

/**
 * Rules target credential-shaped values only. Confidential employer terms are
 * application-specific and must be supplied by the user or deployment policy.
 */
export const defaultRedactionRules: readonly RedactionRule[] = Object.freeze([
  Object.freeze({
    id: "private-key",
    pattern: /-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]+?-----END [A-Z ]+PRIVATE KEY-----/gu,
    replacement: "[REDACTED:PRIVATE_KEY]",
    description: "PEM-encoded private keys",
  }),
  Object.freeze({
    id: "credential-assignment",
    pattern:
      /\b(?:api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|client[-_ ]?secret|password|secret)\s*[:=]\s*["']?[^"'\s,;]+/giu,
    replacement: "[REDACTED:CREDENTIAL]",
    description: "Credential-like key/value assignments",
  }),
  Object.freeze({
    id: "bearer-token",
    pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*\b/giu,
    replacement: "Bearer [REDACTED:TOKEN]",
    description: "Bearer authorization tokens",
  }),
  Object.freeze({
    id: "provider-key",
    pattern: /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/gu,
    replacement: "[REDACTED:PROVIDER_KEY]",
    description: "Common provider key prefixes",
  }),
]);

function globalPattern(pattern: RegExp): RegExp {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  return new RegExp(pattern.source, flags);
}

function validRuleId(value: string): boolean {
  return /^[a-z][a-z0-9-]{1,63}$/u.test(value);
}

export function redactText(
  value: string,
  rules: readonly RedactionRule[] = defaultRedactionRules,
): RedactionResult {
  let redactedValue = value;
  let matchCount = 0;
  const ruleIds: string[] = [];

  for (const rule of rules) {
    if (!validRuleId(rule.id)) {
      throw new RangeError(`Invalid redaction rule id: ${rule.id}`);
    }
    const pattern = globalPattern(rule.pattern);
    let ruleMatches = 0;
    redactedValue = redactedValue.replace(pattern, () => {
      ruleMatches += 1;
      return rule.replacement;
    });
    if (ruleMatches > 0) {
      matchCount += ruleMatches;
      ruleIds.push(rule.id);
    }
  }

  return Object.freeze({
    value: redactedValue,
    redacted: matchCount > 0,
    matchCount,
    ruleIds: Object.freeze(ruleIds),
  });
}
