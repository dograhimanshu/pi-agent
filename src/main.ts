import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import {parseArgs} from "node:util";

// load the .env next to the code, so mypi works from any folder
config({ path: fileURLToPath(new URL("../.env", import.meta.url)), quiet: true });



const {values}=parseArgs({
    options:{
        prompt:{type:"string", short:"p", default:""},
        model:{type:"string", short:"m", default:"claude-sonnet-5"}

    }
})
if(!values.prompt) {
    console.error("Please provide a prompt using -p or --prompt");
    process.exit(1);
}
const client = new Anthropic();

const stream= await client.message.create({
    max_token:1024,
    message:[{content:values.prompt,role:"user"}],
    model:values.model
});
console.log(message);