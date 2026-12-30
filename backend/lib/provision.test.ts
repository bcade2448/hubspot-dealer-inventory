import { test } from "node:test";
import assert from "node:assert/strict";
import { createInventoryTable, type Http } from "./provision.js";
import { INVENTORY_TABLE } from "./inventory-table.js";

const DUP_409 = () =>
  new Response(JSON.stringify({ category: "OBJECT_ALREADY_EXISTS", message: "Already tables `999` have the same name / label." }), { status: 409 });
// a GET-by-name response whose columns exactly match INVENTORY_TABLE (compatible)
const compatibleTable = (id: string) =>
  new Response(JSON.stringify({ id, useForPages: true, columns: INVENTORY_TABLE.columns.map((c) => ({ name: c.name, type: c.type })) }), { status: 200 });

test("createInventoryTable creates + publishes and returns id", async () => {
  const calls: any[] = [];
  const http: Http = async (url, init) => {
    const u = String(url);
    calls.push({ u, method: init?.method });
    if (u.endsWith("/tables")) return new Response(JSON.stringify({ id: "123" }), { status: 201 });
    return new Response("{}", { status: 200 });
  };
  const id = await createInventoryTable("tok", http);
  assert.equal(id, "123");
  assert.ok(calls.some((c) => c.u.endsWith("/tables") && c.method === "POST"), "created table");
  assert.ok(calls.some((c) => c.u.includes("/123/draft/publish")), "published table");
});

test("createInventoryTable throws on API error", async () => {
  const http: Http = async () => new Response("bad", { status: 400 });
  await assert.rejects(() => createInventoryTable("tok", http));
});

test("adopts an existing compatible table on a 409 duplicate (returns its id, does not publish)", async () => {
  const calls: any[] = [];
  const http: Http = async (url, init) => {
    const u = String(url);
    calls.push({ u, method: init?.method });
    if (u.endsWith("/tables") && init?.method === "POST") return DUP_409();
    if (u.endsWith(`/tables/${INVENTORY_TABLE.name}`)) return compatibleTable("373632264");
    return new Response("{}", { status: 200 });
  };
  const id = await createInventoryTable("tok", http);
  assert.equal(id, "373632264", "adopted the existing table's id");
  assert.ok(calls.some((c) => c.u.endsWith(`/tables/${INVENTORY_TABLE.name}`) && (c.method === undefined || c.method === "GET")), "looked up existing table by name");
  assert.ok(!calls.some((c) => c.u.includes("/draft/publish")), "does not publish an already-existing table");
});

test("rethrows a 409 that is NOT a duplicate-name conflict", async () => {
  const http: Http = async () => new Response(JSON.stringify({ category: "VALIDATION_ERROR", message: "nope" }), { status: 409 });
  await assert.rejects(() => createInventoryTable("tok", http), /409/);
});

test("refuses to adopt an incompatible existing table (missing column)", async () => {
  const http: Http = async (url, init) => {
    const u = String(url);
    if (u.endsWith("/tables") && init?.method === "POST") return DUP_409();
    if (u.endsWith(`/tables/${INVENTORY_TABLE.name}`))
      return new Response(JSON.stringify({ id: "5", useForPages: true, columns: [{ name: "vin", type: "TEXT" }] }), { status: 200 });
    return new Response("{}", { status: 200 });
  };
  await assert.rejects(() => createInventoryTable("tok", http), /incompatible/);
});

test("adopts a table that predates the `source` column — sync degrades gracefully instead", async () => {
  const older = INVENTORY_TABLE.columns.filter((c) => c.name !== "source").map((c) => ({ name: c.name, type: c.type }));
  const http: Http = async (url, init) => {
    const u = String(url);
    if (u.endsWith("/tables") && init?.method === "POST") return DUP_409();
    if (u.endsWith(`/tables/${INVENTORY_TABLE.name}`)) return new Response(JSON.stringify({ id: "5", useForPages: true, columns: older }), { status: 200 });
    return new Response("{}", { status: 200 });
  };
  assert.equal(await createInventoryTable("tok", http), "5");
});

test("refuses to adopt a table whose columns are missing entirely (malformed response)", async () => {
  const http: Http = async (url, init) => {
    const u = String(url);
    if (u.endsWith("/tables") && init?.method === "POST") return DUP_409();
    if (u.endsWith(`/tables/${INVENTORY_TABLE.name}`)) return new Response(JSON.stringify({ id: "5", useForPages: true }), { status: 200 });
    return new Response("{}", { status: 200 });
  };
  await assert.rejects(() => createInventoryTable("tok", http), /no columns/);
});

test("refuses to adopt an existing table that is not enabled for pages", async () => {
  const http: Http = async (url, init) => {
    const u = String(url);
    if (u.endsWith("/tables") && init?.method === "POST") return DUP_409();
    if (u.endsWith(`/tables/${INVENTORY_TABLE.name}`))
      return new Response(JSON.stringify({ id: "6", useForPages: false, columns: INVENTORY_TABLE.columns.map((c) => ({ name: c.name, type: c.type })) }), { status: 200 });
    return new Response("{}", { status: 200 });
  };
  await assert.rejects(() => createInventoryTable("tok", http), /incompatible|useForPages/);
});
