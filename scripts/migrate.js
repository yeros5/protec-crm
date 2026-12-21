// Creates the database tables. Safe to run more than once.  npm run migrate
import "./env.js";
const { migrate, getPool } = await import("../lib/db.js");
await migrate();
console.log("Database ready");
await getPool().end();
