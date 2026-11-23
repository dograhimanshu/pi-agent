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

const stream= await client.messsage.stream({
    max_token:1024, 
    message:[{content:values.prompt,role:"user"}],
    model:values.model
});

for await (const event of stream){
    if(event.type==="content_block_delta" && event.delta.type==="text_delta"){
        process.stdout.write(event.delta.text);
    }
}