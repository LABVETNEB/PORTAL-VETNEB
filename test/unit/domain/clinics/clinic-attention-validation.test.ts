import assert from "node:assert/strict";
import test from "node:test";

import { parseClinicAttentionPatch } from "../../../../server/features/clinics/domain/index.ts";
import { parseGuideEvent } from "../../../../server/features/public-professionals/domain/index.ts";

const slot = (day: number, open: string, close: string) => ({ day, open, close });

test("la atención de la clínica se guarda ordenada y sólo con lo que vino en el pedido", () => {
  assert.deepEqual(parseClinicAttentionPatch(undefined), { ok: true, data: {} });
  assert.deepEqual(parseClinicAttentionPatch({ isOpen24h: true, clinicId: 9 }), {
    ok: true,
    data: { isOpen24h: true },
  });
  assert.deepEqual(
    parseClinicAttentionPatch({
      province: "Córdoba",
      emergencyPhone: "  +54 353 412-3456 ",
      handlesEmergencies: false,
      openingHours: [slot(2, "20:00", "02:00"), slot(1, "16:00", "20:00"), slot(1, "08:30", "12:30")],
      staff: [
        { name: "  Ana   Prueba ", specialty: " Cardiología " },
        { name: "", specialty: "" },
        { name: "Luis Ensayo" },
      ],
    }),
    {
      ok: true,
      data: {
        province: "Córdoba",
        emergencyPhone: "+54 353 412-3456",
        handlesEmergencies: false,
        openingHours: [slot(1, "08:30", "12:30"), slot(1, "16:00", "20:00"), slot(2, "20:00", "02:00")],
        staff: [
          { name: "Ana Prueba", specialty: "Cardiología" },
          { name: "Luis Ensayo", specialty: "" },
        ],
      },
    },
  );
  assert.deepEqual(parseClinicAttentionPatch({ province: "", emergencyPhone: null, staff: [], openingHours: [] }), {
    ok: true,
    data: { province: null, emergencyPhone: null, staff: [], openingHours: [] },
  });
});

test("la atención de la clínica rechaza lo que no se puede mostrar", () => {
  const rejected: Array<[Record<string, unknown> | string, RegExp]> = [
    ["texto", /no son válidos/],
    [{ province: "Montevideo" }, /provincia de la lista/],
    [{ emergencyPhone: "llamar a la guardia" }, /teléfono de urgencias/],
    [{ openingHours: "lunes" }, /horarios de atención/],
    [{ openingHours: [slot(8, "08:00", "12:00")] }, /horarios de atención/],
    [{ openingHours: [slot(1, "8", "12:00")] }, /Complete la hora/],
    [{ openingHours: [slot(1, "08:00", "08:00")] }, /no pueden ser iguales/],
    [{ openingHours: [slot(1, "08:00", "13:00"), slot(1, "12:00", "20:00")] }, /superponerse/],
    [{ openingHours: [slot(1, "08:00", "02:00"), slot(1, "12:00", "20:00")] }, /superponerse/],
    [
      { openingHours: [slot(1, "08:00", "09:00"), slot(1, "10:00", "11:00"), slot(1, "12:00", "13:00")] },
      /hasta dos turnos/,
    ],
    [{ staff: [{ specialty: "Cirugía" }] }, /equipo de la clínica/],
    [{ staff: [{ name: " ", specialty: "Cirugía" }] }, /nombre de cada profesional/],
    [{ staff: Array.from({ length: 13 }, (_, index) => ({ name: `Persona ${index}` })) }, /hasta 12/],
  ];

  for (const [input, error] of rejected) {
    const result = parseClinicAttentionPatch(input);
    assert.ok(!result.ok, JSON.stringify(input));
    assert.match(result.error, error);
  }
});

test("la guía cuenta eventos conocidos y nunca guarda un dato que identifique a alguien", () => {
  assert.deepEqual(parseGuideEvent({ event: "search", query: "ana", ip: "1.1.1.1" }), { event: "search", subject: "" });
  assert.deepEqual(parseGuideEvent({ event: "search_empty", query: "  Aves   EXÓTICAS " }), {
    event: "search_empty",
    subject: "aves exóticas",
  });
  for (const query of ["ana@example.com", "3534123456", "x".repeat(61), undefined, 7]) {
    assert.deepEqual(parseGuideEvent({ event: "search_empty", query }), { event: "search_empty", subject: "" });
  }
  assert.deepEqual(parseGuideEvent({ event: "contact_map", clinicId: 12 }), { event: "contact_map", subject: "12" });
  assert.deepEqual(parseGuideEvent({ event: "city_view", city: "villa-maria-cordoba" }), {
    event: "city_view",
    subject: "villa-maria-cordoba",
  });

  for (const body of [
    null,
    "search",
    {},
    { event: "login" },
    { event: "profile_view" },
    { event: "profile_view", clinicId: "12" },
    { event: "profile_view", clinicId: 2_147_483_648 },
    { event: "city_view", city: "Villa María" },
    { event: "city_view", city: "x'; drop table clinics" },
  ]) {
    assert.equal(parseGuideEvent(body), null, JSON.stringify(body));
  }
});
