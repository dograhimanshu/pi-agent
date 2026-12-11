// Tools/bash.ts
import { spawn } from "node:child_process";
import type { Tool } from "../types.ts";

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_OUTPUT_CHARS = 30_000;

export const bashTool: Tool = {
  name: "bash",
  description:
    "Run a bash command and return its combined stdout and stderr. " +
    "Commands run in the current working directory and time out after 30 seconds by default.",
  parameters: {
    type: "object",
    properties: {
      command: {
        type: "string",
        description: "The bash command to run.",
      },
      timeout_ms: {
        type: "number",
        description: "Optional timeout in milliseconds (default 30000).",
      },
    },
    required: ["command"],
  },

  async execute(args: { command: string; timeout_ms?: number }): Promise<string> {
    const { command, timeout_ms = DEFAULT_TIMEOUT_MS } = args;

    if (typeof command !== "string" || !command.trim()) {
      throw new Error("`command` must be a non-empty string.");
    }

    return new Promise<string>((resolve, reject) => {
      const child = spawn("bash", ["-c", command], {
        cwd: process.cwd(),
        stdio: ["ignore", "pipe", "pipe"], // no stdin, so interactive commands can't hang
      });

      let output = "";
      let timedOut = false;

      const onData = (chunk: Buffer) => {
        // stop collecting once we pass the cap, but keep draining the pipe
        if (output.length <= MAX_OUTPUT_CHARS) output += chunk.toString();
      };
      child.stdout.on("data", onData);
      child.stderr.on("data", onData);

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeout_ms);

      child.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });

      child.on("close", (code) => {
        clearTimeout(timer);

        let text = output;
        if (text.length > MAX_OUTPUT_CHARS) {
          text = text.slice(0, MAX_OUTPUT_CHARS) + "\n...[output truncated]";
        }

        if (timedOut) {
          reject(new Error(`Command timed out after ${timeout_ms}ms.\n${text}`));
        } else if (code !== 0) {
          // thrown, so runAgent marks the result as isError
          reject(new Error(`Exit code ${code}\n${text}`));
        } else {
          resolve(text || "(no output)");
        }
      });
    });
  },
};