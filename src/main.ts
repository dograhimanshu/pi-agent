import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { getProvider } from "./Providers/index.ts";
import type { Message, AssistantMessage } from "./types.ts";
import { readTool } from "./Tools/read.ts";
import {runAgent} from "./agent/loop.ts";
import {tools} from "./Tools/index.ts";

// load the .env next to the code, so mypi works from any folder
config({ path: fileURLToPath(new URL("../.env", import.meta.url)), quiet: true });

//const tools = [readTool];

const { values, positionals } = parseArgs({
  options: {
    prompt: { type: "string", short: "p", default: "" },
    provider: { type: "string", default: "openrouter" },
    model: { type: "string" },
  },
  allowPositionals: true,
});

const prompt = values.prompt || positionals.join(" ").trim();

if (!prompt) {
  console.error('Please provide a prompt: npm run dev -- "your prompt"');
  process.exit(1);
}

const provider = getProvider(values.provider);
const model = values.model || provider.defaultModel;
const messages: Message[] = [{ role: "user", content: prompt }];

async function callModel1(): Promise<AssistantMessage> {
  for await (const event of provider.stream({ messages, model, tools })) {
    if (event.type === "text_delta") {
      process.stdout.write(event.delta);
    } else {
      const { usage, stopReason } = event.message;
      console.log(`\n\nUsage: input=${usage.input}, output=${usage.output}`);
      console.log(`Stop reason: ${stopReason}`);
      return event.message; // <- was missing
    }
  }
  throw new Error("No message received from the model.");
}

// agent loop: keep going until the model stops asking for tools
/*while (true) {
  const reply = await callModel();
  messages.push(reply);

  if (reply.stopReason !== "toolUse") break;

  for (const block of reply.content) {
    if (block.type !== "tool_call") continue;

    console.log("-> Calling tool:", { name: block.name });

    const tool = tools.find((t) => t.name === block.name);
    let content: string;
    let isError = false;

    if (!tool) {
      content = `Unknown tool: ${block.name}`;
      isError = true;
    } else {
      try {
        const result = await tool.execute(block.arguments);
        content = typeof result === "string" ? result : JSON.stringify(result);
      } catch (err) {
        content = err instanceof Error ? err.message : String(err);
        isError = true;
      }
    }

    messages.push({
      role: "toolResult",
      toolCallId: block.id,
      toolName: block.name,
      content,
      isError,
    });
  }
}*/

await runAgent({provider,model,tools,messages,onEvent(event){
  if(event.type==="text")process.stdout.write(event.delta)
  else if(event.type==="tool_start") console.log(`\n-> Calling tool: ${event.call.name}`)
  else if(event.type==="message" && event.message.role==="assistant"){
    const {usage,stopReason}=event.message;
    console.log(`\n\nUsage: input=${usage.input}, output=${usage.output}`);
    console.log(`Stop reason: ${stopReason}`);
  }
}})