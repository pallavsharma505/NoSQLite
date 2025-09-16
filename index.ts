import Database from "./src/Database";
import Logger, { type LogLevel } from "./src/Logger";

class NoSQLite {
    debug: LogLevel = "ALL";
    constructor(debug: LogLevel = "ALL"){
        this.debug = debug;
        Logger.log("NoSQLite instance created");
    }

    selectDatabase(path: string){
        Logger.log(`Selecting database at path: ${path}`);
        return new Database(path, this.debug === "ALL");
    }
}

export default NoSQLite;