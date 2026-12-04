import Anthropic from "@anthropic-ai/sdk";

import type {Provider,StreamOptions,StopReason} from "../types.js";

export function createAnthropic():Provider{
    const client=new Anthropic();
    return{
        name:"anthropic",
        defaultModel:"claude-sonnet-5"
        async *stream({messages,model,system}){
            const stream=client.messages.stream({
                model, 
                max_toekens:4096,
                system,
                messages:messages.map((m)=>({
                    role:m.role,
                    content:m.content
                }))
            })
            let text="";
            for await(const event of stream){
                if(event.type==="content_block_delta" && event.delta.type==="text_delta"){
                    text+=event.delta.text;
                    yield {type:"content_block_delta",delta:{type:"text_delta",text:event.delta.text}};
                }
                const final=await stream.finalMessage();
                const stopReason:SropReason=final.stop_reason==="stop"?"stop":final.stop_reason==="length"?"length":"toolUse";
                yield {
                    type:"done",
                    message:{
                        role:"assistant",
                        content:text,
                        usage:{input:final.usage.input_tokens,output:final.usage.output_tokens,total:final.usage.total_tokens}
                    },
                    stopReason};
            }
        }
}
} 