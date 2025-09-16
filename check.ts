import NoSQLite from ".";

const nsql = new NoSQLite("ALL");
const db = nsql.selectDatabase("./data/test.db");

console.log(db);