import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import {parseArgs} from "node:util";
import { getProvider } from "./Providers/index.ts";
import type { Message } from "./types.js";

// load the .env next to the code, so mypi works from any folder
config({ path: fileURLToPath(new URL("../.env", import.meta.url)), quiet: true });



const {values}=parseArgs({
    options:{
        prompt:{type:"string", short:"p", default:""},
        provider:{type:"string",default:"Openrouter"},
        model:{type:"string"}

    }
})
if(!values.prompt) {
    console.error("Please provide a prompt using -p or --prompt");
    process.exit(1);
}

const provider=getProvider(values.provider);
const model=values.model||provider.defaultModel;
const messages:Message[]=[{role:"user",content:values.prompt}];

for await(const event of provider.stream({messages,model})){
    if(event.type==="text_delta")process.stdout.write(event.delta);
    else {
        const {usage,stopReason}=event.message;
        console.log(`\n\nUsage: input=${usage.input}, output=${usage.output}`);
        console.log(`Stop reason: ${stopReason}`);
    }
    }
