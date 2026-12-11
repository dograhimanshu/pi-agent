import { resolve } from "path/win32";
import { Tool } from "../types.ts";
import { readFile } from "fs/promises";

 

 export const readTool:Tool={
    name:"read",
    description:"Read a text file and returns its contents",
    parameters:{
        type:"object",
        properties:{
            path:{type:"string",description:"path to the file,relative to the current folder"}
        },
        required:["path"]
    },
    async execute(args){
        return readFile(resolve(process.cwd(),String(args.path)),"utf-8");
    },
 };