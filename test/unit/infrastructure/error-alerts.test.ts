import assert from "node:assert/strict";
import test from "node:test";

import type { ErrorAlertLine } from "../../../server/lib/error-alerts.ts";

process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/postgres";
process.env.SUPABASE_DB_URL ??= process.env.DATABASE_URL;

const { sendErrorAlertEmail, sendPublicBucketAlertEmail } = await import(
  "../../../server/lib/email.ts"
);
const { alertPublicBucket, createErrorAlerts, describeFailedPage } = await import(
  "../../../server/lib/error-alerts.ts"
);

const MINUTE = 60_000;

function createHarness(send?: () => Promise<void>) {
  const sent: Array<{ lines: ErrorAlertLine[]; since: Date }> = [];
  const scheduled: Array<{ run: () => void; delayMs: number }> = [];
  let now = Date.UTC(2026, 11, 30);
  const alerts = createErrorAlerts({
    now: () => now,
    schedule: (run, delayMs) => void scheduled.push({ run, delayMs }),
    send: async (alert) => {
      sent.push(alert);
      await send?.();
    },
  });

  return {
    alerts,
    sent,
    scheduled,
    async elapse() {
      const { run, delayMs } = scheduled.shift()!;
      now += delayMs;
      run();
      await new Promise(setImmediate);
      return delayMs;
    },
  };
}

test("el primer aviso sale al minuto y los siguientes, uno por hora", async () => {
  const { alerts, sent, scheduled, elapse } = createHarness();
  const failure = { source: "api", where: "GET /api/reports (500)" } as const;

  alerts.record({ ...failure, requestId: "a" });
  alerts.record({ ...failure, requestId: "b" });
  alerts.record({ source: "api", where: "GET /health (503)" });
  assert.deepEqual(scheduled.map(({ delayMs }) => delayMs), [MINUTE]);
  await elapse();
  assert.deepEqual(sent.splice(0).map(({ lines }) => lines), [[
    { ...failure, requestId: "b", count: 2 },
    { source: "api", where: "GET /health (503)", count: 1 },
  ]]);

  alerts.record(failure);
  assert.equal(await elapse(), 60 * MINUTE);
  assert.deepEqual(sent.map(({ lines }) => lines), [[{ ...failure, count: 1 }]]);
});

test("una página que falla una vez no despierta a nadie y tres veces sí", async () => {
  const { alerts, sent, elapse } = createHarness();
  const failure = { source: "page", where: "/dashboard/informes" } as const;

  alerts.record(failure);
  await elapse();
  assert.equal(sent.at(0), undefined);

  for (let index = 0; index < 3; index += 1) alerts.record(failure);
  assert.equal(await elapse(), MINUTE);
  assert.deepEqual(sent[0].lines, [{ ...failure, count: 3 }]);
});

test("los avisos de página no demoran ni desplazan los errores del servidor", async () => {
  const { alerts, sent, elapse } = createHarness();
  const failure = { source: "api", where: "GET /api/reports (500)" } as const;

  for (let index = 0; index < 3; index += 1) alerts.record({ source: "page", where: "/login" });
  assert.equal(await elapse(), MINUTE);

  // Con el correo de páginas en pausa y su lista llena, el del servidor sale al minuto.
  for (let index = 0; index < 30; index += 1) alerts.record({ source: "page", where: `/p${index}` });
  alerts.record(failure);
  assert.equal(await elapse(), 60 * MINUTE);
  assert.equal(await elapse(), MINUTE);

  assert.deepEqual(sent.map(({ lines }) => lines.length), [1, 20, 1]);
  assert.deepEqual(sent[2].lines, [{ ...failure, count: 1 }]);
});

test("un aviso que no se pudo mandar no rompe los siguientes y la lista está acotada", async () => {
  const { alerts, sent, elapse } = createHarness(() => Promise.reject(new Error("sin correo")));

  for (let index = 0; index < 50; index += 1) alerts.record({ source: "api", where: `GET /r${index} (500)` });
  await elapse();
  assert.equal(sent[0].lines.at(-1)?.where, "GET /r19 (500)");

  alerts.record({ source: "api", where: "GET /otra (500)" });
  await elapse();
  assert.equal(sent.at(-1)?.lines[0].where, "GET /otra (500)");
});

test("la página que falló se describe sin códigos, nombres ni parámetros", () => {
  const pages: Array<[unknown, string | null]> = [
    ["/", "/"],
    ["/dashboard/admin?module=reports#x", "/dashboard/admin"],
    ["/verificar/0123456789ABCDEFGHJK", "/verificar/:id"],
    ["/profesionales/ciudad/rosario", "/profesionales/ciudad/:id"],
    ["/particulares/Paciente/Ejemplo/a/b/c", "/particulares/:id/:id/:id"],
    ["/otro-sitio", null],
    ["https://portal.example/", null],
    [`/login/${"x".repeat(300)}`, null],
    [null, null],
  ];

  for (const [value, expected] of pages) assert.equal(describeFailedPage(value), expected);
});

