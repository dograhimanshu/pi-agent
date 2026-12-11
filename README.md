# pi-agent (`mypi`)
 
A small, readable **AI coding-agent harness** written in TypeScript. It sits between you and an LLM, lets the model call local tools (read files, run shell commands), feeds the results back, and loops until the task is done.
 
> Think of it as a minimal, hackable version of tools like Claude Code or Pi: ~500 lines, no framework, easy to learn from and extend.
 
---
 
## Table of contents
 
1. [What is an "agent harness"?](#1-what-is-an-agent-harness)
2. [Features](#2-features)
3. [Architecture](#3-architecture)
4. [The agent loop](#4-the-agent-loop)
5. [Core concepts](#5-core-concepts)
6. [Project structure](#6-project-structure)
7. [Getting started](#7-getting-started)
8. [Usage](#8-usage)
9. [Supported providers](#9-supported-providers)
10. [Built-in tools](#10-built-in-tools)
11. [Extending the project](#11-extending-the-project)
12. [Known limitations](#12-known-limitations)
13. [Troubleshooting](#13-troubleshooting)
 
---
 
## 1. What is an "agent harness"?
 
An LLM on its own can only produce text. To *do* things (read a file, run a test, edit code) it needs a **mediator** that:
 
1. sends the conversation and a list of available tools to the model,
2. notices when the model asks to use a tool,
3. runs that tool on the model's behalf,
4. sends the result back, and repeats.
 
That mediator is the **harness**. `pi-agent` is exactly that and nothing more.
 
```mermaid
flowchart LR
    C["Client<br/>(you, in the terminal)"] <--> H["Harness / mediator<br/>(pi-agent)"]
    H <--> M["Model(s)<br/>(Anthropic, OpenAI, OpenRouter, ...)"]
    H <--> T["Local tools<br/>(read, bash)"]
```
 
The repo's own sketch (`architect.excalidraw.json`) shows the same idea: **model/s ⇄ mediator (the AI harness) ⇄ client**.
 
---
 
## 2. Features
 
- **Agent loop**: the model can call tools repeatedly until it finishes (capped at 20 turns by default).
- **Provider-agnostic**: one small `Provider` interface; swap models with a CLI flag.
- **Streaming output**: tokens print as they arrive.
- **Tools**: `read` (read a text file) and `bash` (run a shell command with timeout and output cap).
- **Usage reporting**: prints input/output token counts and stop reason.
- **Zero build step**: runs TypeScript directly through `tsx`.
 
---
 
## 3. Architecture
 
```mermaid
flowchart TB
    subgraph CLI["Entry point"]
        BIN["bin/mypi.js<br/>registers tsx, imports main.ts"]
        MAIN["src/main.ts<br/>parse args, load .env,<br/>build first message, print events"]
    end
 
    subgraph CORE["Agent core"]
        LOOP["src/agent/loop.ts<br/>runAgent()"]
        TYPES["src/types.ts<br/>shared types"]
    end
 
    subgraph PROV["Providers (src/Providers)"]
        IDX["index.ts<br/>getProvider(name)"]
        ANT["anthropic.ts"]
        OR["Openrouter.ts"]
        OAI["openai-compat.ts<br/>OpenAI, Azure, Grok, Gemini"]
    end
 
    subgraph TOOLS["Tools (src/Tools)"]
        TIDX["index.ts<br/>tools[]"]
        READ["read.ts"]
        BASH["bash.ts"]
    end
 
    BIN --> MAIN
    MAIN --> IDX
    MAIN --> TIDX
    MAIN --> LOOP
    IDX --> ANT & OR & OAI
    TIDX --> READ & BASH
    LOOP -- "provider.stream()" --> PROV
    LOOP -- "tool.execute()" --> TOOLS
    TYPES -. used by .-> CORE
    TYPES -. used by .-> PROV
    TYPES -. used by .-> TOOLS
```
 
**Design idea:** the loop knows nothing about any specific vendor or tool. It only talks to the `Provider` and `Tool` interfaces defined in `src/types.ts`. Each provider translates between the vendor's wire format and the harness's own neutral message format.
 
---
 
## 4. The agent loop
 
This is the heart of the project (`src/agent/loop.ts`).
 
```mermaid
flowchart TD
    A([Start: messages = user prompt]) --> B["turn = 1"]
    B --> C["provider.stream(messages, tools)"]
    C --> D["Emit text deltas to the terminal"]
    D --> E["Receive final assistant message<br/>(text + tool_call blocks + usage + stopReason)"]
    E --> F["Append assistant message to history"]
    F --> G{"stopReason == toolUse?"}
    G -- "No (stop / length)" --> Z([Done])
    G -- Yes --> H["For each tool_call block"]
    H --> I["Emit tool_start"]
    I --> J{"Tool exists?"}
    J -- No --> K["result = Error: Unknown tool"]
    J -- Yes --> L["tool.execute(arguments)"]
    L -- success --> M["result = output string"]
    L -- throws --> K
    K --> N["Append toolResult message<br/>(isError = true)"]
    M --> O["Append toolResult message"]
    N --> P{"turn < maxTurns?"}
    O --> P
    P -- Yes --> Q["turn++"] --> C
    P -- No --> X([Throw: stopped after N turns])
```
 
### One example, step by step
 
```mermaid
sequenceDiagram
    actor U as You
    participant M as main.ts
    participant L as runAgent loop
    participant P as Provider
    participant LLM as Model API
    participant T as bash tool
 
    U->>M: mypi "how many .ts files are here?"
    M->>L: runAgent(provider, model, tools, messages)
    L->>P: stream(messages, tools)
    P->>LLM: chat request (streaming)
    LLM-->>P: tool_call: bash("find . -name '*.ts' | wc -l")
    P-->>L: done (stopReason = toolUse)
    L->>T: execute({command})
    T-->>L: "7"
    L->>P: stream(messages + toolResult)
    P->>LLM: chat request with tool output
    LLM-->>P: "There are 7 TypeScript files."
    P-->>L: text deltas, then done (stopReason = stop)
    L-->>M: events (text, tool_start, message...)
    M-->>U: prints answer + token usage
```
 
---
 
## 5. Core concepts
 
All defined in [`src/types.ts`](src/types.ts).
 
### Messages
 
The conversation history is an array of three message kinds:
 
| Role | Shape | Meaning |
|---|---|---|
| `user` | `{ role, content: string }` | What you typed |
| `assistant` | `{ role, content: ContentBlock[], usage, stopReason }` | Model reply: text blocks and/or tool-call blocks |
| `toolResult` | `{ role, toolCallId, toolName, content, isError }` | Output of a tool, linked back to the call by id |
 
```mermaid
classDiagram
    class Message
    class UserMessage { role: "user"; content: string }
    class AssistantMessage { role: "assistant"; content: ContentBlock[]; usage: Usage; stopReason: StopReason }
    class ToolResultMessage { role: "toolResult"; toolCallId; toolName; content; isError }
    class TextBlock { type: "text"; text }
    class ToolCallBlock { type: "tool_call"; id; name; arguments }
 
    Message <|-- UserMessage
    Message <|-- AssistantMessage
    Message <|-- ToolResultMessage
    AssistantMessage o-- TextBlock
    AssistantMessage o-- ToolCallBlock
```
 
### Stop reasons
 
| `stopReason` | Meaning | Loop behaviour |
|---|---|---|
| `stop` | Model finished normally | Exit |
| `length` | Hit the max-token limit | Exit |
| `toolUse` | Model wants to run tools | Run tools, then loop again |
 
### Provider interface
 
```ts
interface Provider {
  name: string;
  defaultModel: string;
  stream(options: StreamOptions): AsyncIterable<StreamEvent>;
}
// StreamEvent = { type: "text_delta", delta } | { type: "done", message }
```
 
A provider is just an async generator: yield text deltas while streaming, then yield one final `done` event with the full assistant message.
 
### Tool interface
 
```ts
type Tool = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;     // JSON Schema the model sees
  execute(args): Promise<string>;          // what actually runs locally
};
```
 
If `execute` throws, the loop catches it, marks the result `isError: true`, and gives the error text back to the model so it can recover.
 
### Events
 
`runAgent` reports progress through an `onEvent` callback: `text`, `tool_start`, `tool_end`, `message`. `main.ts` uses it to print to the terminal, and a different front end (web UI, logger) could use the same hook.
 
---
 
## 6. Project structure
 
```
pi-agent/
├── bin/
│   └── mypi.js                # CLI launcher (registers tsx, loads src/main.ts)
├── src/
│   ├── main.ts                # CLI: parse flags, load .env, start the agent
│   ├── types.ts               # Message, Tool, Provider, StreamEvent types
│   ├── agent/
│   │   └── loop.ts            # runAgent(): the tool-calling loop
│   ├── Providers/
│   │   ├── index.ts           # provider registry + getProvider()
│   │   ├── anthropic.ts       # Anthropic SDK adapter
│   │   ├── Openrouter.ts      # OpenRouter SDK adapter (default)
│   │   └── openai-compat.ts   # generic OpenAI-compatible adapter
│   └── Tools/
│       ├── index.ts           # exported tools[] list
│       ├── read.ts            # read a file
│       └── bash.ts            # run a shell command
├── architect.excalidraw.json  # original architecture sketch (open at excalidraw.com)
├── package.json
├── tsconfig.json
└── .gitignore                 # ignores .env, node_modules, dist, logs
```
 
---
 
## 7. Getting started
 
### Prerequisites
 
- **Node.js 20 or newer** and npm
- **bash** available on your `PATH` (used by the `bash` tool; on Windows use WSL or Git Bash)
- An API key for at least one provider (see [Supported providers](#9-supported-providers))
 
### Install
 
```bash
git clone https://github.com/dograhimanshu/pi-agent.git
cd pi-agent
npm install
```
 
### Configure
 
Create a `.env` file in the **project root** (it is git-ignored). `main.ts` loads it from next to the code, so it works no matter which folder you run the command from.
 
```env
# Default provider
OPENROUTER_API_KEY=sk-or-...
 
# Optional: only set the ones you use
ANTHROPIC_API_KEY=sk-ant-...
OPENAI_API_KEY=sk-...
 
AZURE_OPENAI_API_KEY=...
AZURE_OPENAI_RESOURCE_NAME=my-resource
AZURE_OPENAI_DEPLOYMENT_NAME=my-deployment
 
GROK_API_KEY=...
GEMINI_API_KEY=...
```
 
### Run
 
```bash
npm run dev -- "list the files in this folder and tell me what this project does"
```
 
The `--` after `npm run dev` is required so npm passes your arguments to the program.
 
### Optional: install the `mypi` command globally
 
```bash
npm link
mypi "what is in package.json?"
```
 
Because `mypi` runs commands in the **current working directory**, you can `cd` into any project and ask it questions about that project.
 
---
 
## 8. Usage
 
```text
mypi [options] "<prompt>"
 
Options:
  -p, --prompt <text>     The prompt (or just pass it as plain arguments)
      --provider <name>   anthropic | openrouter | openai | azureopenai | grok | gemini
                          (default: openrouter)
      --model <id>        Model id; defaults to the provider's default model
```
 
### Examples
 
```bash
# Default provider (OpenRouter, openai/gpt-5.2)
npm run dev -- "Read package.json and summarise the dependencies"
 
# Pick a provider and model
npm run dev -- --provider openai --model gpt-4o "Find all TODO comments in src/"
 
# OpenRouter with a specific model
npm run dev -- --provider openrouter --model anthropic/claude-sonnet-4.5 "Run the tests and explain failures"
 
# Using -p
npm run dev -- -p "How many lines of TypeScript are in src/?"
```
 
### What the output looks like
 
```text
-> Calling tool: bash
There are 612 lines of TypeScript in src/.
 
Usage: input=1843, output=57
Stop reason: stop
```
 
---
 
## 9. Supported providers
 
| Name (`--provider`) | Adapter | Default model | API key env var |
|---|---|---|---|
| `openrouter` (default) | `Openrouter.ts` | `openai/gpt-5.2` | `OPENROUTER_API_KEY` |
| `anthropic` | `anthropic.ts` | `claude-sonnet-5` | `ANTHROPIC_API_KEY` |
| `openai` | `openai-compat.ts` | `gpt-4o` | `OPENAI_API_KEY` |
| `azureopenai` | `openai-compat.ts` | `gpt-4o` | `AZURE_OPENAI_API_KEY` + `AZURE_OPENAI_RESOURCE_NAME` + `AZURE_OPENAI_DEPLOYMENT_NAME` |
| `grok` | `openai-compat.ts` | `grok-4o` | `GROK_API_KEY` |
| `gemini` | `openai-compat.ts` | `gemini-4o` | `GEMINI_API_KEY` |
 
Any service that speaks the OpenAI chat-completions API can be added in a few lines through `createOpenAiCompact(name, baseURL, apiKey, defaultModel)`.
 
---
 
## 10. Built-in tools
 
### `read`
 
Reads a UTF-8 text file and returns its contents.
 
| Parameter | Type | Description |
|---|---|---|
| `path` | string (required) | Path relative to the current folder |
 
### `bash`
 
Runs `bash -c "<command>"` in the current working directory and returns combined stdout and stderr.
 
| Parameter | Type | Description |
|---|---|---|
| `command` | string (required) | The command to run |
| `timeout_ms` | number | Timeout in ms (default `30000`) |
 
Safety-related behaviour:
- stdin is closed, so interactive commands can't hang the agent
- on timeout the process is killed with `SIGKILL`
- output is capped at 30,000 characters
- a non-zero exit code is reported to the model as an error
 
> ⚠️ **Security warning:** the `bash` tool runs whatever the model asks, with **your user's permissions and no confirmation prompt**. Run `mypi` only in folders and environments you are comfortable letting an AI modify (ideally a container, VM, or a disposable project copy). The `read` tool is not sandboxed to the project folder either.
 
---
 
## 11. Extending the project
 
### Add a new tool
 
1. Create `src/Tools/write.ts`:
 
```ts
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Tool } from "../types.ts";
 
export const writeTool: Tool = {
  name: "write",
  description: "Write text to a file, overwriting it",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "File path, relative to the current folder" },
      content: { type: "string", description: "Text to write" },
    },
    required: ["path", "content"],
  },
  async execute(args) {
    await writeFile(resolve(process.cwd(), String(args.path)), String(args.content));
    return `Wrote ${String(args.path)}`;
  },
};
```
 
2. Register it in `src/Tools/index.ts`:
 
```ts
export const tools: Tool[] = [readTool, bashTool, writeTool];
```
 
### Add a new OpenAI-compatible provider
 
In `src/Providers/index.ts`:
 
```ts
mistral: () =>
  createOpenAiCompact(
    "mistral",
    "https://api.mistral.ai/v1",
    process.env.MISTRAL_API_KEY || "",
    "mistral-large-latest"
  ),
```
 
### Add a non-compatible provider
 
Implement the `Provider` interface (an async generator yielding `text_delta` events and one final `done` event), then add it to the `providers` map.
 
### Give the agent a system prompt
 
`runAgent` already accepts a `system` option. Pass one from `main.ts`:
 
```ts
await runAgent({ provider, model, tools, messages, system: "You are a careful coding assistant.", onEvent });
```
 
### Other ideas
 
- Multi-turn interactive chat (REPL) instead of a single prompt
- `edit` / `grep` / `glob` tools
- Confirmation prompts before running `bash`
- Session persistence (save/load `messages` as JSON)
- Context-window management and cost tracking
 
---
 
## 12. Known limitations
 
This is an early, learning-oriented project. Be aware of:
 
- **The `anthropic` provider is text-only right now.** It does not pass `tools` to the API and does not convert tool-call/tool-result messages, so the tool loop will not work with `--provider anthropic`. Use `openrouter` (e.g. an Anthropic model via `--model anthropic/...`) or an OpenAI-compatible provider for tool use until this adapter is extended.
- **`grok` and `gemini` entries use placeholder base URLs and model names** (`api.grok.com`, `api.gemini.com`, `grok-4o`, `gemini-4o`). Verify them against each vendor's current OpenAI-compatible endpoint docs before relying on them.
- **Single prompt per run**: no interactive chat or memory between runs.
- **No tests** (`npm test` is a placeholder).
- **No sandboxing or approval step** for tools (see the security warning above).
- Responses are limited to 4096 output tokens per model call.
- Tool arguments that arrive as malformed JSON are silently replaced with `{}`.
 
---
 
## 13. Troubleshooting
 
| Symptom | Likely cause / fix |
|---|---|
| `Please provide a prompt` | You didn't pass a prompt. Use `npm run dev -- "your prompt"` (note the `--`). |
| `Provider <name> not found` | Typo in `--provider`. Valid: `anthropic`, `openrouter`, `openai`, `azureopenai`, `grok`, `gemini`. |
| 401 / authentication errors | Missing or wrong API key in `.env`, or `.env` is not in the project root. |
| `Agent stopped after 20 turns without finishing` | The model kept calling tools. Make the prompt more specific or raise `maxTurns` in `runAgent`. |
| `bash: command not found` / spawn error on Windows | Install WSL or Git Bash so `bash` is on your `PATH`. |
| Nothing happens with `--provider anthropic` when tools are needed | See [Known limitations](#12-known-limitations). |
 
---
 
## License
 
ISC (as declared in `package.json`). Add a `LICENSE` file if you plan to distribute it.
 
