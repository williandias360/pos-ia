const SECRET_INDICATORS: readonly RegExp[] = [
  /\bsenha\b/i,
  /password/i,
  /passwd/i,
  /\bpwd\b/i,
  /\btokens?\b/i,
  /api[\s_-]?key/i,
  /\bsecret\b/i,
  /client[\s_-]?secret/i,
  /private[\s_-]?key/i,
  /chave privada/i,
  /credencial/i,
  /credential/i,
  /cookie de sessão/i,
  /session cookie/i,
];

const SECRET_PATTERNS: readonly RegExp[] = [
  /authorization\s*:\s*(?:bearer|basic)\s+\S+/i,
  /\bbearer\s+[A-Za-z0-9._~+/=-]{8,}/i,
  /\bbasic\s+[A-Za-z0-9+/=]{8,}/i,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i,
  /\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/,
  /\b(?:sk-[A-Za-z0-9]|ghp_[A-Za-z0-9]|gho_[A-Za-z0-9]|github_pat_[A-Za-z0-9]|xox[bpars]-)/i,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:[^\s@/]+@[^\s]+/i,
];

const HIGH_ENTROPY_CANDIDATE = /[A-Za-z0-9+/=_-]{32,}/g;
const HIGH_ENTROPY_MIN_BITS = 3.5;

/** Shannon entropy in bits per character. Pure. */
export function shannonEntropy(text: string): number {
  if (text.length === 0) {
    return 0;
  }

  const counts = new Map<string, number>();

  for (const character of text) {
    counts.set(character, (counts.get(character) ?? 0) + 1);
  }

  let entropy = 0;

  for (const count of counts.values()) {
    const probability = count / text.length;
    entropy -= probability * Math.log2(probability);
  }

  return entropy;
}

function hasHighEntropyToken(fact: string): boolean {
  const candidates = fact.match(HIGH_ENTROPY_CANDIDATE) ?? [];

  return candidates.some((candidate) => {
    if (!/[A-Za-z]/.test(candidate) || !/\d/.test(candidate)) {
      return false;
    }

    return shannonEntropy(candidate) > HIGH_ENTROPY_MIN_BITS;
  });
}

/**
 * Deterministic, conservative secret barrier. Pure: no IO, no model and no
 * logging. A false positive is preferred over persisting a secret.
 */
export function containsSecret(fact: string): boolean {
  if (SECRET_INDICATORS.some((pattern) => pattern.test(fact))) {
    return true;
  }

  if (SECRET_PATTERNS.some((pattern) => pattern.test(fact))) {
    return true;
  }

  return hasHighEntropyToken(fact);
}
