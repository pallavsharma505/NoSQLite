import Logger from "./Logger";
import fs from "node:fs";

export default class Database{
    constructor(path: string, debug: boolean = false){
        if(path == ":memory:"){
            Logger.log("In-memory database created");
        } else {
            if(!fs.existsSync(path)){
                fs.writeFileSync(path, "");
                Logger.log(`Database file created at path: ${path}`);
            }
            Logger.log(`Database created at path: ${path}`);
        }
    }
}