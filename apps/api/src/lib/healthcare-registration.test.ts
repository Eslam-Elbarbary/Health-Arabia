import assert from "node:assert/strict";
import test from "node:test";
import { claimUploadedFile } from "./healthcare-registration";

const ID = "01a22000-0000-7000-8000-000000000001";
// Fake transaction: one file row, honours the ownerId / OR filter the function builds
function fakeTx(file: { id: string; kind: string; ownerId: string | null }) {
  const updates: unknown[] = [];
  return {
    updates,
    fileAsset: {
      findFirst: async ({ where }: any) => {
        const ownerOk = (where.OR as Array<{ ownerId: string | null }>).some((o) => o.ownerId === file.ownerId);
        return where.id === file.id && where.kind.in.includes(file.kind) && ownerOk ? { id: file.id, originalName: "x" } : null;
      },
      update: async (a: unknown) => { updates.push(a); },
    },
  };
}

test("anonymous upload is claimed by an anonymous registration", async () => {
  const tx = fakeTx({ id: ID, kind: "PROFILE_PHOTO", ownerId: null });
  await claimUploadedFile(tx, ID, ["PROFILE_PHOTO"], "new-user", "profile photo");
  assert.equal(tx.updates.length, 1);
});

test("upload made while signed in (owned by the uploader) is claimed when the same user registers", async () => {
  const tx = fakeTx({ id: ID, kind: "PROFILE_PHOTO", ownerId: "admin-1" });
  await claimUploadedFile(tx, ID, ["PROFILE_PHOTO"], "new-user", "profile photo", "admin-1");
  assert.equal(tx.updates.length, 1);
});

test("a file owned by somebody else is never claimable", async () => {
  const tx = fakeTx({ id: ID, kind: "PROFILE_PHOTO", ownerId: "someone-else" });
  await assert.rejects(claimUploadedFile(tx, ID, ["PROFILE_PHOTO"], "new-user", "profile photo", "admin-1"), /not available/);
  await assert.rejects(claimUploadedFile(tx, ID, ["PROFILE_PHOTO"], "new-user", "profile photo"), /not available/);
});

test("a signed-out registration cannot claim a file owned by a user", async () => {
  const tx = fakeTx({ id: ID, kind: "CV", ownerId: "admin-1" });
  await assert.rejects(claimUploadedFile(tx, ID, ["CV"], "new-user", "CV", null), /not available/);
});
