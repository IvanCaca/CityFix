// Briše lokalnu bazu i pravi je ponovo sa početnim podacima.
// Pokretanje: npm run db:reset  (PAŽNJA: briše sve podatke u lokalnoj bazi)
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.resolve(__dirname, "../..", process.env.DB_PATH || "./data/cityfix.db");

for (const fajl of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
  fs.rmSync(fajl, { force: true });
}
console.log("Stara baza obrisana.");

await import("./seed.js");
