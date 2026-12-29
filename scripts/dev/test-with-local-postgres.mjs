// Corre los tests contra un PostgreSQL 16 portátil y local, como el de Backend CI.
//
//   node scripts/dev/test-with-local-postgres.mjs                  suite completa
//   node scripts/dev/test-with-local-postgres.mjs <archivo> [...]  sólo esos tests
//
// La primera vez descarga los binarios (39 MB) y crea la base. Todo vive fuera
// del repositorio, en ~/vetneb-postgres-test o en VETNEB_TEST_POSTGRES_DIR.
// Nunca lee DATABASE_URL: el destino es siempre la base local de prueba. Usa el
// puerto 5432 o, si otro PostgreSQL ya lo ocupa, uno libre.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import postgres from "postgres";

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const HOME = resolve(process.env.VETNEB_TEST_POSTGRES_DIR ?? join(homedir(), "vetneb-postgres-test"));
const BIN = join(HOME, "pgsql", "bin");
const DATA = join(HOME, "data");
const LOG = join(HOME, "postgres.log");

export const TEST_DATABASE = "portal_vetneb_ci";
const DEFAULT_PORT = 5432;
// Credencial sintética de la base local, la misma que declara Backend CI.
const LOCAL_USER = "postgres";

export const POSTGRES_PACKAGE = {
  version: "16.16.0-beta.19",
  url: "https://registry.npmjs.org/@embedded-postgres/windows-x64/-/windows-x64-16.16.0-beta.19.tgz",
  sha512: "gZaGX69jDQLBTVfw0NjgmsJvMVSkdaS24z/jXRgfpQX4oiQ2KGIGsxEpAleCGGYC7ZxWEZcAo7yGHhE0IXGQhg==",
};

export function localDatabaseUrl(port = DEFAULT_PORT, database = TEST_DATABASE) {
  const url = new URL(`postgresql://localhost:${port}/${database}`);
  url.username = LOCAL_USER;
  url.password = LOCAL_USER;
  return url.href;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function must(step, status) {
  if (status !== 0) throw new Error(`${step} terminó con código ${status}`);
}

async function installBinaries() {
  if (existsSync(join(BIN, "postgres.exe"))) return;
  if (process.platform !== "win32" || process.arch !== "x64") {
    throw new Error("La descarga automática sólo cubre Windows x64: usá un PostgreSQL 16 propio.");
  }
  console.log(`Descargando PostgreSQL ${POSTGRES_PACKAGE.version} en ${HOME}`);
  const response = await fetch(POSTGRES_PACKAGE.url);
  if (!response.ok) throw new Error(`La descarga respondió ${response.status}`);
  const archive = Buffer.from(await response.arrayBuffer());
  if (createHash("sha512").update(archive).digest("base64") !== POSTGRES_PACKAGE.sha512) {
    throw new Error("La descarga no coincide con el hash fijado: no se instala.");
  }

  mkdirSync(HOME, { recursive: true });
  const staging = mkdtempSync(join(HOME, "install-"));
  try {
    writeFileSync(join(staging, "pg.tgz"), archive);
    // El tar de Windows, no el de Git Bash: éste lee "C:" como un host remoto.
    const tar = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
    must("tar", run(tar, ["-xzf", "pg.tgz", "package/native"], { cwd: staging }));
    renameSync(join(staging, "package", "native"), join(HOME, "pgsql"));
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

function createCluster() {
  if (existsSync(join(DATA, "PG_VERSION"))) return;
  const secrets = mkdtempSync(join(HOME, "init-"));
  try {
    const passwordFile = join(secrets, "password");
    writeFileSync(passwordFile, LOCAL_USER);
    must(
      "initdb",
      run(join(BIN, "initdb.exe"), [
        "-D", DATA, "-U", LOCAL_USER, `--pwfile=${passwordFile}`, "-A", "scram-sha-256",
        "-E", "UTF8", "--locale=C", "--locale-provider=icu", "--icu-locale=en-US",
      ], { stdio: ["ignore", "ignore", "inherit"] }),
    );
  } finally {
    rmSync(secrets, { recursive: true, force: true });
  }
}

function portInUse(host) {
  return new Promise((done) => {
    const socket = connect({ host, port: DEFAULT_PORT });
    socket.once("connect", () => {
      socket.destroy();
      done(true);
    });
    socket.once("error", () => done(false));
  });
}

async function choosePort() {
  if (!(await portInUse("127.0.0.1")) && !(await portInUse("::1"))) return DEFAULT_PORT;
  return new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });
}

/** `started` dice si lo prendió esta corrida: sólo entonces se apaga al final. */
async function startServer() {
  const pgCtl = join(BIN, "pg_ctl.exe");
  if (run(pgCtl, ["-D", DATA, "status"], { stdio: "ignore" }) === 0) {
    // La cuarta línea de postmaster.pid es el puerto del servidor ya prendido.
    const port = Number(readFileSync(join(DATA, "postmaster.pid"), "utf8").split(/\r?\n/)[3]);
    return { port, started: false };
  }
  const port = await choosePort();
  const options = `-c listen_addresses=localhost -c port=${port} -c timezone=UTC`;
  must("pg_ctl start", run(pgCtl, ["-D", DATA, "-l", LOG, "-o", options, "-w", "start"], { stdio: "ignore" }));
  return { port, started: true };
}

function stopServer() {
  run(join(BIN, "pg_ctl.exe"), ["-D", DATA, "-m", "fast", "-w", "stop"], { stdio: "ignore" });
}

async function createDatabase(port) {
  const sql = postgres(localDatabaseUrl(port, "postgres"), { max: 1 });
  try {
    const found = await sql`select 1 from pg_database where datname = ${TEST_DATABASE}`;
    if (found.length === 0) await sql`create database ${sql(TEST_DATABASE)}`;
  } finally {
    await sql.end();
  }
}

function runTests(port, files) {
  const url = localDatabaseUrl(port);
  const env = { ...process.env, DATABASE_URL: url, SUPABASE_DB_URL: url };
  const drizzleKit = join(REPO_ROOT, "node_modules", "drizzle-kit", "bin.cjs");
  must("db:migrate", run(process.execPath, [drizzleKit, "migrate"], { cwd: REPO_ROOT, env }));

  // Los mismos flags que `pnpm test`; el último argumento es su glob.
  const { scripts } = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
  const [, ...args] = scripts.test.replaceAll('"', "").split(" ");
  const glob = args.pop();
  return run(process.execPath, [...args, ...(files.length > 0 ? files : [glob])], { cwd: REPO_ROOT, env });
}

async function main() {
  // Ctrl+C corta los tests, pero no a este proceso: le queda apagar el servidor.
  process.on("SIGINT", () => {});
  await installBinaries();
  createCluster();
  const { port, started } = await startServer();
  console.log(`PostgreSQL de prueba en localhost:${port}`);
  try {
    await createDatabase(port);
    return runTests(port, process.argv.slice(2));
  } finally {
    if (started) stopServer();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
