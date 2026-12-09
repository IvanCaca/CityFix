import "dotenv/config";
import express from "express";
import { db } from "./db/index.js";

const app = express();
app.use(express.json());

// Provera da server i baza rade
app.get("/api/health", (req, res) => {
  db.prepare("SELECT 1").get();
  res.json({ status: "ok", baza: "povezana" });
});

// Javne liste koje trebaju formi za prijavu problema (US-02) i službeniku (US-12)
app.get("/api/kategorije", (req, res) => {
  res.json(db.prepare("SELECT id, naziv FROM kategorija WHERE aktivna = 1 ORDER BY naziv").all());
});

app.get("/api/sluzbe", (req, res) => {
  res.json(db.prepare("SELECT id, naziv, opis FROM sluzba ORDER BY naziv").all());
});

// Ovde dodajemo rute za korisničke priče, npr.:
// app.use("/api/auth", authRouter);       // US-01, US-16
// app.use("/api/prijave", prijaveRouter); // US-02, US-04, US-08, US-09, US-12

// Zajednička obrada grešaka
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ greska: "Greška na serveru" });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`CityFix API radi na http://localhost:${PORT}`));
