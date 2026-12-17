import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import { RunnableLambda, type RunnableConfig } from "@langchain/core/runnables";

function messageText(message: AIMessage): string {
  return typeof message.content === "string" ? message.content : "";
}

/**
 * Deterministic chat model for tests. It returns the scripted responses in
 * order and repeats the last one if the script is exhausted.
 */
export class ScriptedChatModel extends BaseChatModel {
  private readonly responses: Array<AIMessage | Error>;
  private index = 0;
  calls = 0;
  readonly received: BaseMessage[][] = [];

  constructor(responses: Array<AIMessage | Error>) {
    super({});
    if (responses.length === 0) {
      throw new Error("ScriptedChatModel requires at least one response.");
    }
    this.responses = responses;
  }

  _llmType(): string {
    return "scripted";
  }

  async _generate(messages: BaseMessage[]): Promise<ChatResult> {
    this.received.push([...messages]);
    const response = this.responses[Math.min(this.index, this.responses.length - 1)];
    this.index += 1;
    this.calls += 1;

    if (response instanceof Error) {
      throw response;
    }

    const usage = response.usage_metadata;

    return {
      generations: [
        {
          text: messageText(response),
          message: response,
        },
      ],
      // Mirrors the provider path: usage_metadata becomes llmOutput.tokenUsage.
      ...(usage
        ? {
            llmOutput: {
              tokenUsage: {
                promptTokens: usage.input_tokens,
                completionTokens: usage.output_tokens,
                totalTokens: usage.total_tokens,
              },
            },
          }
        : {}),
    };
  }

  bindTools(_tools: unknown[], _kwargs?: Record<string, unknown>): this {
    return this;
  }

  // The explicit `any` return keeps this test double compatible with the
  // generic overloads of BaseChatModel.withStructuredOutput.
  withStructuredOutput(_schema: unknown, _config?: unknown): any {
    return RunnableLambda.from(async (input: unknown, config?: RunnableConfig) => {
      const message = await this.invoke(input as BaseMessage[], config);
      const toolArgs = message.tool_calls?.[0]?.args;

      if (toolArgs) {
        return toolArgs as Record<string, unknown>;
      }

      const text = typeof message.content === "string" ? message.content : "";
      return JSON.parse(text) as Record<string, unknown>;
    });
  }
}
