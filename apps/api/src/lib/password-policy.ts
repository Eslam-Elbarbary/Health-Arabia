// One password rule for every self-service form (registration, change, reset). The web forms show the same rule.
export const PASSWORD_RULE_MESSAGE =
  "Password must be at least 8 characters and include an uppercase letter, a lowercase letter, a number and a symbol.";

const COMMON = new Set([
  "password", "password1", "password123", "passw0rd", "qwerty123", "12345678", "123456789", "1234567890",
  "iloveyou", "admin123", "welcome1", "letmein1", "healtharabia", "health arabia",
]);

/** Returns an error message when the password is too weak, or null when it is acceptable. */
export function passwordPolicyError(value: unknown): string | null {
  if (typeof value !== "string" || value.length < 8) return PASSWORD_RULE_MESSAGE;
  if (value.length > 128) return "Password must be 128 characters or fewer.";
  if (!/[a-z]/.test(value) || !/[A-Z]/.test(value) || !/\d/.test(value) || !/[^A-Za-z0-9]/.test(value)) return PASSWORD_RULE_MESSAGE;
  if (COMMON.has(value.toLowerCase())) return "This password is too common. Choose a different one.";
  return null;
}
