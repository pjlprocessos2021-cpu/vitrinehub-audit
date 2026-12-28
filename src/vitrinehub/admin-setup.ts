// Rule for the first Administrador Geral INFORTEC: the installation code set by the platform owner.
export const SETUP_CODE_MIN_LENGTH = 16;

async function digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

// A code that is missing or shorter than the minimum never matches, so an unset secret opens nothing.
export function isSetupCodeConfigured(expected: string | undefined): expected is string {
  return typeof expected === "string" && expected.trim().length >= SETUP_CODE_MIN_LENGTH;
}

// Compares digests byte by byte without stopping early, so timing does not reveal the code.
export async function matchesSetupCode(provided: string, expected: string | undefined): Promise<boolean> {
  if (!isSetupCodeConfigured(expected)) return false;
  const [a, b] = await Promise.all([digest(provided.trim()), digest(expected.trim())]);
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}
