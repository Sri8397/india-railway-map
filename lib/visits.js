"use strict";

const fs = require("fs");

const TABLE = "CREATE TABLE IF NOT EXISTS railscanner_counters (name TEXT PRIMARY KEY, total INTEGER NOT NULL)";
const READ = "SELECT total FROM railscanner_counters WHERE name = 'visitors'";
const ADD = `INSERT INTO railscanner_counters (name, total) VALUES ('visitors', 1)
  ON CONFLICT (name) DO UPDATE SET total = total + 1 RETURNING total`;

function tursoCount(url, token) {
  const home = url.trim().replace(/^libsql:/, "https:").replace(/\/+$/, "");

  async function total(sql) {
    const execute = (text) => ({ type: "execute", stmt: { sql: text } });
    const response = await fetch(`${home}/v2/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ requests: [execute(TABLE), execute(sql), { type: "close" }] }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`Database answered ${response.status}`);
    const { results } = await response.json();
    const failed = results.find((result) => result.type !== "ok");
    if (failed) throw new Error(`Database: ${failed.error?.message || "statement failed"}`);
    return Number(results[1].response.result.rows[0]?.[0].value ?? 0);
  }

  return { read: () => total(READ), add: () => total(ADD) };
}

function fileCount(file) {
  const read = () => {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8")).visitors || 0;
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
      return 0;
    }
  };
  return {
    read: async () => read(),
    add: async () => {
      const visitors = read() + 1;
      fs.writeFileSync(`${file}.tmp`, JSON.stringify({ visitors }));
      fs.renameSync(`${file}.tmp`, file);
      return visitors;
    },
  };
}

function createVisits({ url, token, file }) {
  return url ? { ...tursoCount(url, token), cookie: "rs_visitor" } : { ...fileCount(file), cookie: "rs_seen" };
}

module.exports = { createVisits };
