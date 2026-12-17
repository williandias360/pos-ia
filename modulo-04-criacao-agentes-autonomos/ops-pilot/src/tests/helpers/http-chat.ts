import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import type { StrategyRegistry } from "../../agents/index.js";
import type {
  GraphNode,
  ReasoningInput,
  ReasoningStrategy,
  RunMetrics,
  RunOptions,
  StrategyResult,
  TraceEvent,
} from "../../agents/strategy.js";
import type { TokenUsage } from "../../context/tokens.js";

export interface FakeStrategy extends ReasoningStrategy {
  readonly calls: ReasoningInput[];
  readonly systemPrompt?: string;
}

export interface FakeStrategyOptions {
  answer?: string;
  answerFor?: (input: ReasoningInput) => string;
  trace?: TraceEvent[];
  metrics?: RunMetrics;
  systemPrompt?: string;
  usage?: TokenUsage;
}

function nodeForStrategy(name: string): GraphNode {
  if (name.startsWith("reflect:")) {
    return "reflect";
  }

  if (name === "plan-and-execute") {
    return "planExecute";
  }

  return "react";
}

export function createFakeStrategy(
  name: string,
  options: FakeStrategyOptions = {},
): FakeStrategy {
  const calls: ReasoningInput[] = [];
  const node = nodeForStrategy(name);

  return {
    name,
    calls,
    ...(options.systemPrompt ? { systemPrompt: options.systemPrompt } : {}),
    async run(input: ReasoningInput, _options?: RunOptions): Promise<StrategyResult> {
      calls.push(input);
      const answer = options.answerFor
        ? options.answerFor(input)
        : (options.answer ?? `resposta ${name}`);
      const trace: TraceEvent[] = options.trace ?? [
        { type: "observation", content: `evidência ${name}`, node },
        { type: "answer", content: answer, node },
      ];

      return {
        answer,
        trace,
        metrics: options.metrics ?? { llmCalls: 1, latencyMs: 0 },
        ...(options.usage ? { usage: { ...options.usage } } : {}),
      };
    },
  };
}

export function createHangingStrategy(name = "hanging"): ReasoningStrategy {
  return {
    name,
    run(): Promise<StrategyResult> {
      return new Promise<StrategyResult>(() => {
        // Intentionally never settles: the HTTP timeout must win.
      });
    },
  };
}

export function createThrowingStrategy(name = "throwing"): ReasoningStrategy {
  return {
    name,
    async run(): Promise<StrategyResult> {
      throw new Error("segredo interno que não deve vazar");
    },
  };
}

export class FakeRegistry implements StrategyRegistry {
  readonly entries: Record<string, ReasoningStrategy>;
  private readonly reflectMap: Record<string, string>;
  reflectCalls = 0;
  lastReflected?: ReasoningStrategy;

  constructor(
    entries: Record<string, ReasoningStrategy>,
    reflectMap: Record<string, string> = {},
  ) {
    this.entries = entries;
    this.reflectMap = reflectMap;
  }

  get names(): string[] {
    return Object.keys(this.entries);
  }

  get(name: string): ReasoningStrategy | undefined {
    return this.entries[name];
  }

  reflect(strategy: ReasoningStrategy): ReasoningStrategy {
    this.reflectCalls += 1;
    this.lastReflected = strategy;
    const target = this.reflectMap[strategy.name] ?? `reflect:${strategy.name}`;

    return this.entries[target] ?? strategy;
  }
}

export type AgentLikeFakeRegistry = FakeRegistry & {
  react: FakeStrategy;
  plan: FakeStrategy;
  reflectedReact: FakeStrategy;
  reflectedPlan: FakeStrategy;
};

export function createAgentLikeFakeRegistry(): AgentLikeFakeRegistry {
  const react = createFakeStrategy("react", { answer: "resposta react" });
  const plan = createFakeStrategy("plan-and-execute", { answer: "resposta plan" });
  const reflectedReact = createFakeStrategy("reflect:react", {
    answer: "resposta react",
    trace: [
      {
        type: "critique",
        content: "resposta sustentada pelas observações",
        node: "reflect",
      },
      { type: "answer", content: "resposta react", node: "reflect" },
    ],
    metrics: { llmCalls: 2, latencyMs: 1 },
  });
  const reflectedPlan = createFakeStrategy("reflect:plan-and-execute", {
    answer: "resposta plan",
    trace: [
      { type: "plan", steps: ["investigar"], node: "reflect" },
      {
        type: "critique",
        content: "resposta sustentada pelas observações",
        node: "reflect",
      },
      { type: "answer", content: "resposta plan", node: "reflect" },
    ],
    metrics: { llmCalls: 2, latencyMs: 1 },
  });

  const registry = new FakeRegistry({
    react,
    "plan-and-execute": plan,
    "reflect:react": reflectedReact,
    "reflect:plan-and-execute": reflectedPlan,
  });

  return Object.assign(registry, { react, plan, reflectedReact, reflectedPlan });
}

export interface TestServer {
  url: string;
  close(): Promise<void>;
}

export async function startTestServer(app: Express): Promise<TestServer> {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address() as AddressInfo | null;

  if (!address) {
    throw new Error("O servidor de teste não expôs um endereço.");
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }

          resolve();
        });
      }),
  };
}

export interface ChatHttpResponse {
  status: number;
  body: Record<string, unknown>;
}

export async function postChat(
  baseUrl: string,
  body: unknown,
  options: { raw?: boolean; headers?: Record<string, string> } = {},
): Promise<ChatHttpResponse> {
  const payload = options.raw ? String(body) : JSON.stringify(body);
  const response = await fetch(`${baseUrl}/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", ...options.headers },
    body: payload,
  });

  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}
