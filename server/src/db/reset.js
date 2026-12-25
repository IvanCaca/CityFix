// Briše lokalnu bazu i sačuvane fotografije i pravi bazu ponovo sa početnim podacima.
// Pokretanje: npm run db:reset  (PAŽNJA: briše sve podatke u lokalnoj bazi i sve fotografije)
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, "../..");
const dbPath = path.resolve(serverRoot, process.env.DB_PATH || "./data/cityfix.db");
const uploadDir = path.resolve(serverRoot, process.env.UPLOAD_DIR || "./data/uploads");

for (const fajl of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
  fs.rmSync(fajl, { force: true });
}
console.log("Stara baza obrisana.");

// EN-04: fotografije bez baze nemaju smisla – brišu se ceo folder i sve u njemu.
// Zaštita od greške u .env: nikad ne brišemo folder server/ ni neki iznad njega.
const odUploadDoServera = path.relative(uploadDir, serverRoot);
const serverJeUnutra = !odUploadDoServera.startsWith("..") && !path.isAbsolute(odUploadDoServera);
if (serverJeUnutra) {
  console.error(`UPLOAD_DIR (${uploadDir}) ne sme biti folder server/ ni folder iznad njega – fotografije nisu obrisane.`);
} else {
  fs.rmSync(uploadDir, { recursive: true, force: true });
  console.log("Fotografije obrisane.");
}

await import("./seed.js");
