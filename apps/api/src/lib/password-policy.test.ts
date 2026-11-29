import assert from "node:assert/strict";
import test from "node:test";
import { passwordPolicyError } from "./password-policy";

test("rejects weak passwords", () => {
  for (const pw of ["", "Sh0rt!A", "alllowercase1!", "ALLUPPERCASE1!", "NoDigitsHere!", "NoSymbols1234", 12345678 as unknown as string]) {
    assert.ok(passwordPolicyError(pw), `should reject ${String(pw)}`);
  }
  assert.ok(passwordPolicyError("password"));
  assert.ok(passwordPolicyError("A".repeat(129) + "a1!"));
});

test("accepts strong passwords", () => {
  for (const pw of ["QaPass#12345", "ZzP9Pass123!", "HealthArabia@2026", "Correct-Horse9"]) assert.equal(passwordPolicyError(pw), null, pw);
});
