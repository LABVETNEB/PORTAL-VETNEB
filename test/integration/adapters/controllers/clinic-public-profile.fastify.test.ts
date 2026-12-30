import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";

process.env.NODE_ENV ??= "development";
process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY ??= "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/postgres";
process.env.SUPABASE_DB_URL ??= process.env.DATABASE_URL;

const { ENV } = await import("../../../../server/lib/env.ts");
const {
  clinicPublicProfileNativeRoutes,
} = await import("../../../../server/routes/clinic-public-profile.fastify.ts");

function createClinic() {
  return {
    id: 3,
    name: "Clinica Centro",
    contactEmail: "clinic@example.com",
    contactPhone: "3410000000",
  };
}

function createProfile(overrides: Record<string, unknown> = {}) {
  return {
    clinicId: 3,
    displayName: "Clinica Centro",
    avatarStoragePath: "avatars/3/avatar.png",
    aboutText: "Perfil público",
    specialtyText: "Cardiología",
    servicesText: "Consultas y estudios",
    email: "clinic@example.com",
    phone: "3410000000",
    publicAddress: "Av. Córdoba 123, Rosario",
    mapLink: "https://maps.google.com/?q=rosario",
    locality: "Rosario",
    country: "AR",
    isPublic: true,
    createdAt: new Date("2026-04-20T12:00:00.000Z"),
    updatedAt: new Date("2026-04-22T12:00:00.000Z"),
    ...overrides,
  };
}

function createSearch(overrides: Record<string, unknown> = {}) {
  return {
    clinicId: 3,
    isPublic: true,
    hasRequiredPublicFields: true,
    isSearchEligible: true,
    profileQualityScore: 80,
    updatedAt: new Date("2026-04-22T12:00:00.000Z"),
    searchText: "clinica centro cardiologia rosario",
    ...overrides,
  };
}

function createAuthStubs(overrides: Record<string, unknown> = {}) {
  return {
    deleteActiveSession: async () => {},
    getActiveSessionByToken: async () => ({
      clinicUserId: 9,
      expiresAt: new Date("2099-01-01T00:00:00.000Z"),
      lastAccess: new Date("2026-04-23T00:00:00.000Z"),
    }),
    getClinicUserById: async () => ({
      id: 9,
      clinicId: 3,
      username: "doctor",
      authProId: null,
      role: "clinic_owner",
    }),
    updateSessionLastAccess: async () => {},
    hashSessionToken: (token: string) => `hash:${token}`,
    ...overrides,
  };
}

async function createTestApp(overrides: Record<string, unknown> = {}) {
  const app = Fastify();

  await app.register(clinicPublicProfileNativeRoutes as any, {
    prefix: "/api/clinic/profile",
    ...createAuthStubs(),
    getClinicById: async () => createClinic(),
    getClinicPublicProfileByClinicId: async () => ({
      clinic: createClinic(),
      profile: createProfile(),
      search: createSearch(),
    }),
    buildClinicPublicProfileResponse: (input: {
      clinic: Record<string, unknown>;
      profile: Record<string, unknown> | null;
      avatarUrl: string | null;
    }) => ({
      clinicId: input.clinic.id,
      clinicName: input.clinic.name,
      avatarUrl: input.avatarUrl,
      displayName: input.profile?.displayName ?? null,
      publicAddress: input.profile?.publicAddress ?? null,
      mapLink: input.profile?.mapLink ?? null,
      isPublic: input.profile?.isPublic ?? false,
    }),
    evaluateClinicPublicProfilePublication: () => ({
      isPublic: false,
      hasRequiredPublicFields: true,
      hasQualitySupplement: true,
      qualityScore: 80,
      isSearchEligible: true,
      missingRequiredFields: [],
      missingRecommendedFields: [],
      publicationErrors: [],
    }),
    minPublicProfileQualityScore: 60,
    patchClinicPublicProfile: async () => createProfile(),
    removeClinicPublicAvatar: async () => ({
      previousAvatarStoragePath: "avatars/3/avatar.png",
      profile: createProfile({ avatarStoragePath: null }),
    }),
    syncClinicPublicSearch: async () => createSearch(),
    createSignedStorageUrl: async (storagePath: string) => `signed:${storagePath}`,
    uploadClinicAvatar: async () => "avatars/3/avatar-new.png",
    deleteStorageObject: async () => {},
    ...overrides,
  });

  return app;
}

function buildAvatarPngBuffer(width: number, height: number) {
  const buffer = Buffer.alloc(24);
  const pngSignature = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);

  pngSignature.copy(buffer, 0);
  buffer.writeUInt32BE(13, 8);
  buffer.write("IHDR", 12, "ascii");
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);

  return buffer;
}

