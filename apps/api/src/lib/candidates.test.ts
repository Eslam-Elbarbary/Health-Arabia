import { test } from "node:test";
import assert from "node:assert/strict";
import { canTransition, doctorFacingStatus, facilityCandidateView } from "./candidates";

test("canTransition", () => {
  assert.equal(canTransition("PLATFORM_REVIEW", "FORWARDED"), true);
  assert.equal(canTransition("HIRED", "FORWARDED"), false);
  assert.equal(canTransition("SELECTED", "FORWARDED"), true);
});

test("doctorFacingStatus", () => {
  assert.equal(doctorFacingStatus({ status: "FORWARDED", source: "RECOMMENDED" }, false), null);
  assert.equal(doctorFacingStatus({ status: "FORWARDED", source: "APPLIED" }, false), "UNDER_REVIEW");
  assert.equal(doctorFacingStatus({ status: "SELECTED", source: "RECOMMENDED" }, true), "CONSENT_NEEDED");
  assert.equal(doctorFacingStatus({ status: "SELECTED", source: "APPLIED" }, false), "UNDER_REVIEW");
  assert.equal(doctorFacingStatus({ status: "NOT_SELECTED", source: "RECOMMENDED" }, false), null);
  assert.equal(doctorFacingStatus({ status: "NOT_SELECTED", source: "RECOMMENDED" }, false, true), "NOT_SELECTED");
  assert.equal(doctorFacingStatus({ status: "NOT_SELECTED", source: "APPLIED" }, false), "NOT_SELECTED");
  // Once selected, a RECOMMENDED candidate behaves like APPLIED (e.g. back to FORWARDED after a cancelled item).
  assert.equal(doctorFacingStatus({ status: "FORWARDED", source: "RECOMMENDED" }, false, true), "UNDER_REVIEW");
});

test("facilityCandidateView exposes only the anonymous keys", () => {
  const row = {
    id: "c1",
    candidateCode: "abc",
    anonymousJobTitle: "Nurse",
    anonymousYearsOfExperience: 5,
    anonymousSpecialty: { nameEn: "ICU" },
    status: "FORWARDED" as const,
    source: "APPLIED" as const,
    doctorId: "d1",
    applicationId: "a1",
    decisionNote: "secret",
  };
  const view = facilityCandidateView(row);
  assert.deepEqual(Object.keys(view), ["candidateId", "candidateCode", "title", "specialty", "yearsOfExperience", "status"]);
  assert.equal(view.specialty, "ICU");
});
