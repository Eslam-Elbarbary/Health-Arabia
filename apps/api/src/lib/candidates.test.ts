import { test } from "node:test";
import assert from "node:assert/strict";
import { CANDIDATE_CODE_RE, canTransition, doctorFacingStatus, facilityCandidateView, generateCandidateCode, withCandidateCodeRetry } from "./candidates";

test("canTransition", () => {
  assert.equal(canTransition("PLATFORM_REVIEW", "FORWARDED"), true);
  assert.equal(canTransition("HIRED", "FORWARDED"), false);
  assert.equal(canTransition("SELECTED", "FORWARDED"), true);
});

test("doctorFacingStatus", () => {
  assert.equal(doctorFacingStatus({ status: "FORWARDED", source: "RECOMMENDED" }, false), null);
  assert.equal(doctorFacingStatus({ status: "FORWARDED", source: "APPLIED" }, false), "UNDER_REVIEW");
  assert.equal(doctorFacingStatus({ status: "SELECTED", source: "RECOMMENDED" }, true), "OFFER_RECEIVED");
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
    doctor: { rankId: "r1", rank: { nameEn: "Consultant" }, userId: "u1", fullName: "Secret Name" },
  };
  const view = facilityCandidateView(row, "r1");
  // The professional level (and whether it matches the job) is the only addition: a classification, never identifying
  assert.deepEqual(Object.keys(view).sort(), ["candidateId", "candidateCode", "level", "levelMatchesJob", "specialty", "status", "title", "yearsOfExperience"].sort());
  assert.equal(view.level, "Consultant");
  assert.equal(view.levelMatchesJob, true);
  assert.deepEqual(Object.keys(view).filter((k) => ["fullName", "userId", "doctorId", "decisionNote"].includes(k)), []);
  assert.deepEqual(["candidateId", "candidateCode", "title", "specialty", "yearsOfExperience", "status"].filter((k) => k in view), ["candidateId", "candidateCode", "title", "specialty", "yearsOfExperience", "status"]);
  assert.equal(view.specialty, "ICU");
  assert.equal(view.title, "ICU specialist", "title is structured, never the free text");
});

test("generateCandidateCode uses the shared CAND-XXXXXX format", () => {
  const codes = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const c = generateCandidateCode();
    assert.match(c, CANDIDATE_CODE_RE);
    codes.add(c);
  }
  assert.ok(codes.size > 190, "codes are random");
});

test("withCandidateCodeRetry retries only candidateCode collisions", async () => {
  const codeErr = Object.assign(new Error("dup"), { code: "P2002", meta: { driverAdapterError: { cause: { constraint: { index: "JobCandidate_candidateCode_key" } } } } });
  const otherErr = Object.assign(new Error("dup"), { code: "P2002", meta: { driverAdapterError: { cause: { constraint: { index: "JobCandidate_jobId_doctorId_key" } } } } });
  let calls = 0;
  const out = await withCandidateCodeRetry(async () => {
    calls++;
    if (calls < 3) throw codeErr;
    return "ok";
  });
  assert.equal(out, "ok");
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(withCandidateCodeRetry(async () => { calls++; throw otherErr; }));
  assert.equal(calls, 1);
  calls = 0;
  await assert.rejects(withCandidateCodeRetry(async () => { calls++; throw codeErr; }, 4));
  assert.equal(calls, 4);
});
