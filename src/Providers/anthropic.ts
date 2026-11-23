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
        }
}
}