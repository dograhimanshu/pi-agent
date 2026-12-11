import OpenAI from "openai";

import type { Message, Provider, StopReason, Usage } from "../types.ts";

type OAIMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam;

function toOpenAI(messages: Message[], system?: string): OAIMessage[] {
  const out: OAIMessage[] = [];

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
        ...(toolCalls.length > 0 && { tool_calls: toolCalls }),
      });
      continue;
    }

    // toolResult -> dedicated "tool" message
    out.push({
      role: "tool",
      tool_call_id: m.toolCallId,
      content: m.isError ? `Error: ${m.content}` : m.content,
    });
  }

  return out;
}

export function createOpenAiCompact(
  name: string,
  baseurl: string,
  apikey: string,
  defaultModel: string
): Provider {
  const client = new OpenAI({
    baseURL: baseurl,
    apiKey: apikey,
  });

  return {
    name,
    defaultModel,

    async *stream({ messages, model, system, tools = [] }) {
      const stream = await client.chat.completions.create({
        model,
        stream: true,
        stream_options: { include_usage: true },
        messages: toOpenAI(messages, system),
        ...(tools.length > 0 && {
          tools: tools.map((t) => ({
            type: "function" as const,
            function: {
              name: t.name,
              description: t.description,
              parameters: t.parameters as Record<string, unknown>,
            },
          })),
        }),
      });

      let text = "";
      let usage: Usage = { input: 0, output: 0 };
      let finishReason: string | null = null;

      // tool calls stream in as fragments, keyed by index
      const calls: Record<number, { id: string; name: string; args: string }> = {};

      for await (const event of stream) {
        const choice = event.choices?.[0];
        const delta = choice?.delta;

        if (delta?.content) {
          text += delta.content;
          yield { type: "text_delta", delta: delta.content };
        }

        for (const tc of delta?.tool_calls ?? []) {
          const i = tc.index;
          calls[i] ??= { id: "", name: "", args: "" };
          if (tc.id) calls[i].id = tc.id;
          if (tc.function?.name) calls[i].name += tc.function.name;
          if (tc.function?.arguments) calls[i].args += tc.function.arguments;
        }

        if (choice?.finish_reason) finishReason = choice.finish_reason;

        if (event.usage) {
          usage = {
            input: event.usage.prompt_tokens ?? 0,
            output: event.usage.completion_tokens ?? 0,
          };
        }
      }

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

      const stopReason: StopReason =
        Object.keys(calls).length > 0
          ? "toolUse"
          : finishReason === "length"
            ? "length"
            : "stop";

      yield {
        type: "done",
        message: { role: "assistant", content, usage, stopReason },
      };
    },
  };
}