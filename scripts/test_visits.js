"use strict";
/** Checks the visitor count in a file and in a stand-in for Turso. Uses no network beyond this computer. */
const assert = require("node:assert");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { createVisits } = require("../lib/visits");

/** Just enough of Turso's /v2/pipeline, on real SQLite. */
function fakeTurso(token) {
  const sqlite = new DatabaseSync(":memory:");
  return http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    if (req.url !== "/v2/pipeline" || req.headers.authorization !== `Bearer ${token}`) return res.writeHead(401).end();
    const results = JSON.parse(raw).requests.map(({ type, stmt }) => {
      if (type === "close") return { type: "ok", response: { type: "close" } };
      try {
        const rows = sqlite.prepare(stmt.sql).all().map((row) => Object.values(row).map((v) => ({ type: "integer", value: String(v) })));
        return { type: "ok", response: { type: "execute", result: { cols: [], rows } } };
      } catch (error) {
        return { type: "error", error: { message: error.message } };
      }
    });
    res.end(JSON.stringify({ baton: null, base_url: null, results }));
  });
}

(async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "visits-"));
  const file = path.join(folder, "visits.json");
  const turso = fakeTurso("right");
  await new Promise((done) => turso.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${turso.address().port}/`;
  try {
    for (const settings of [{ file }, { url, token: "right", file }]) {
      const visits = createVisits(settings);
      assert.strictEqual(await visits.read(), 0);
      assert.strictEqual(await visits.add(), 1);
      await Promise.all(Array.from({ length: 20 }, () => visits.add()));
      // A new copy is what a restarted server has.
      assert.strictEqual(await createVisits(settings).read(), 21);
    }
    assert.notStrictEqual(createVisits({ file }).cookie, createVisits({ url, file }).cookie);
    await assert.rejects(createVisits({ url, token: "wrong", file }).add(), /401/);
    fs.writeFileSync(file, "damaged");
    await assert.rejects(createVisits({ file }).add());
    assert.strictEqual(fs.readFileSync(file, "utf8"), "damaged");
    console.log("Visitor count: all checks passed.");
  } finally {
    turso.close();
    fs.rmSync(folder, { recursive: true });
  }
})();
