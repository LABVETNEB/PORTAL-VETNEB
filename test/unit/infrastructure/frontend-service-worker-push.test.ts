import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { readSourceFile } from "../../helpers/tracked-source-files.ts";

const ORIGIN = "https://portal.vetneb.example";

type Notice = { title: string; body: string; tag: string; data: { url: string } };

function startWorker(openPages: string[] = []) {
  const listeners = new Map<string, (event: object) => void>();
  const shown: Notice[] = [];
  const windows: string[] = [];
  const scope = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: (event: object) => void) => listeners.set(type, listener),
    registration: {
      showNotification: async (title: string, options: Omit<Notice, "title">) => void shown.push({ title, ...options }),
    },
    clients: {
      matchAll: async () =>
        openPages.map((path) => ({
          url: ORIGIN + path,
          focus: async () => void windows.push(`foco ${path}`),
        })),
      openWindow: async (url: string) => void windows.push(`abre ${url}`),
    },
  };
  vm.runInNewContext(readSourceFile("frontend/public/sw.js"), { self: scope, URL, Set, Object });

  const dispatch = async (type: string, event: object) => {
    const pending: Array<Promise<unknown>> = [];
    listeners.get(type)?.({ ...event, waitUntil: (work: Promise<unknown>) => pending.push(work) });
    await Promise.all(pending);
  };

  return { dispatch, shown, windows };
}

test("cada aviso tiene un texto fijo: lo que mande el servidor de más no se muestra", async () => {
  const worker = startWorker();
  const push = (json: () => unknown) => worker.dispatch("push", { data: { json } });

  await push(() => ({ kind: "report-clinic", body: "Paciente Ejemplo", url: "https://ajeno.example" }));
  await push(() => ({ kind: "report-particular" }));
  await push(() => ({ kind: "constructor" }));
  await push(() => {
    throw new SyntaxError("roto");
  });
  await worker.dispatch("push", { data: null });

  assert.deepEqual(
    worker.shown.map(({ title, body, data }) => [title, body, data.url]),
    [
      ["Portal VETNEB", "Hay un informe nuevo para su clínica.", "/dashboard/informes"],
      ["Portal VETNEB", "El informe de su mascota ya está disponible.", "/particulares"],
      ...Array(3).fill(["Portal VETNEB", "Hay novedades en el portal.", "/"]),
    ],
  );
});

test("tocar el aviso vuelve a la ventana abierta o abre una nueva", async () => {
  let closed = 0;
  const notification = { close: () => (closed += 1), data: { url: "/dashboard/informes" } };

  const reused = startWorker(["/", "/dashboard/informes?page=2"]);
  await reused.dispatch("notificationclick", { notification });
  assert.deepEqual(reused.windows, ["foco /dashboard/informes?page=2"]);

  const opened = startWorker(["/"]);
  await opened.dispatch("notificationclick", { notification });
  assert.deepEqual(opened.windows, ["abre /dashboard/informes"]);
  assert.equal(closed, 2);
});
