import assert from "node:assert/strict";
import test from "node:test";

import {
  isStepUpRequiredResponse,
  registerAdminStepUpHandler,
  requestAdminStepUp,
  STEP_UP_REQUIRED_CODE,
} from "../../../../frontend/src/lib/admin-step-up.ts";

test("sin diálogo montado no hay reconfirmación posible", async () => {
  assert.equal(await requestAdminStepUp(), false);
});

test("los pedidos simultáneos comparten una sola reconfirmación", async () => {
  let calls = 0;
  const unregister = registerAdminStepUpHandler(async () => {
    calls += 1;
    return true;
  });

  const results = await Promise.all([requestAdminStepUp(), requestAdminStepUp()]);

  assert.deepEqual(results, [true, true]);
  assert.equal(calls, 1);
  assert.equal(await requestAdminStepUp(), true);
  assert.equal(calls, 2);
  unregister();
  assert.equal(await requestAdminStepUp(), false);
});

test("un fallo del diálogo cuenta como no confirmado", async () => {
  const unregister = registerAdminStepUpHandler(async () => {
    throw new Error("boom");
  });

  assert.equal(await requestAdminStepUp(), false);
  unregister();
});

test("sólo el código de step-up se reconoce y la respuesta sigue legible", async () => {
  const stepUp = new Response(JSON.stringify({ code: STEP_UP_REQUIRED_CODE }), { status: 403 });
  const other = new Response(JSON.stringify({ error: "Prohibido" }), { status: 403 });
  const empty = new Response("no json", { status: 403 });

  assert.equal(await isStepUpRequiredResponse(stepUp), true);
  assert.equal((await stepUp.json()).code, STEP_UP_REQUIRED_CODE);
  assert.equal(await isStepUpRequiredResponse(other), false);
  assert.equal(await isStepUpRequiredResponse(empty), false);
});
