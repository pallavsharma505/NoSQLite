export type LogLevel = "ALL"|"INFO"|"WARN"|"ERROR";

export default class Logger{
    static debug: LogLevel = "ALL";
    static log(message: string){
        if(this.debug === "ALL" || this.debug === "INFO")
            console.log(`\x1b[34m[DEBUG]\x1b[0m ${message}`);
    }
    static warn(message: string){
        if(Logger.debug === "ALL" || Logger.debug === "WARN" || Logger.debug === "INFO")
            console.warn(`\x1b[33m[WARN]\x1b[0m ${message}`);
    }
    static error(message: string){
        if(Logger.debug === "ALL" || Logger.debug === "ERROR" || Logger.debug === "WARN" || Logger.debug === "INFO")
            console.error(`\x1b[31m[ERROR]\x1b[0m ${message}`);
    }
}