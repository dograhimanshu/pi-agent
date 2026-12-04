
import OpenAI from "openai";

import type { Provider, StopReason, Usage } from "../types.js";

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

        async *stream({ messages, model, system }) {
            const chat: OpenAI.Chat.Completions.ChatCompletionMessageParam[] =
                messages.map((m) => ({
                    role: m.role,
                    content: m.content,
                }));

            const stream = await client.chat.completions.create({
                model,
                stream: true,
                stream_options: { include_usage: true },
                messages: system
                    ? [{ role: "system", content: system }, ...chat]
                    : chat,
            });

            let text = "";
            let usage: Usage = { input: 0, output: 0 };
            let stopReason: StopReason = "stop";

            for await (const event of stream) {
                const choice = event.choices[0];

                if (choice?.delta?.content) {
                    text += choice.delta.content;

                    yield {
                        type: "content_block_delta",
                        delta: {
                            type: "text_delta",
                            text: choice.delta.content,
                        },
                    };
                }

                if (choice?.finish_reason === "length") {
                    stopReason = "length";
                } else if (choice?.finish_reason === "tool_calls") {
                    stopReason = "toolUse";
                }

                if (event.usage) {
                    usage = {
                        input: event.usage.prompt_tokens,
                        output: event.usage.completion_tokens,
                    };
                }
            }

            yield {
                type: "done",
                message: {
                    role: "assistant",
                    content: text,
                    usage: {
                        ...usage,
                        total: usage.input + usage.output,
                    },
                },
                stopReason,
            };
        },
    };
}
