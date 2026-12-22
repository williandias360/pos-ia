import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp, type AppDependencies } from "../http/server.js";
import { createAgentLikeFakeRegistry } from "./helpers/http-chat.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";
import {
  startTestServer,
  type TestServer,
} from "./helpers/http-chat.js";

async function withCorsServer(
  run: (server: TestServer) => Promise<void>,
  overrides: Partial<AppDependencies> = {},
): Promise<void> {
  const app = createApp({
    registry: createAgentLikeFakeRegistry(),
    conversationStore: new FakeConversationStore(),
    memoryStore: new FakeMemoryStore(),
    ...overrides,
  });
  const server = await startTestServer(app);

  try {
    await run(server);
  } finally {
    await server.close();
  }
}

function chatInit(origin?: string, body: unknown = { message: "oi" }): RequestInit {
  return {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(origin === undefined ? {} : { Origin: origin }),
    },
    body: JSON.stringify(body),
  };
}

test("preflight de origem permitida responde 204 com cabeçalhos CORS", async () => {
  await withCorsServer(async (server) => {
    const response = await fetch(`${server.url}/chat`, {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:5173",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    });

    assert.equal(response.status, 204);
    assert.equal(
      response.headers.get("access-control-allow-origin"),
      "http://localhost:5173",
    );
    assert.equal(
      response.headers.get("access-control-allow-methods"),
      "GET, POST, DELETE, OPTIONS",
    );
    assert.equal(
      response.headers.get("access-control-allow-headers"),
      "Content-Type, X-Request-Id",
    );
    assert.equal(
      response.headers.get("access-control-expose-headers"),
      "X-Request-Id",
    );
    assert.equal(response.headers.get("access-control-max-age"), "600");
    assert.match(response.headers.get("vary") ?? "", /Origin/);
    assert.equal(
      response.headers.get("access-control-allow-credentials"),
      null,
    );
  });
});

test("preflight de origem permitida autoriza rede privada quando solicitado", async () => {
  await withCorsServer(async (server) => {
    const response = await fetch(`${server.url}/chat`, {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:5173",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Private-Network": "true",
      },
    });

    assert.equal(response.status, 204);
    assert.equal(
      response.headers.get("access-control-allow-private-network"),
      "true",
    );
  });
});

test("preflight de origem negada não autoriza rede privada", async () => {
  await withCorsServer(async (server) => {
    const response = await fetch(`${server.url}/chat`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://origem.nao-permitida.example",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Private-Network": "true",
      },
    });

    assert.equal(response.status, 204);
    assert.equal(
      response.headers.get("access-control-allow-private-network"),
      null,
    );
  });
});

test("preflight de origem negada responde 204 sem Access-Control-Allow-Origin", async () => {
  await withCorsServer(async (server) => {
    const response = await fetch(`${server.url}/chat`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://origem.nao-permitida.example",
        "Access-Control-Request-Method": "POST",
      },
    });

    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    assert.equal(response.headers.get("access-control-allow-methods"), null);
    assert.equal(response.headers.get("access-control-allow-headers"), null);
  });
});

test("POST /chat de origem permitida recebe CORS e processa a requisição", async () => {
  await withCorsServer(async (server) => {
    for (const origin of [
      "http://localhost:5173",
      "http://127.0.0.1:5173",
      "http://localhost:4173",
      "http://127.0.0.1:4173",
    ]) {
      const response = await fetch(
        `${server.url}/chat`,
        chatInit(origin),
      );

      assert.equal(response.status, 200);
      assert.equal(
        response.headers.get("access-control-allow-origin"),
        origin,
      );
      assert.equal(
        response.headers.get("access-control-expose-headers"),
        "X-Request-Id",
      );
      assert.match(response.headers.get("vary") ?? "", /Origin/);
      const body = (await response.json()) as { answer?: string };
      assert.equal(body.answer, "resposta react");
    }
  });
});

test("origem negada não recebe Access-Control-Allow-Origin mesmo processada", async () => {
  await withCorsServer(async (server) => {
    const response = await fetch(
      `${server.url}/chat`,
      chatInit("https://origem.nao-permitida.example"),
    );

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    assert.equal(
      response.headers.get("access-control-expose-headers"),
      null,
    );
  });
});

test("requisição sem Origin segue normal e sem cabeçalhos CORS", async () => {
  await withCorsServer(async (server) => {
    const response = await fetch(`${server.url}/chat`, chatInit());

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    assert.equal(response.headers.get("vary"), null);
  });
});

test("erros de validação 400 de origem permitida também recebem CORS", async () => {
  await withCorsServer(async (server) => {
    const response = await fetch(
      `${server.url}/chat`,
      chatInit("http://localhost:5173", {}),
    );

    assert.equal(response.status, 400);
    assert.equal(
      response.headers.get("access-control-allow-origin"),
      "http://localhost:5173",
    );
    assert.equal(
      response.headers.get("access-control-expose-headers"),
      "X-Request-Id",
    );
    assert.match(response.headers.get("vary") ?? "", /Origin/);
    const body = (await response.json()) as { code?: string };
    assert.equal(body.code, "INVALID_BODY");
  });
});

test("erro interno 500 de origem permitida também recebe CORS", async () => {
  const store = new FakeConversationStore();
  store.create = async () => {
    throw new Error("segredo interno");
  };

  await withCorsServer(
    async (server) => {
      const response = await fetch(
        `${server.url}/chat`,
        chatInit("http://localhost:5173"),
      );

      assert.equal(response.status, 500);
      assert.equal(
        response.headers.get("access-control-allow-origin"),
        "http://localhost:5173",
      );
      assert.equal(
        response.headers.get("access-control-expose-headers"),
        "X-Request-Id",
      );
      assert.match(response.headers.get("vary") ?? "", /Origin/);
      const body = (await response.json()) as { code?: string; message?: string };
      assert.equal(body.code, "INTERNAL_ERROR");
      assert.ok(!String(body.message).includes("segredo"));
    },
    { conversationStore: store },
  );
});

test("OPSPILOT_CORS_ORIGINS customizada substitui os padrões", async () => {
  await withCorsServer(
    async (server) => {
      const allowed = await fetch(
        `${server.url}/chat`,
        chatInit("https://app.exemplo.com"),
      );
      assert.equal(
        allowed.headers.get("access-control-allow-origin"),
        "https://app.exemplo.com",
      );

      const localhostDenied = await fetch(
        `${server.url}/chat`,
        chatInit("http://localhost:5173"),
      );
      assert.equal(
        localhostDenied.headers.get("access-control-allow-origin"),
        null,
      );
    },
    { env: { OPSPILOT_CORS_ORIGINS: "https://app.exemplo.com" } },
  );
});

test("OPSPILOT_CORS_ORIGINS vazia bloqueia todas as origens", async () => {
  await withCorsServer(
    async (server) => {
      const response = await fetch(
        `${server.url}/chat`,
        chatInit("http://localhost:5173"),
      );

      assert.equal(response.status, 200);
      assert.equal(response.headers.get("access-control-allow-origin"), null);

      const preflight = await fetch(`${server.url}/chat`, {
        method: "OPTIONS",
        headers: {
          Origin: "http://localhost:5173",
          "Access-Control-Request-Method": "POST",
        },
      });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get("access-control-allow-origin"), null);
    },
    { env: { OPSPILOT_CORS_ORIGINS: "" } },
  );
});
