import type {
  AssistantMessage,
  ToolCallBlock,
  Provider,
  Tool,
  Message,
} from "../types.ts";

export type AgentEvent =
  | { type: "text"; delta: string }
  | { type: "tool_start"; call: ToolCallBlock }
  | { type: "tool_end"; call: ToolCallBlock; result: string; isError: boolean }
  | { type: "message"; message: Message };

export type AgentOptions = {
  provider: Provider;
  model: string;
  system?: string;
  tools: Tool[];
  messages: Message[];
  maxTurns?: number;
  onEvent?: (event: AgentEvent) => void | Promise<void>;
};

export async function runAgent(options: AgentOptions): Promise<void> {
  const { provider, model, system, tools, messages, onEvent } = options;
  const maxTurns = options.maxTurns ?? 20;

  const emit = async (event: AgentEvent) => {
    await onEvent?.(event);
  };

  const push = async (message: Message) => {
    messages.push(message);
    await emit({ type: "message", message });
  };

  for (let turn = 1; turn <= maxTurns; turn++) {
    let assistant: AssistantMessage | undefined;

    for await (const event of provider.stream({ messages, model, system, tools })) {
      if (event.type === "text_delta") {
        await emit({ type: "text", delta: event.delta });
      } else {
        assistant = event.message;
      }
    }

    if (!assistant) throw new Error("No message received from the model.");
    await push(assistant);

    if (assistant.stopReason !== "toolUse") return;

    for (const call of assistant.content) {
      if (call.type !== "tool_call") continue;
      await emit({ type: "tool_start", call });

      let result: string;
      let isError = false;

      try {
        const tool = tools.find((t) => t.name === call.name);
        if (!tool) throw new Error(`Unknown tool: ${call.name}`);
        const toolResult = await tool.execute(call.arguments);
        result =
          typeof toolResult === "string" ? toolResult : JSON.stringify(toolResult);
      } catch (e) {
        result = `Error: ${e instanceof Error ? e.message : String(e)}`;
        isError = true;
      }

      await emit({ type: "tool_end", call, result, isError });
      await push({
        role: "toolResult",
        toolCallId: call.id,
        toolName: call.name,
        content: result,
        isError,
      });
    }
  }

  throw new Error(`Agent stopped after ${maxTurns} turns without finishing.`);
}