function buildMultipartAvatarPayload(options?: {
  fileName?: string;
  mimeType?: string;
  fileContent?: Buffer;
  fields?: Record<string, string>;
}) {
  const boundary = "----vetneb-boundary";
  const fileName = options?.fileName ?? "avatar.png";
  const mimeType = options?.mimeType ?? "image/png";
  const fileContent = options?.fileContent ?? buildAvatarPngBuffer(256, 256);
  const fields = Object.entries(options?.fields ?? {}).map(
    ([name, value]) =>
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
        "utf8",
      ),
  );
  const header = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="avatar"; filename="${fileName}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
    "utf8",
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");

  return {
    boundary,
    payload: Buffer.concat([...fields, header, fileContent, footer]),
  };
}

test(
  "clinicPublicProfileNativeRoutes expone GET / con payload estable y avatar firmado",
  async () => {
    const app = await createTestApp();

    try {
      const response = await app.inject({
        method: "GET",
        url: "/api/clinic/profile",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
        },
      });

      assert.equal(response.statusCode, 200);
      assert.equal(
        response.headers["access-control-allow-origin"],
        "http://localhost:3000",
      );

      assert.deepEqual(JSON.parse(response.body), {
        success: true,
        profile: {
          clinicId: 3,
          clinicName: "Clinica Centro",
          avatarUrl: "signed:avatars/3/avatar.png",
          displayName: "Clinica Centro",
          publicAddress: "Av. Córdoba 123, Rosario",
          mapLink: "https://maps.google.com/?q=rosario",
          isPublic: true,
        },
        search: {
          clinicId: 3,
          isPublic: true,
          hasRequiredPublicFields: true,
          isSearchEligible: true,
          profileQualityScore: 80,
          updatedAt: "2026-04-22T12:00:00.000Z",
          searchText: "clinica centro cardiologia rosario",
        },
      });
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes mantiene GET en la clínica de sesión ante selectores tenant extranjeros",
  async () => {
    const snapshotClinicIds: number[] = [];
    const signedPaths: string[] = [];
    const app = await createTestApp({
      getClinicPublicProfileByClinicId: async (clinicId: number) => {
        snapshotClinicIds.push(clinicId);
        return {
          clinic: createClinic(),
          profile: createProfile(),
          search: createSearch(),
        };
      },
      createSignedStorageUrl: async (storagePath: string) => {
        signedPaths.push(storagePath);
        return `signed:${storagePath}`;
      },
    });

    try {
      const response = await app.inject({
        method: "GET",
        url:
          "/api/clinic/profile?clinicId=999" +
          "&avatarStoragePath=avatars%2F999%2Fforeign.png",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
        },
      });

      assert.equal(response.statusCode, 200);
      assert.deepEqual(snapshotClinicIds, [3]);
      assert.deepEqual(signedPaths, ["avatars/3/avatar.png"]);
      assert.equal(response.body.includes("avatars/999"), false);
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes actualiza PATCH / con management permission",
  async () => {
    const patchCalls: Array<Record<string, unknown>> = [];

    const app = await createTestApp({
      patchClinicPublicProfile: async (
        clinicId: number,
        input: Record<string, unknown>,
      ) => {
        assert.equal(clinicId, 3);
        patchCalls.push(input);

        return createProfile({
          displayName: "Nuevo nombre",
          locality: "Rosario",
          isPublic: false,
        });
      },
    });

    try {
      const response = await app.inject({
        method: "PATCH",
        url: "/api/clinic/profile",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": "application/json",
        },
        payload: {
          displayName: " Nuevo nombre ",
          locality: " Rosario ",
          isPublic: "false",
        },
      });

      assert.equal(response.statusCode, 200);
      assert.equal(patchCalls.length, 1);
      assert.deepEqual(patchCalls[0], {
        displayName: "Nuevo nombre",
        aboutText: undefined,
        specialtyText: undefined,
        servicesText: undefined,
        email: undefined,
        phone: undefined,
        publicAddress: undefined,
        mapLink: undefined,
        locality: "Rosario",
        country: undefined,
        isPublic: false,
      });

      assert.deepEqual(JSON.parse(response.body), {
        success: true,
        message: "Perfil publico actualizado correctamente",
        profile: {
          clinicId: 3,
          clinicName: "Clinica Centro",
          avatarUrl: "signed:avatars/3/avatar.png",
          displayName: "Nuevo nombre",
          publicAddress: "Av. Córdoba 123, Rosario",
          mapLink: "https://maps.google.com/?q=rosario",
          isPublic: false,
        },
        search: {
          clinicId: 3,
          isPublic: true,
          hasRequiredPublicFields: true,
          isSearchEligible: true,
          profileQualityScore: 80,
          updatedAt: "2026-04-22T12:00:00.000Z",
          searchText: "clinica centro cardiologia rosario",
        },
      });
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes bloquea PATCH / sin management permission",
  async () => {
    let patchCalls = 0;
    const app = await createTestApp({
      getClinicUserById: async () => ({
        id: 9,
        clinicId: 3,
        username: "staff",
        authProId: null,
        role: "clinic_staff",
      }),
      patchClinicPublicProfile: async () => {
        patchCalls += 1;
        return createProfile();
      },
    });

    try {
      const response = await app.inject({
        method: "PATCH",
        url: "/api/clinic/profile",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": "application/json",
        },
        payload: {
          displayName: "Nuevo nombre",
        },
      });

      assert.equal(response.statusCode, 403);
      assert.equal(patchCalls, 0);
      assert.deepEqual(JSON.parse(response.body), {
        success: false,
        error: "No autorizado para administrar recursos de la clinica",
      });
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes valida mapLink seguro en PATCH /",
  async () => {
    const app = await createTestApp();

    try {
      const invalidProtocol = await app.inject({
        method: "PATCH",
        url: "/api/clinic/profile",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": "application/json",
        },
        payload: {
          mapLink: "javascript:alert(1)",
        },
      });

      assert.equal(invalidProtocol.statusCode, 400);
      assert.deepEqual(JSON.parse(invalidProtocol.body), {
        success: false,
        error: "El enlace a mapa debe usar https://.",
      });

      const insecureHttpProtocol = await app.inject({
        method: "PATCH",
        url: "/api/clinic/profile",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": "application/json",
        },
        payload: {
          mapLink: "http://maps.google.com/?q=rosario",
        },
      });

      assert.equal(insecureHttpProtocol.statusCode, 400);
      assert.deepEqual(JSON.parse(insecureHttpProtocol.body), {
        success: false,
        error: "El enlace a mapa debe usar https://.",
      });

      const insecureDataProtocol = await app.inject({
        method: "PATCH",
        url: "/api/clinic/profile",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": "application/json",
        },
        payload: {
          mapLink: "data:text/html,<b>mapa</b>",
        },
      });

      assert.equal(insecureDataProtocol.statusCode, 400);
      assert.deepEqual(JSON.parse(insecureDataProtocol.body), {
        success: false,
        error: "El enlace a mapa debe usar https://.",
      });

      const invalidHost = await app.inject({
        method: "PATCH",
        url: "/api/clinic/profile",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": "application/json",
        },
        payload: {
          mapLink: "https://example.com/location",
        },
      });

      assert.equal(invalidHost.statusCode, 400);
      assert.deepEqual(JSON.parse(invalidHost.body), {
        success: false,
        error:
          "El enlace a mapa debe usar dominios de mapas permitidos (Google Maps u OpenStreetMap).",
      });

      const htmlAddress = await app.inject({
        method: "PATCH",
        url: "/api/clinic/profile",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": "application/json",
        },
        payload: {
          publicAddress: "<b>Dirección</b>",
        },
      });

      assert.equal(htmlAddress.statusCode, 400);
      assert.deepEqual(JSON.parse(htmlAddress.body), {
        success: false,
        error: "La dirección pública no puede contener HTML.",
      });
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes valida límites estrictos de avatar",
  async () => {
    const app = await createTestApp();

    try {
      const invalidGifPayload = buildMultipartAvatarPayload({
        fileName: "avatar.gif",
        mimeType: "image/gif",
        fileContent: Buffer.from("GIF89a", "ascii"),
      });

      const invalidGifResponse = await app.inject({
        method: "POST",
        url: "/api/clinic/profile/avatar",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": `multipart/form-data; boundary=${invalidGifPayload.boundary}`,
        },
        payload: invalidGifPayload.payload,
      });

      assert.equal(invalidGifResponse.statusCode, 400);
      assert.deepEqual(JSON.parse(invalidGifResponse.body), {
        success: false,
        error: "La imagen debe ser JPG, PNG o WebP.",
      });

      const invalidMimePayload = buildMultipartAvatarPayload({
        fileName: "avatar.svg",
        mimeType: "image/svg+xml",
        fileContent: Buffer.from("<svg></svg>", "utf8"),
      });

      const invalidMimeResponse = await app.inject({
        method: "POST",
        url: "/api/clinic/profile/avatar",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": `multipart/form-data; boundary=${invalidMimePayload.boundary}`,
        },
        payload: invalidMimePayload.payload,
      });

      assert.equal(invalidMimeResponse.statusCode, 400);
      assert.deepEqual(JSON.parse(invalidMimeResponse.body), {
        success: false,
        error: "La imagen debe ser JPG, PNG o WebP.",
      });

      const oversizedPayload = buildMultipartAvatarPayload({
        fileContent: Buffer.concat([
          buildAvatarPngBuffer(256, 256),
          Buffer.alloc(600 * 1024, 0),
        ]),
      });

      const oversizedResponse = await app.inject({
        method: "POST",
        url: "/api/clinic/profile/avatar",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": `multipart/form-data; boundary=${oversizedPayload.boundary}`,
        },
        payload: oversizedPayload.payload,
      });

      assert.equal(oversizedResponse.statusCode, 400);
      assert.deepEqual(JSON.parse(oversizedResponse.body), {
        success: false,
        error: "La imagen no debe superar 512 KB.",
      });

      const smallDimensionsPayload = buildMultipartAvatarPayload({
        fileContent: buildAvatarPngBuffer(120, 120),
      });

      const smallDimensionsResponse = await app.inject({
        method: "POST",
        url: "/api/clinic/profile/avatar",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": `multipart/form-data; boundary=${smallDimensionsPayload.boundary}`,
        },
        payload: smallDimensionsPayload.payload,
      });

      assert.equal(smallDimensionsResponse.statusCode, 400);
      assert.deepEqual(JSON.parse(smallDimensionsResponse.body), {
        success: false,
        error: "La imagen debe tener al menos 160 x 160 px.",
      });
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes no expone errores tecnicos de multipart en avatar",
  async () => {
    const app = await createTestApp();
    const boundary = "----vetneb-boundary";
    const payload = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="avatar"; filename="avatar.png"\r\nContent-Type: image/png\r\n\r\narchivo-incompleto`,
      "utf8",
    );

    try {
      const response = await app.inject({
        method: "POST",
        url: "/api/clinic/profile/avatar",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": `multipart/form-data; boundary=${boundary}`,
        },
        payload,
      });

      assert.equal(response.statusCode, 400);
      assert.deepEqual(JSON.parse(response.body), {
        success: false,
        error: "Error al procesar avatar",
      });
      assert.equal(response.body.includes("Unexpected end of form"), false);
      assert.equal(response.body.includes("stack"), false);
      assert.equal(response.body.includes("cause"), false);
      assert.equal(response.body.includes("details"), false);
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes actualiza POST /avatar con upload y reemplazo de avatar previo",
  async () => {
    const uploadCalls: Array<Record<string, unknown>> = [];
    const deleteCalls: string[] = [];
    const multipart = buildMultipartAvatarPayload();

    const app = await createTestApp({
      uploadClinicAvatar: async (input: {
        clinicId: number;
        file: Buffer;
        fileName: string;
        mimeType: string;
      }) => {
        uploadCalls.push({
          clinicId: input.clinicId,
          fileName: input.fileName,
          mimeType: input.mimeType,
          fileByteLength: input.file.byteLength,
        });

        return "avatars/3/avatar-new.png";
      },
      patchClinicPublicProfile: async () =>
        createProfile({ avatarStoragePath: "avatars/3/avatar-new.png" }),
      deleteStorageObject: async (storagePath: string) => {
        deleteCalls.push(storagePath);
      },
    });

    try {
      const response = await app.inject({
        method: "POST",
        url: "/api/clinic/profile/avatar",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": `multipart/form-data; boundary=${multipart.boundary}`,
        },
        payload: multipart.payload,
      });

      assert.equal(response.statusCode, 201);
      assert.equal(uploadCalls.length, 1);
      assert.equal(uploadCalls[0].clinicId, 3);
      assert.equal(uploadCalls[0].fileName, "avatar.png");
      assert.equal(uploadCalls[0].mimeType, "image/png");
      assert.equal(uploadCalls[0].fileByteLength, buildAvatarPngBuffer(256, 256).byteLength);
      assert.deepEqual(deleteCalls, ["avatars/3/avatar.png"]);

      assert.deepEqual(JSON.parse(response.body), {
        success: true,
        message: "Avatar actualizado correctamente",
        profile: {
          clinicId: 3,
          clinicName: "Clinica Centro",
          avatarUrl: "signed:avatars/3/avatar-new.png",
          displayName: "Clinica Centro",
          publicAddress: "Av. Córdoba 123, Rosario",
          mapLink: "https://maps.google.com/?q=rosario",
          isPublic: true,
        },
        search: {
          clinicId: 3,
          isPublic: true,
          hasRequiredPublicFields: true,
          isSearchEligible: true,
          profileQualityScore: 80,
          updatedAt: "2026-04-22T12:00:00.000Z",
          searchText: "clinica centro cardiologia rosario",
        },
      });
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes elimina DELETE /avatar cuando el perfil lo permite",
  async () => {
    const deleteCalls: string[] = [];

    const app = await createTestApp({
      deleteStorageObject: async (storagePath: string) => {
        deleteCalls.push(storagePath);
      },
    });

    try {
      const response = await app.inject({
        method: "DELETE",
        url: "/api/clinic/profile/avatar",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
        },
      });

      assert.equal(response.statusCode, 200);
      assert.deepEqual(deleteCalls, ["avatars/3/avatar.png"]);

      assert.deepEqual(JSON.parse(response.body), {
        success: true,
        message: "Avatar eliminado correctamente",
        profile: {
          clinicId: 3,
          clinicName: "Clinica Centro",
          avatarUrl: null,
          displayName: "Clinica Centro",
          publicAddress: "Av. Córdoba 123, Rosario",
          mapLink: "https://maps.google.com/?q=rosario",
          isPublic: true,
        },
        search: {
          clinicId: 3,
          isPublic: true,
          hasRequiredPublicFields: true,
          isSearchEligible: true,
          profileQualityScore: 80,
          updatedAt: "2026-04-22T12:00:00.000Z",
          searchText: "clinica centro cardiologia rosario",
        },
      });
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes aplica trusted-origin antes de auth y datos",
  async () => {
    let authCalls = 0;
    let dataCalls = 0;
    const app = await createTestApp({
      getActiveSessionByToken: async () => {
        authCalls += 1;
        return null;
      },
      getClinicById: async () => {
        dataCalls += 1;
        return createClinic();
      },
      getClinicPublicProfileByClinicId: async () => {
        dataCalls += 1;
        return null;
      },
    });

    try {
      const response = await app.inject({
        method: "PATCH",
        url: "/api/clinic/profile",
        headers: {
          origin: "https://evil.example",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": "application/json",
        },
        payload: {
          displayName: "Otro nombre",
        },
      });

      assert.equal(response.statusCode, 403);
      assert.equal(authCalls, 0);
      assert.equal(dataCalls, 0);
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes completa auth antes de acceso a datos",
  async () => {
    let clinicCalls = 0;
    let profileCalls = 0;
    const app = await createTestApp({
      getClinicById: async () => {
        clinicCalls += 1;
        return createClinic();
      },
      getClinicPublicProfileByClinicId: async () => {
        profileCalls += 1;
        return null;
      },
    });

    try {
      const response = await app.inject({
        method: "PATCH",
        url: "/api/clinic/profile",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        payload: {
          displayName: "Otro nombre",
        },
      });

      assert.equal(response.statusCode, 401);
      assert.equal(clinicCalls, 0);
      assert.equal(profileCalls, 0);
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes mantiene PATCH en la clínica de sesión sin persistir ni publicar input extranjero",
  async () => {
    const clinicLookupIds: number[] = [];
    const snapshotClinicIds: number[] = [];
    const patchClinicIds: number[] = [];
    const syncClinicIds: number[] = [];
    const signedPaths: string[] = [];
    const publicationAvatarPaths: unknown[] = [];
    let patchInput: Record<string, unknown> | undefined;
    const app = await createTestApp({
      getClinicById: async (clinicId: number) => {
        clinicLookupIds.push(clinicId);
        return createClinic();
      },
      getClinicPublicProfileByClinicId: async (
        clinicId: number,
      ) => {
        snapshotClinicIds.push(clinicId);
        return {
          clinic: createClinic(),
          profile: createProfile(),
          search: createSearch(),
        };
      },
      evaluateClinicPublicProfilePublication: (input: {
        profile: Record<string, unknown>;
      }) => {
        publicationAvatarPaths.push(
          input.profile.avatarStoragePath,
        );
        return {
          isPublic: false,
          hasRequiredPublicFields: true,
          hasQualitySupplement: true,
          qualityScore: 80,
          isSearchEligible: true,
          missingRequiredFields: [],
          missingRecommendedFields: [],
          publicationErrors: [],
        };
      },
      patchClinicPublicProfile: async (
        clinicId: number,
        input: Record<string, unknown>,
      ) => {
        patchClinicIds.push(clinicId);
        patchInput = input;
        return createProfile(input);
      },
      syncClinicPublicSearch: async (
        clinicId: number,
      ) => {
        syncClinicIds.push(clinicId);
        return createSearch();
      },
      createSignedStorageUrl: async (storagePath: string) => {
        signedPaths.push(storagePath);
        return `signed:${storagePath}`;
      },
    });

    try {
      const response = await app.inject(
        {
          method: "PATCH",
          url:
            "/api/clinic/profile?clinicId=999" +
            "&avatarStoragePath=avatars%2F999%2Fforeign.png",
          headers: {
            origin: "http://localhost:3000",
            cookie: `${ENV.cookieName}=session-token`,
            "content-type": "application/json",
          },
          payload: {
            clinicId: 999,
            avatarStoragePath:
              "avatars/999/foreign.png",
            storagePath: "avatars/999/foreign.png",
            displayName: "Nombre seguro",
          },
        },
      );

      assert.equal(response.statusCode, 200);
      assert.deepEqual(clinicLookupIds, [3]);
      assert.deepEqual(snapshotClinicIds, [3]);
      assert.deepEqual(patchClinicIds, [3]);
      assert.deepEqual(syncClinicIds, [3]);
      assert.deepEqual(
        publicationAvatarPaths,
        ["avatars/3/avatar.png"],
      );
      assert.deepEqual(signedPaths, ["avatars/3/avatar.png"]);
      assert.equal(Object.hasOwn(patchInput ?? {}, "clinicId"), false);
      assert.equal(
        Object.hasOwn(
          patchInput ?? {},
          "avatarStoragePath",
        ),
        false,
      );
      assert.equal(
        Object.hasOwn(patchInput ?? {}, "storagePath"),
        false,
      );
      assert.equal(response.body.includes("avatars/999"), false);
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes mantiene POST avatar en la clínica de sesión y deriva todos los paths",
  async () => {
    const clinicLookupIds: number[] = [];
    const snapshotClinicIds: number[] = [];
    const uploadClinicIds: number[] = [];
    const patchCalls: Array<{
      clinicId: number;
      input: Record<string, unknown>;
    }> = [];
    const syncClinicIds: number[] = [];
    const deletedPaths: string[] = [];
    const signedPaths: string[] = [];
    const multipart = buildMultipartAvatarPayload({
      fields: {
        clinicId: "999",
        avatarStoragePath: "avatars/999/foreign.png",
        storagePath: "avatars/999/foreign.png",
      },
    });
    const app = await createTestApp({
      getClinicById: async (clinicId: number) => {
        clinicLookupIds.push(clinicId);
        return createClinic();
      },
      getClinicPublicProfileByClinicId: async (clinicId: number) => {
        snapshotClinicIds.push(clinicId);
        return {
          clinic: createClinic(),
          profile: createProfile(),
          search: createSearch(),
        };
      },
      uploadClinicAvatar: async (input: {
        clinicId: number;
      }) => {
        uploadClinicIds.push(input.clinicId);
        return "avatars/3/avatar-session.png";
      },
      patchClinicPublicProfile: async (
        clinicId: number,
        input: Record<string, unknown>,
      ) => {
        patchCalls.push({ clinicId, input });
        return createProfile(input);
      },
      syncClinicPublicSearch: async (clinicId: number) => {
        syncClinicIds.push(clinicId);
        return createSearch();
      },
      deleteStorageObject: async (storagePath: string) => {
        deletedPaths.push(storagePath);
      },
      createSignedStorageUrl: async (storagePath: string) => {
        signedPaths.push(storagePath);
        return `signed:${storagePath}`;
      },
    });

    try {
      const response = await app.inject({
        method: "POST",
        url:
          "/api/clinic/profile/avatar?clinicId=999" +
          "&avatarStoragePath=avatars%2F999%2Fforeign.png",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type":
            `multipart/form-data; boundary=${multipart.boundary}`,
        },
        payload: multipart.payload,
      });

      assert.equal(response.statusCode, 201);
      assert.deepEqual(clinicLookupIds, [3]);
      assert.deepEqual(snapshotClinicIds, [3]);
      assert.deepEqual(uploadClinicIds, [3]);
      assert.deepEqual(patchCalls, [
        {
          clinicId: 3,
          input: {
            avatarStoragePath:
              "avatars/3/avatar-session.png",
          },
        },
      ]);
      assert.deepEqual(syncClinicIds, [3]);
      assert.deepEqual(
        deletedPaths,
        ["avatars/3/avatar.png"],
      );
      assert.deepEqual(
        signedPaths,
        ["avatars/3/avatar-session.png"],
      );
      assert.equal(response.body.includes("avatars/999"), false);
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes mantiene DELETE avatar en la clínica de sesión sin borrar path extranjero",
  async () => {
    const clinicLookupIds: number[] = [];
    const snapshotClinicIds: number[] = [];
    const removeClinicIds: number[] = [];
    const syncClinicIds: number[] = [];
    const deletedPaths: string[] = [];
    const app = await createTestApp({
      getClinicById: async (clinicId: number) => {
        clinicLookupIds.push(clinicId);
        return createClinic();
      },
      getClinicPublicProfileByClinicId: async (clinicId: number) => {
        snapshotClinicIds.push(clinicId);
        return {
          clinic: createClinic(),
          profile: createProfile(),
          search: createSearch(),
        };
      },
      removeClinicPublicAvatar: async (clinicId: number) => {
        removeClinicIds.push(clinicId);
        return {
          previousAvatarStoragePath:
            "avatars/3/avatar.png",
          profile: createProfile({
            avatarStoragePath: null,
          }),
        };
      },
      syncClinicPublicSearch: async (clinicId: number) => {
        syncClinicIds.push(clinicId);
        return createSearch();
      },
      deleteStorageObject: async (storagePath: string) => {
        deletedPaths.push(storagePath);
      },
    });

    try {
      const response = await app.inject({
        method: "DELETE",
        url:
          "/api/clinic/profile/avatar?clinicId=999" +
          "&avatarStoragePath=avatars%2F999%2Fforeign.png",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": "application/json",
        },
        payload: {
          clinicId: 999,
          avatarStoragePath:
            "avatars/999/foreign.png",
          storagePath: "avatars/999/foreign.png",
        },
      });

      assert.equal(response.statusCode, 200);
      assert.deepEqual(clinicLookupIds, [3]);
      assert.deepEqual(snapshotClinicIds, [3]);
      assert.deepEqual(removeClinicIds, [3]);
      assert.deepEqual(syncClinicIds, [3]);
      assert.deepEqual(
        deletedPaths,
        ["avatars/3/avatar.png"],
      );
      assert.equal(response.body.includes("avatars/999"), false);
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes permite PATCH privado incompleto",
  async () => {
    let patchCalls = 0;
    const app = await createTestApp({
      evaluateClinicPublicProfilePublication: () => ({
        isPublic: false,
        hasRequiredPublicFields: false,
        hasQualitySupplement: false,
        qualityScore: 0,
        isSearchEligible: false,
        missingRequiredFields: [
          "displayName",
          "specialtyText",
          "locality",
          "country",
        ],
        missingRecommendedFields: [
          "avatar",
          "aboutText",
          "servicesText",
          "email",
          "phone",
        ],
        publicationErrors: ["perfil incompleto"],
      }),
      patchClinicPublicProfile: async () => {
        patchCalls += 1;
        return createProfile({
          displayName: "X",
          isPublic: false,
        });
      },
    });

    try {
      const response = await app.inject({
        method: "PATCH",
        url: "/api/clinic/profile",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": "application/json",
        },
        payload: {
          displayName: "X",
          isPublic: false,
        },
      });

      assert.equal(response.statusCode, 200);
      assert.equal(patchCalls, 1);
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes rechaza PATCH público inválido antes de escribir",
  async () => {
    let patchCalls = 0;
    const app = await createTestApp({
      evaluateClinicPublicProfilePublication: () => ({
        isPublic: true,
        hasRequiredPublicFields: true,
        hasQualitySupplement: true,
        qualityScore: 74,
        isSearchEligible: false,
        missingRequiredFields: [],
        missingRecommendedFields: ["avatar"],
        publicationErrors: [
          "El perfil todavía no alcanza la calidad mínima para publicarse. Puntaje actual: 74/75.",
        ],
      }),
      minPublicProfileQualityScore: 75,
      patchClinicPublicProfile: async () => {
        patchCalls += 1;
        return createProfile();
      },
    });

    try {
      const response = await app.inject({
        method: "PATCH",
        url: "/api/clinic/profile",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": "application/json",
        },
        payload: {
          isPublic: true,
        },
      });

      assert.equal(response.statusCode, 400);
      assert.equal(patchCalls, 0);
      assert.deepEqual(JSON.parse(response.body), {
        success: false,
        error:
          "El perfil todavía no alcanza la calidad mínima para publicarse. Puntaje actual: 74/75.",
        publication: {
          hasRequiredPublicFields: true,
          hasQualitySupplement: true,
          qualityScore: 74,
          minimumQualityScore: 75,
          isSearchEligible: false,
          missingRequiredFields: [],
          missingRecommendedFields: ["avatar"],
          publicationErrors: [
            "El perfil todavía no alcanza la calidad mínima para publicarse. Puntaje actual: 74/75.",
          ],
        },
      });
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes preserva orden completo de PATCH",
  async () => {
    const calls: string[] = [];
    const app = await createTestApp({
      getClinicById: async () => {
        calls.push("clinic");
        return createClinic();
      },
      getClinicPublicProfileByClinicId: async () => {
        calls.push("profile");
        return {
          clinic: createClinic(),
          profile: createProfile(),
          search: createSearch(),
        };
      },
      evaluateClinicPublicProfilePublication: () => {
        calls.push("preview");
        return {
          isPublic: true,
          hasRequiredPublicFields: true,
          hasQualitySupplement: true,
          qualityScore: 75,
          isSearchEligible: true,
          missingRequiredFields: [],
          missingRecommendedFields: [],
          publicationErrors: [],
        };
      },
      patchClinicPublicProfile: async () => {
        calls.push("patch");
        return createProfile();
      },
      syncClinicPublicSearch: async () => {
        calls.push("sync");
        return createSearch();
      },
      createSignedStorageUrl: async () => {
        calls.push("sign");
        return "signed";
      },
      buildClinicPublicProfileResponse: () => {
        calls.push("response");
        return {};
      },
    });

    try {
      const response = await app.inject({
        method: "PATCH",
        url: "/api/clinic/profile",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": "application/json",
        },
        payload: {
          isPublic: true,
        },
      });

      assert.equal(response.statusCode, 200);
      assert.deepEqual(calls, [
        "clinic",
        "profile",
        "preview",
        "patch",
        "sync",
        "sign",
        "response",
      ]);
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes preserva orden completo de upload/reemplazo",
  async () => {
    const calls: string[] = [];
    const multipart = buildMultipartAvatarPayload();
    const app = await createTestApp({
      getClinicById: async () => {
        calls.push("clinic");
        return createClinic();
      },
      getClinicPublicProfileByClinicId: async () => {
        calls.push("profile");
        return {
          clinic: createClinic(),
          profile: createProfile(),
          search: createSearch(),
        };
      },
      uploadClinicAvatar: async () => {
        calls.push("upload");
        return "avatars/3/new.png";
      },
      patchClinicPublicProfile: async () => {
        calls.push("patch");
        return createProfile({
          avatarStoragePath: "avatars/3/new.png",
        });
      },
      syncClinicPublicSearch: async () => {
        calls.push("sync");
        return createSearch();
      },
      deleteStorageObject: async () => {
        calls.push("delete");
      },
      createSignedStorageUrl: async () => {
        calls.push("sign");
        return "signed";
      },
      buildClinicPublicProfileResponse: () => {
        calls.push("response");
        return {};
      },
    });

    try {
      const response = await app.inject({
        method: "POST",
        url: "/api/clinic/profile/avatar",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": `multipart/form-data; boundary=${multipart.boundary}`,
        },
        payload: multipart.payload,
      });

      assert.equal(response.statusCode, 201);
      assert.deepEqual(calls, [
        "clinic",
        "profile",
        "upload",
        "patch",
        "sync",
        "delete",
        "sign",
        "response",
      ]);
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes preserva orden completo de delete",
  async () => {
    const calls: string[] = [];
    const app = await createTestApp({
      getClinicById: async () => {
        calls.push("clinic");
        return createClinic();
      },
      getClinicPublicProfileByClinicId: async () => {
        calls.push("profile");
        return {
          clinic: createClinic(),
          profile: createProfile(),
          search: createSearch(),
        };
      },
      evaluateClinicPublicProfilePublication: () => {
        calls.push("preview");
        return {
          isPublic: true,
          hasRequiredPublicFields: true,
          hasQualitySupplement: true,
          qualityScore: 75,
          isSearchEligible: true,
          missingRequiredFields: [],
          missingRecommendedFields: [],
          publicationErrors: [],
        };
      },
      removeClinicPublicAvatar: async () => {
        calls.push("remove");
        return {
          previousAvatarStoragePath:
            "avatars/3/avatar.png",
          profile: createProfile({
            avatarStoragePath: null,
          }),
        };
      },
      syncClinicPublicSearch: async () => {
        calls.push("sync");
        return createSearch();
      },
      deleteStorageObject: async () => {
        calls.push("delete");
      },
      buildClinicPublicProfileResponse: () => {
        calls.push("response");
        return {};
      },
    });

    try {
      const response = await app.inject({
        method: "DELETE",
        url: "/api/clinic/profile/avatar",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
        },
      });

      assert.equal(response.statusCode, 200);
      assert.deepEqual(calls, [
        "clinic",
        "profile",
        "preview",
        "remove",
        "sync",
        "delete",
        "response",
      ]);
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes conserva fallo parcial patch → sync",
  async () => {
    const calls: string[] = [];
    const app = await createTestApp({
      patchClinicPublicProfile: async () => {
        calls.push("patch");
        return createProfile();
      },
      syncClinicPublicSearch: async () => {
        calls.push("sync");
        throw new Error("sync failed");
      },
      createSignedStorageUrl: async () => {
        calls.push("sign");
        return "unused";
      },
    });

    try {
      const response = await app.inject({
        method: "PATCH",
        url: "/api/clinic/profile",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
          "content-type": "application/json",
        },
        payload: {
          displayName: "Nombre",
        },
      });

      assert.equal(response.statusCode, 500);
      assert.deepEqual(calls, ["patch", "sync"]);
    } finally {
      await app.close();
    }
  },
);

test(
  "clinicPublicProfileNativeRoutes conserva fallo parcial remove → sync → storage",
  async () => {
    const calls: string[] = [];
    const app = await createTestApp({
      removeClinicPublicAvatar: async () => {
        calls.push("remove");
        return {
          previousAvatarStoragePath:
            "avatars/3/avatar.png",
          profile: createProfile({
            avatarStoragePath: null,
          }),
        };
      },
      syncClinicPublicSearch: async () => {
        calls.push("sync");
        return createSearch();
      },
      deleteStorageObject: async () => {
        calls.push("delete");
        throw new Error("storage failed");
      },
      buildClinicPublicProfileResponse: () => {
        calls.push("response");
        return {};
      },
    });

    try {
      const response = await app.inject({
        method: "DELETE",
        url: "/api/clinic/profile/avatar",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ENV.cookieName}=session-token`,
        },
      });

      assert.equal(response.statusCode, 500);
      assert.deepEqual(calls, [
        "remove",
        "sync",
        "delete",
      ]);
    } finally {
      await app.close();
    }
  },
);

test("GET /metrics exige sesión y sólo lee los contadores de la clínica de la sesión", async () => {
  const requested: number[] = [];
  const app = await createTestApp({
    getClinicGuideMetrics: async (clinicId: number) => {
      requested.push(clinicId);
      return { days: 30, profile_view: 4 };
    },
  });

  try {
    const anonymous = await app.inject({ method: "GET", url: "/api/clinic/profile/metrics" });

    assert.equal(anonymous.statusCode, 401);
    assert.deepEqual(requested, []);

    const own = await app.inject({
      method: "GET",
      url: "/api/clinic/profile/metrics?clinicId=99",
      headers: { cookie: `${ENV.cookieName}=session-token` },
    });

    assert.equal(own.statusCode, 200);
    assert.deepEqual(JSON.parse(own.body), { success: true, metrics: { days: 30, profile_view: 4 } });
    assert.deepEqual(requested, [3]);
  } finally {
    await app.close();
  }
});
