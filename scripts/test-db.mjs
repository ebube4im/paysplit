// Starts/stops the local throwaway Postgres cluster used by integration tests (Windows/macOS/Linux).
// Requires a local PostgreSQL install; set PG_BIN to its bin directory if it is not on PATH.
// The cluster lives in ./.pgdata (git-ignored), listens on localhost:54329, trust auth, db paysplit_test.
import { existsSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";

const PORT = "54329";
const DATA = path.resolve(".pgdata");
const exe = (name) => {
  const bin = process.env.PG_BIN;
  const file = process.platform === "win32" ? `${name}.exe` : name;
  return bin ? path.join(bin, file) : file;
};
const run = (name, args) => spawnSync(exe(name), args, { stdio: "inherit" });
const cmd = process.argv[2];

if (cmd === "start") {
  if (!existsSync(DATA)) {
    run("initdb", ["-D", DATA, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C"]);
  }
  // Detached so this script returns while the server keeps running.
  spawn(
    exe("pg_ctl"),
    [
      "-D",
      DATA,
      "-o",
      `-p ${PORT} -c listen_addresses=localhost`,
      "-l",
      path.join(DATA, "server.log"),
      "start",
    ],
    {
      detached: true,
      stdio: "ignore",
    },
  ).unref();
  for (let i = 0; i < 30; i++) {
    const r = spawnSync(exe("pg_isready"), ["-h", "localhost", "-p", PORT]);
    if (r.status === 0) break;
    await new Promise((res) => setTimeout(res, 500));
  }
  spawnSync(
    exe("psql"),
    ["-h", "localhost", "-p", PORT, "-U", "postgres", "-c", "create database paysplit_test"],
    { stdio: "ignore" },
  );
  console.log(`test postgres ready: postgres://postgres@localhost:${PORT}/paysplit_test`);
} else if (cmd === "stop") {
  run("pg_ctl", ["-D", DATA, "stop", "-m", "fast"]);
} else {
  console.error("usage: node scripts/test-db.mjs start|stop");
  process.exit(1);
}
