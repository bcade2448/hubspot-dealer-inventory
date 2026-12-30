import { test } from "node:test";
import assert from "node:assert/strict";
import { ensureLeadForm, LEAD_FORM_NAME } from "./lead-form.js";

function rec(existing: any[] = [], createStatus = 201) {
  const calls: any[] = [];
  const http = (async (url: any, init: any) => {
    calls.push({ url: String(url), method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (!init?.method) return new Response(JSON.stringify({ results: existing }), { status: 200 });
    return new Response(JSON.stringify(createStatus < 300 ? { id: "new-guid" } : { message: "nope" }), { status: createStatus });
  }) as any;
  return { calls, http };
}

test("adopts the form we created previously instead of making a duplicate every install", async () => {
  const { calls, http } = rec([{ id: "existing-guid", name: LEAD_FORM_NAME }]);
  assert.equal(await ensureLeadForm("tok", http), "existing-guid");
  assert.ok(!calls.some((c) => c.method === "POST"), "no second form created");
});

test("creates the form when the portal has none, requesting only default contact fields", async () => {
  const { calls, http } = rec([]);
  assert.equal(await ensureLeadForm("tok", http), "new-guid");
  const post = calls.find((c) => c.method === "POST");
  assert.equal(post.body.name, LEAD_FORM_NAME);
  const names = post.body.fieldGroups[0].fields.map((f: any) => f.name);
  assert.deepEqual(names, ["firstname", "lastname", "email", "phone", "message"],
    "all HubSpot defaults — a custom property would need a schema scope we do not request");
  assert.ok(post.body.fieldGroups[0].fields.every((f: any) => f.objectTypeId === "0-1"), "fields target the contact object");
  // The live API rejected the first version for exactly this: "required fields were not set:
  // [validation]" — required on every field, not only the validated ones.
  assert.ok(post.body.fieldGroups[0].fields.every((f: any) => f.validation), "every field carries a validation object");
});

test("a form with a different name is ignored, not adopted", async () => {
  const { calls, http } = rec([{ id: "someone-elses", name: "Contact Us" }]);
  assert.equal(await ensureLeadForm("tok", http), "new-guid");
  assert.ok(calls.some((c) => c.method === "POST"), "creates our own rather than hijacking a dealer's form");
});

test("a failed create surfaces the status rather than returning a broken id", async () => {
  const { http } = rec([], 403);
  await assert.rejects(() => ensureLeadForm("tok", http), /lead form create failed: 403/);
});
