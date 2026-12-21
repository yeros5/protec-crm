// npm run create-user -- email@example.com "Full Name" admin|office|tech
// Prompts for nothing: the password is read from the NEW_USER_PASSWORD variable.
import "./env.js";
const { migrate, getPool } = await import("../lib/db.js");
const { createUser } = await import("../lib/auth.js");
const [email, name = "", role = "office"] = process.argv.slice(2);
if (!email || !process.env.NEW_USER_PASSWORD) { console.error('Usage: NEW_USER_PASSWORD=... npm run create-user -- email "Name" role'); process.exit(1); }
await migrate();
console.log(await createUser({ email, name, role, password: process.env.NEW_USER_PASSWORD }));
await getPool().end();
