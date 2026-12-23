// Jedna zajednička konekcija ka bazi za ceo server.
// Koristi SQLite ugrađen u Node.js (node:sqlite) – ništa ne treba instalirati.
// Pri prvom pokretanju napravi fajl baze i primeni schema.sql.
import "dotenv/config";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, "../..");

export const DB_PATH = path.resolve(serverRoot, process.env.DB_PATH || "./data/cityfix.db");

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");
db.exec(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));

// Ugrađeni LOWER i LIKE u SQLite-u menjaju samo engleska slova (Č i č nisu isto),
// pa za pretragu koristimo JavaScript, koji ispravno radi i sa č, ć, š, ž, đ.
// Upotreba u upitu: instr(mala_slova(naslov), ?) > 0  (US-08, US-10, US-17)
db.function("mala_slova", { deterministic: true }, (tekst) =>
  tekst === null ? null : String(tekst).toLocaleLowerCase("sr")
);

// Izvršava više upita kao jednu celinu: ili prođu svi, ili nijedan.
// Primer: transakcija(() => { promeniStatus(); upisiIstoriju(); });
export function transakcija(fn) {
  db.exec("BEGIN");
  try {
    const rezultat = fn();
    db.exec("COMMIT");
    return rezultat;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
