import type { Provider } from "../types.ts";

import { createOpenAiCompact } from "./openai-compat.ts";
import { createAnthropic } from "./anthropic.ts";
import { createOpenRouter } from "./Openrouter.ts";

const providers: Record<string, () => Provider> = {
  anthropic: createAnthropic,
  openrouter: createOpenRouter,
  openai: () =>
    createOpenAiCompact(
      "openai",
      "https://api.openai.com/v1",
      process.env.OPENAI_API_KEY || "",
      "gpt-4o"
    ),
  azureopenai: () =>
    createOpenAiCompact(
      "azureopenai",
      `https://${process.env.AZURE_OPENAI_RESOURCE_NAME}.openai.azure.com/openai/deployments/${process.env.AZURE_OPENAI_DEPLOYMENT_NAME}`,
      process.env.AZURE_OPENAI_API_KEY || "",
      "gpt-4o"
    ),
  grok: () =>
    createOpenAiCompact(
      "grok",
      "https://api.grok.com/v1",
      process.env.GROK_API_KEY || "",
      "grok-4o"
    ),
  gemini: () =>
    createOpenAiCompact(
      "gemini",
      "https://api.gemini.com/v1",
      process.env.GEMINI_API_KEY || "",
      "gemini-4o"
    ),
};

export function getProvider(name: string): Provider {
  const create = providers[name.toLowerCase()];
  if (!create) {
    throw new Error(`Provider ${name} not found`);
  }
  return create();
}
