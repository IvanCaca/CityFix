import { useEffect, useState } from "react";

// Početna strana – za sada samo proverava vezu sa serverom i bazom.
// Ovde će se dodavati ekrani za korisničke priče (registracija, prijava, prijave...).
export default function App() {
  const [status, setStatus] = useState("provera...");
  const [kategorije, setKategorije] = useState([]);
  const [greska, setGreska] = useState(null);

  useEffect(() => {
    Promise.all([fetch("/api/health"), fetch("/api/kategorije")])
      .then(async ([h, k]) => {
        if (!h.ok || !k.ok) throw new Error("Server nije vratio ispravan odgovor");
        setStatus((await h.json()).baza);
        setKategorije(await k.json());
      })
      .catch(() => setGreska("Nema veze sa serverom. Da li je pokrenut `npm run dev` u folderu server?"));
  }, []);

  return (
    <main className="kontejner">
      <div className="kartica">
        <h1>CityFix</h1>
        <p>Sistem za prijavljivanje problema u gradu</p>
        {greska ? (
          <p className="greska">{greska}</p>
        ) : (
          <p>Baza: <span className="ok">{status}</span></p>
        )}
      </div>

      {kategorije.length > 0 && (
        <div className="kartica">
          <h2>Kategorije problema</h2>
          <ul>
            {kategorije.map((k) => (
              <li key={k.id}>{k.naziv}</li>
            ))}
          </ul>
        </div>
      )}
    </main>
  );
}
