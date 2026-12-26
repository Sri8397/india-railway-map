"use strict";

/**
 * The visitor count.  A hosted copy keeps it in Turso (hosted SQLite) over its
 * HTTP API, because a free server loses its files when it sleeps.  Without
 * Turso settings the count is a small file in the saved folder.
 */

const fs = require("fs");

// The name says whose it is, in case the database is shared with another project.
const TABLE = "CREATE TABLE IF NOT EXISTS railscanner_counters (name TEXT PRIMARY KEY, total INTEGER NOT NULL)";
const READ = "SELECT total FROM railscanner_counters WHERE name = 'visitors'";
// One statement, so two visitors at the same moment are both counted.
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
      // No file yet means nobody has been counted. A damaged one must not be overwritten.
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

/** { read, add, cookie }: the total, the total after one more, and the cookie that marks a counted browser. */
function createVisits({ url, token, file }) {
  // Browsers counted in a file that was since lost have the old cookie. The database counts them afresh.
  return url ? { ...tursoCount(url, token), cookie: "rs_visitor" } : { ...fileCount(file), cookie: "rs_seen" };
}

module.exports = { createVisits };
