// Same rule as the API (apps/api/src/lib/password-policy.ts). The API is the authority; this gives instant feedback.
export const PASSWORD_RULES = [
  { id: "length", label: "At least 8 characters", test: (v: string) => v.length >= 8 },
  { id: "lower", label: "A lowercase letter", test: (v: string) => /[a-z]/.test(v) },
  { id: "upper", label: "An uppercase letter", test: (v: string) => /[A-Z]/.test(v) },
  { id: "digit", label: "A number", test: (v: string) => /\d/.test(v) },
  { id: "symbol", label: "A symbol (for example ! @ # $)", test: (v: string) => /[^A-Za-z0-9]/.test(v) },
] as const;

export const PASSWORD_RULE_MESSAGE =
  "Password must be at least 8 characters and include an uppercase letter, a lowercase letter, a number and a symbol.";

export function passwordPolicyError(value: string): string | null {
  return PASSWORD_RULES.every((r) => r.test(value)) ? null : PASSWORD_RULE_MESSAGE;
}
