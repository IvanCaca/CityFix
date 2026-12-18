import { useEffect, useState } from 'react';
import { mojePrijave } from './myReportsApi';
import { probnePrijave } from './myReportsDevelopment';
import './MyReports.css';

const statusi = {
  NA_CEKANJU: 'Na čekanju',
  PRIHVACENA: 'Prihvaćena',
  U_OBRADI: 'U obradi',
  RESENA: 'Rešena',
  ODBIJENA: 'Odbijena',
};

function Ikona({ ime }) {
  const putanje = {
    lista: 'M3 6h1m4 0h13M3 12h1m4 0h13M3 18h1m4 0h13',
    mapa: 'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17m6-14v17',
    zvono: 'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0',
    profil: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
    pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    slika: 'M3 3h18v18H3zM3 18l6-6 3 3 4-5 5 6M10 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    osvezi: 'M20 10a8 8 0 1 0-1 7M20 4v6h-6',
    plus: 'M12 4v16M4 12h16',
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={putanje[ime]} /></svg>;
}

function Kartica({ prijava }) {
  const { naslov, kategorija, lokacija, status, datum } = prijava;
  return (
    <li>
      <div className="mr-photo"><Ikona ime="slika" /></div>
      <div>
        <h2>{naslov}</h2>
        <p>{[kategorija, lokacija].filter(Boolean).join(' · ')}</p>
        <div className="mr-meta">
          <strong data-status={status}>{statusi[status] || 'Nepoznat status'}</strong>
          {datum}
        </div>
      </div>
    </li>
  );
}

function zaPretragu(tekst) {
  // Đ se ne rastavlja na osnovno slovo i dijakritik pri NFD normalizaciji.
  return tekst.toLowerCase().replaceAll('đ', 'dj').normalize('NFD').replace(/\p{M}/gu, '');
}

function Lista({ pregled, scenario, token, status, verzija, upit, osvezi, broj }) {
  const [podaci, setPodaci] = useState(null);
  const [greska, setGreska] = useState('');

  useEffect(() => {
    const kontroler = new AbortController();
    async function ucitaj() {
      try {
        const rezultat = pregled
          ? probnePrijave(scenario, verzija > 0, status)
          : await mojePrijave(token, status, kontroler.signal);
        if (kontroler.signal.aborted) return;
        setPodaci(rezultat);
        if (!status) broj(rezultat.length);
      } catch (err) {
        if (!kontroler.signal.aborted) {
          setGreska(err instanceof TypeError || err instanceof SyntaxError
            ? 'Nije moguće učitati prijave sa servera.' : err.message);
        }
      }
    }
    const tajmer = setTimeout(ucitaj, pregled ? 400 : 0);
    return () => {
      clearTimeout(tajmer);
      kontroler.abort();
    };
  }, [pregled, scenario, token, status, verzija, broj]);

  if (greska) return <div className="mr-state" role="alert">{greska} <button onClick={osvezi}>Pokušaj ponovo</button></div>;
  if (!podaci) return <p className="mr-state" role="status">Učitavanje prijava…</p>;

  const tekst = zaPretragu(upit.trim());
  const lista = podaci.filter(p =>
    zaPretragu([p.naslov, p.kategorija, p.lokacija].join(' ')).includes(tekst));
  if (!lista.length) {
    return <p className="mr-state" role="status">{status || tekst
      ? 'Nema prijava za izabrane kriterijume.' : 'Još nemate prijava.'}</p>;
  }
  return <ul>{lista.map(p => <Kartica key={p.id} prijava={p} />)}</ul>;
}

export default function MyReports({ pregled = false, scenario, sesija, nova }) {
  const [status, setStatus] = useState('');
  const [upit, setUpit] = useState('');
  const [verzija, setVerzija] = useState(0);
  const [ukupno, setUkupno] = useState(null);
  const ime = pregled ? 'Ana' : sesija.korisnik.ime;
  const osvezi = () => setVerzija(v => v + 1);

  return (
    <div className="mr">
      <nav aria-label="Glavna navigacija">
        <strong><Ikona ime="pin" />CityFix</strong>
        <span aria-current="page"><Ikona ime="lista" />Moje prijave</span>
        <button disabled title="Još nije dostupno"><Ikona ime="mapa" />Mapa</button>
        <button className="mr-new" onClick={nova} aria-label="Nova prijava"><Ikona ime="plus" /><span>Nova prijava</span></button>
        <button disabled title="Još nije dostupno"><Ikona ime="zvono" />Obaveštenja</button>
        <button disabled title="Profil još nije dostupan"><Ikona ime="profil" /><span>Profil</span><b>{pregled ? 'Probni profil' : ime}</b></button>
      </nav>
      <main>
        <header>
          <h1>Moje prijave</h1>
          <p>{ime ? 'Zdravo, ' + ime : 'Zdravo'} <span>– ovde pratite status svih svojih prijava</span></p>
          <button onClick={osvezi}><Ikona ime="osvezi" />Osveži</button>
        </header>
        {pregled && <p className="mr-preview">Razvojni pregled · Probni podaci bez veze sa serverom.</p>}
        <div className="mr-tools">
          <div role="group" aria-label="Filter po statusu">
            <button aria-pressed={!status} onClick={() => setStatus('')}>
              Sve{ukupno !== null && !status ? ' (' + ukupno + ')' : ''}
            </button>
            {Object.entries(statusi).map(([kod, naziv]) => (
              <button key={kod} aria-pressed={status === kod} onClick={() => setStatus(kod)}>{naziv}</button>
            ))}
          </div>
          <input type="search" placeholder="Pretraži moje prijave" aria-label="Pretraži moje prijave"
            value={upit} onChange={e => setUpit(e.target.value)} />
        </div>
        <Lista key={status + verzija} pregled={pregled} scenario={scenario} token={sesija?.token}
          status={status} verzija={verzija} upit={upit} osvezi={osvezi} broj={setUkupno} />
      </main>
    </div>
  );
}
