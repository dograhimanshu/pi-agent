
import { OpenRouter } from "@openrouter/sdk";

import type { Provider, StreamOptions, StopReason } from "../types.js";

export function createOpenRouter(): Provider {
    const client = new OpenRouter({
        apiKey: process.env.OPENROUTER_API_KEY,
    });

    return {
        name: "openrouter",
        defaultModel: "openai/gpt-5.2",

        async *stream({ messages, model, system }) {
            const stream = await client.chat.send({
                model,
                messages: [
                    ...(system ? [{ role: "system" as const, content: system }] : []),
                    ...messages.map((m) => ({
                        role: m.role,
                        content: m.content,
                    })),
                ],
                max_tokens: 4096,
                stream: true,
                stream_options: {
                    include_usage: true,
                },
            });

            let text = "";
            let inputTokens = 0;
            let outputTokens = 0;
            let stopReason: StopReason = "stop";

            for await (const event of stream) {
                const choice = event.choices?.[0];

                const delta = choice?.delta?.content;

                if (typeof delta === "string" && delta.length > 0) {
                    text += delta;

                    yield {
                        type: "content_block_delta",
                        delta: {
                            type: "text_delta",
                            text: delta,
                        },
                    };
                }

                if (choice?.finish_reason) {
                    stopReason =
                        choice.finish_reason === "length"
                            ? "length"
                            : choice.finish_reason === "tool_calls"
                                ? "toolUse"
                                : "stop";
                }

                if (event.usage) {
                    inputTokens = event.usage.prompt_tokens ?? 0;
                    outputTokens = event.usage.completion_tokens ?? 0;
                }
            }

            yield {
                type: "done",
                message: {
                    role: "assistant",
                    content: text,
                    usage: {
                        input: inputTokens,
                        output: outputTokens,
                        total: inputTokens + outputTokens,
                    },
                },
                stopReason,
            };
        },
    };
}
