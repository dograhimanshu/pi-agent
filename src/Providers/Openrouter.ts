import { OpenRouter } from "@openrouter/sdk";

import type { Message, Provider, StopReason } from "../types.ts";

// The SDK's request types are camelCase; keep this loose and let the SDK validate.
type ORMessage = Record<string, unknown>;

function toOpenRouter(messages: Message[], system?: string): ORMessage[] {
  const out: ORMessage[] = [];

  if (system) out.push({ role: "system", content: system });

  for (const m of messages) {
    if (m.role === "user") {
      out.push({ role: "user", content: m.content });
      continue;
    }

    if (m.role === "assistant") {
      const text = m.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("");

      const toolCalls = m.content
        .filter((b) => b.type === "tool_call")
        .map((b) => ({
          id: b.id,
          type: "function" as const,
          function: {
            name: b.name,
            arguments:
              typeof b.arguments === "string"
                ? b.arguments
                : JSON.stringify(b.arguments ?? {}),
          },
        }));

      out.push({
        role: "assistant",
        content: text || null,
        ...(toolCalls.length > 0 && { toolCalls }),
      });
      continue;
    }

    // toolResult -> dedicated "tool" message
    out.push({
      role: "tool",
      toolCallId: m.toolCallId,
      content: m.isError ? `Error: ${m.content}` : m.content,
    });
  }

  return out;
}

export function createOpenRouter(): Provider {
  const client = new OpenRouter({
    apiKey: process.env.OPENROUTER_API_KEY,
  });

  return {
    name: "openrouter",
    defaultModel: "openai/gpt-5.2",

    async *stream({ messages, model, system, tools = [] }) {
      const stream = await client.chat.send({
        chatRequest: {
          model,
          maxTokens: 4096,
          stream: true,
          streamOptions: { includeUsage: true },
          messages: toOpenRouter(messages, system) as any,
          ...(tools.length > 0 && {
            tools: tools.map((t) => ({
              type: "function" as const,
              function: {
                name: t.name,
                description: t.description,
                parameters: t.parameters,
              },
            })),
          }),
        },
      });

      let text = "";
      let inputTokens = 0;
      let outputTokens = 0;
      let finishReason: string | null = null;
      // tool calls stream in as fragments, keyed by index
      const calls: Record<number, { id: string; name: string; args: string }> = {};

      for await (const event of stream) {
        const choice = event.choices?.[0];
        const delta = choice?.delta;

        if (typeof delta?.content === "string" && delta.content.length > 0) {
          text += delta.content;
          yield { type: "text_delta", delta: delta.content };
        }

        for (const tc of delta?.toolCalls ?? []) {
          const i = tc.index ?? 0;
          calls[i] ??= { id: "", name: "", args: "" };
          if (tc.id) calls[i].id = tc.id;
          if (tc.function?.name) calls[i].name += tc.function.name;
          if (tc.function?.arguments) calls[i].args += tc.function.arguments;
        }

        if (choice?.finishReason) finishReason = choice.finishReason;

        if (event.usage) {
          inputTokens = event.usage.promptTokens ?? 0;
          outputTokens = event.usage.completionTokens ?? 0;
        }
      }

      // build final content blocks
      const content: any[] = [];
      if (text) content.push({ type: "text", text });

      for (const c of Object.values(calls)) {
        let args: unknown = {};
        try {
          args = c.args ? JSON.parse(c.args) : {};
        } catch {
          args = {}; // malformed JSON from the model
        }
        content.push({ type: "tool_call", id: c.id, name: c.name, arguments: args });
      }

      const hasToolCalls = Object.keys(calls).length > 0;
      const stopReason: StopReason = hasToolCalls
        ? "toolUse"
        : finishReason === "length"
          ? "length"
          : "stop";

      yield {
        type: "done",
        message: {
          role: "assistant",
          content,
          usage: { input: inputTokens, output: outputTokens },
          stopReason,
        },
      };
    },
  };
}