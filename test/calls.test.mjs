// 0.2.2 could not create a webhook with its default event, and every bulk and
// travel-rule call was refused with 422. Contract: KYT openapi.json.
import assert from "node:assert/strict";
import test from "node:test";
import { KYT } from "../dist/index.js";

function client(reply = {}, type = "application/json") {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: new URL(url), body: init.body && JSON.parse(init.body) });
    return new Response(typeof reply === "string" ? reply : JSON.stringify(reply), { headers: { "content-type": type } });
  };
  return { kyt: new KYT({ apiKey: "k", fetchImpl }), calls };
}

test("webhook default event is one the API accepts", async () => {
  const { kyt, calls } = client();
  await kyt.webhooks.create("https://x.test");
  assert.deepEqual(calls[0].body.events, ["screening.high_risk"]);
});

test("bulk sends items and ids, and export returns CSV text", async () => {
  const { kyt, calls } = client("address,chain\n", "text/csv; charset=utf-8");
  assert.equal(await kyt.bulk.export(["1", "2"]), "address,chain\n");
  assert.equal(calls[0].url.searchParams.get("ids"), "1,2");
  const b = client();
  await b.kyt.bulk.screen([{ address: "a" }]);
  await b.kyt.bulk.status(["1"]);
  assert.deepEqual(b.calls[0].body, { items: [{ address: "a" }] });
  assert.equal(b.calls[1].url.searchParams.get("ids"), "1");
});

test("travel rule, transaction and monitor bodies", async () => {
  const { kyt, calls } = client();
  await kyt.travelRule.check("0xa", "0xb", 5000);
  await kyt.screen.transaction("0xh");
  await kyt.monitor.register("0xa", { webhookUrl: "https://x.test" });
  assert.equal(calls[0].body.originator_address, "0xa");
  assert.equal(calls[0].body.beneficiary_address, "0xb");
  assert.deepEqual(calls[1].body, { type: "transaction", value: "0xh", chain: "ethereum" });
  assert.equal(calls[2].body.address, "0xa");
});

test("wait never returns an unfinished screen", async () => {
  const { kyt } = client({ id: "s", status: "queued" });
  await assert.rejects(kyt.screen.wait({ id: "s", status: "queued" }, 0, 0));
  const done = client({ id: "s", status: "complete" });
  assert.equal((await done.kyt.screen.wait({ id: "s", status: "queued" }, 1000, 0)).status, "complete");
});

test("a non-JSON error is a KYTError, not a crash", async () => {
  const kyt = new KYT({ apiKey: "k", fetchImpl: async () => new Response("Internal Server Error", { status: 500 }) });
  await assert.rejects(kyt.health(), (e) => e.name === "KYTError" && e.status === 500 && e.body === "Internal Server Error");
});
