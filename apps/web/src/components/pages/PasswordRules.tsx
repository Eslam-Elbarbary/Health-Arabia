import { PASSWORD_RULES } from "@/lib/password-policy";

// Live checklist under a new-password field: each rule turns green once it is met.
export function PasswordRules({ value }: { value: string }) {
  if (!value) return null;
  return (
    <ul aria-label="Password requirements" style={{ listStyle: "none", margin: "8px 0 0", padding: 0, display: "grid", gap: 4, fontSize: 13 }}>
      {PASSWORD_RULES.map((r) => {
        const ok = r.test(value);
        return (
          <li key={r.id} style={{ color: ok ? "#1b8a8a" : "#5b6e84", display: "flex", gap: 6, alignItems: "center" }}>
            <span aria-hidden="true" style={{ fontWeight: 700 }}>{ok ? "✓" : "○"}</span>
            <span>{r.label}<span className="sr-only">{ok ? " (met)" : " (not met)"}</span></span>
          </li>
        );
      })}
    </ul>
  );
}
