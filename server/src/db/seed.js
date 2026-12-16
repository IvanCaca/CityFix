// CityFix – početni podaci (EN-03)
// Pokretanje: npm run db:seed
// Može se pokrenuti više puta – postojeći podaci se ne dupliraju.
import bcrypt from "bcryptjs";
import { db, transakcija } from "./index.js";

const kategorije = [
  "Oštećeni putevi i trotoari",
  "Neispravna ulična rasveta",
  "Divlje deponije",
  "Oštećena urbana oprema",
  "Neuređene javne površine",
];

// Nadležne službe (JKP) – nazive po potrebi uskladiti sa dizajnom u Figmi
const sluzbe = [
  ["JKP „Putevi”", "Popravka kolovoza, trotoara i saobraćajnih površina"],
  ["JKP „Javna rasveta”", "Održavanje ulične rasvete"],
  ["JKP „Čistoća i zelenilo”", "Uklanjanje otpada i divljih deponija, održavanje parkova i zelenih površina"],
  ["JKP „Urbana oprema”", "Klupe, kante, stajališta, igrališta"],
];

// Test nalozi SAMO za razvoj – pre puštanja u rad obrisati ili promeniti lozinke
const korisnici = [
  ["Admin", "CityFix", "admin", "admin@cityfix.test", "admin123", "ADMIN"],
  ["Marko", "Službenik", "sluzbenik", "sluzbenik@cityfix.test", "sluzbenik123", "SLUZBENIK"],
  ["Ana", "Građanin", "gradjanin", "gradjanin@cityfix.test", "gradjanin123", "GRADJANIN"],
];

const dodajKategoriju = db.prepare("INSERT OR IGNORE INTO kategorija (naziv) VALUES (?)");
const dodajSluzbu = db.prepare("INSERT OR IGNORE INTO sluzba (naziv, opis) VALUES (?, ?)");
const dodajKorisnika = db.prepare(`
  INSERT OR IGNORE INTO korisnik (ime, prezime, korisnicko_ime, email, lozinka_hash, uloga)
  VALUES (?, ?, ?, ?, ?, ?)
`);

transakcija(() => {
  kategorije.forEach((naziv) => dodajKategoriju.run(naziv));
  sluzbe.forEach(([naziv, opis]) => dodajSluzbu.run(naziv, opis));
  korisnici.forEach(([ime, prezime, korisnickoIme, email, lozinka, uloga]) =>
    dodajKorisnika.run(ime, prezime, korisnickoIme, email, bcrypt.hashSync(lozinka, 10), uloga)
  );
});

const broj = (tabela) => db.prepare(`SELECT COUNT(*) AS n FROM ${tabela}`).get().n;
console.log(
  `Seed gotov – kategorije: ${broj("kategorija")}, službe: ${broj("sluzba")}, korisnici: ${broj("korisnik")}.`
);
