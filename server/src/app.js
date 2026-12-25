// Express aplikacija – ovde se registruju sve rute.
// Odvojena je od index.js da bi testovi mogli da je pokrenu bez fiksnog porta.
import "dotenv/config";
import express from "express";
import { db } from "./db/index.js";
import authRouter from "./routes/auth.js";
import prijaveRouter from "./routes/prijave.js";
import adminRouter from "./routes/admin.js";
import obavestenjaRouter from "./routes/obavestenja.js";
import { prijavljen, uloga } from "./middleware/auth.js";

export const app = express();
app.use(express.json());

// Provera da server i baza rade
app.get("/api/health", (req, res) => {
  db.prepare("SELECT 1").get();
  res.json({ status: "ok", baza: "povezana" });
});

// Javne liste koje trebaju formi za prijavu problema (US-02)
app.get("/api/kategorije", (req, res) => {
  res.json(db.prepare("SELECT id, naziv FROM kategorija WHERE aktivna = 1 ORDER BY naziv").all());
});

// Nadležne službe – vide ih samo službenik i administrator (US-12)
app.get("/api/sluzbe", prijavljen, uloga("SLUZBENIK", "ADMIN"), (req, res) => {
  res.json(db.prepare("SELECT id, naziv, opis FROM sluzba ORDER BY naziv").all());
});

// US-01, US-16
app.use("/api/auth", authRouter);

// US-02, US-04, US-08, US-09, US-12
app.use("/api/prijave", prijaveRouter);

// US-10, US-17 – samo administrator
app.use("/api/admin", adminRouter);

// US-06 – obaveštenja prijavljenog korisnika (EN-05)
app.use("/api/obavestenja", obavestenjaRouter);

// Nepostojeća API ruta
app.use("/api", (req, res) => {
  res.status(404).json({ greska: "Ruta ne postoji" });
});

// Zajednička obrada grešaka
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ greska: "Neispravan JSON u zahtevu" });
  }
  console.error(err);
  res.status(500).json({ greska: "Greška na serveru" });
});