function createEmailHarness() {
  const messages: Array<{ to: string; subject: string; text: string }> = [];
  const dependencies = {
    config: {
      alertTo: ["guardia@example.test"],
      contactTo: [],
      corsOrigins: [],
      publicSiteUrl: undefined,
      isProduction: true,
      gmailApi: { enabled: false },
      smtp: { enabled: true, host: "smtp.alertas.test", port: 587, secure: false, user: "u", pass: "p", from: "x@example.test" },
    },
    createSmtpTransport: () => ({
      sendMail: async (message: { to: string; subject: string; text: string }) => {
        messages.push(message);
        return { messageId: "1" };
      },
    }),
    fetch: () => Promise.reject(new Error("no debe usarse")),
  } as unknown as NonNullable<Parameters<typeof sendErrorAlertEmail>[1]>;

  return { messages, dependencies };
}

test("SEC-18: el aviso de almacenamiento público llega a la guardia y dice qué hacer", async () => {
  const { messages, dependencies } = createEmailHarness();

  assert.equal(await sendPublicBucketAlertEmail(dependencies), true);
  const [message, ...others] = messages;
  assert.deepEqual(others, []);
  assert.equal(message.to, "guardia@example.test");
  assert.match(message.subject, /almacenamiento de informes está público/);
  assert.match(message.text, /desactivar «Public bucket»/);
  assert.equal(/https?:|supabase\.co/.test(message.text), false);

  const withoutRecipients = { ...dependencies, config: { ...dependencies.config, alertTo: [] } };
  assert.equal(await sendPublicBucketAlertEmail(withoutRecipients), false);
  assert.deepEqual(messages, [message]);
});

async function collectPublicBucketWarnings(send: () => Promise<boolean>) {
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (line: unknown) => void warnings.push(String(line));

  try {
    assert.doesNotThrow(() => alertPublicBucket(send));
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    console.warn = originalWarn;
  }

  return warnings;
}

test("SEC-18: sin destinatarios o sin correo configurado, queda en los registros que el aviso no salió", async () => {
  const { messages, dependencies } = createEmailHarness();
  const { config } = dependencies;
  const withoutRecipients = { ...dependencies, config: { ...config, alertTo: [] } };
  const withoutTransport = {
    ...dependencies,
    config: { ...config, smtp: { ...config.smtp, enabled: false } },
  };

  for (const unavailable of [withoutRecipients, withoutTransport]) {
    const warnings = await collectPublicBucketWarnings(() => sendPublicBucketAlertEmail(unavailable));
    const notSent = warnings
      .map((line) => JSON.parse(line))
      .filter(({ event }) => event === "PUBLIC_BUCKET_ALERT_NOT_SENT");

    assert.deepEqual(notSent.map(({ context }) => context), [{ reason: "email_not_configured" }]);
  }
  assert.deepEqual(messages, []);

  assert.deepEqual(await collectPublicBucketWarnings(() => sendPublicBucketAlertEmail(dependencies)), []);
  assert.deepEqual(messages.map(({ to }) => to), ["guardia@example.test"]);
});

test("SEC-18: si el correo falla, el arranque sigue y queda en los registros sin el detalle", async () => {
  const warnings = await collectPublicBucketWarnings(() =>
    Promise.reject(new TypeError("smtp.privado.test")),
  );

  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /"event":"PUBLIC_BUCKET_ALERT_NOT_SENT"/);
  assert.match(warnings[0], /"errorName":"TypeError"/);
  assert.equal(warnings[0].includes("smtp.privado"), false);
});

test("el email del aviso dice qué falló, cuántas veces y el número de pedido", async () => {
  const { messages, dependencies } = createEmailHarness();
  const alert = {
    since: new Date("2026-12-30T15:00:00.000Z"),
    lines: [
      { source: "api", where: "GET /api/reports (500)", count: 2, requestId: "pedido-1" },
      { source: "page", where: "/login", count: 1 },
    ] satisfies ErrorAlertLine[],
  };

  assert.equal(await sendErrorAlertEmail(alert, dependencies), true);
  const [message, ...others] = messages;
  assert.deepEqual(others, []);
  assert.equal(message.to, "guardia@example.test");
  assert.equal(message.subject, "[VETNEB] El portal tuvo 3 errores");
  assert.match(message.text, /- Servidor GET \/api\/reports \(500\): 2 veces \(último pedido: pedido-1\)\n- Página \/login: 1 vez\n/);

  assert.equal(
    await sendErrorAlertEmail(alert, { ...dependencies, config: { ...dependencies.config, alertTo: [] } }),
    false,
  );
  assert.deepEqual(messages, [message]);
});
