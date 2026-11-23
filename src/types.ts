export type Usage={input:number,outpur:number}
export type StopReason="stop"|"length"|"toolUse";

export type UserMessage={role:"user",content:string}
export type AssistantMessage={role:"assistant",content:string,usage:Usage,stopReason:StopReason }

export type Message=UserMessage|AssistantMessage

export type StreamEvent={type:"text_delta",delta:string}|{type:"done",message:AssistantMessage}|{type:"done",message:AssistantMessage };


export type StreamOptions={messages:Message[],model:string,system:string}

export interface Provider{
    none:string;
    defaultModel:string;
    stream(options:StreamOptions):AsyncIterable<StreamEvent>;
}