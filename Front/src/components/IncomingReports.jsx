import { useEffect, useRef, useState } from 'react';
import { procitaj, proveriOdgovor, putanjaListe } from './incomingApi';
import { pretraziPristigle } from './reportSearch';
import './IncomingReports.css';

const statusi = {
  NA_CEKANJU: 'Na čekanju', PRIHVACENA: 'Prihvaćena', U_OBRADI: 'U obradi',
  RESENA: 'Rešena', ODBIJENA: 'Odbijena',
};

function usePodaci(putanja, { pregled, scenario, sesija }, verzija) {
  const [rezultat, postavi] = useState(null);
  useEffect(() => {
    const kontroler = new AbortController();
    async function ucitaj() {
      try {
        let odgovor;
        if (import.meta.env.DEV && pregled) {
          const { probniOdgovor } = await import('./incomingDevelopment');
          odgovor = probniOdgovor(putanja, scenario);
        } else {
          odgovor = await procitaj(putanja, sesija, kontroler.signal);
        }
        const podaci = proveriOdgovor(putanja, odgovor);
        if (!kontroler.signal.aborted) postavi({ putanja, verzija, podaci });
      } catch (err) {
        if (kontroler.signal.aborted) return;
        const greska = err instanceof TypeError || err instanceof SyntaxError
          ? 'Nije moguće učitati podatke sa servera.' : err.message;
        postavi({ putanja, verzija, greska });
      }
    }
    const tajmer = setTimeout(ucitaj, pregled ? (scenario === 'sporo' ? 3000 : 350) : 0);
    return () => {
      clearTimeout(tajmer);
      kontroler.abort();
    };
  }, [putanja, pregled, scenario, sesija, verzija]);
  if (rezultat?.putanja !== putanja || rezultat.verzija !== verzija) return {};
  return rezultat;
}

function Status({ kod }) {
  return <span className="ir-status" data-kod={kod}>{statusi[kod] || 'Nepoznat status'}</span>;
}

function lokacija(p) {
  if (p.adresa) return p.adresa;
  return Number.isFinite(p.lat) && Number.isFinite(p.lng) ? [p.lat, p.lng].join(', ') : 'Nije navedena';
}

function datum(p) {
  return p.kreirana.slice(0, 10).split('-').reverse().join('.') + '.';
}

function Greska({ tekst, ponovi }) {
  return <div className="ir-message" role="alert">{tekst} <button onClick={ponovi}>Pokušaj ponovo</button></div>;
}

function Detalji({ id, izvor, zatvori }) {
  const dijalog = useRef(null);
  const [pokusaj, setPokusaj] = useState(0);
  const { podaci: p, greska } = usePodaci('/api/prijave/' + id, izvor, pokusaj);
  // PR #3 još ne vraća fotografiju. Naziv polja se podešava tek po potvrdi ugovora.
  const fotoPolje = import.meta.env.VITE_US08_FOTO_POLJE;
  const fotografija = fotoPolje && p?.[fotoPolje];
  useEffect(() => {
    const element = dijalog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog ref={dijalog} aria-labelledby="ir-title" onCancel={zatvori}>
      <div className="ir-row">
        <strong id="ir-title">Detalji prijave #{id}</strong>
        <button onClick={zatvori}>Zatvori</button>
      </div>
      {izvor.pregled && <small>Probni podaci</small>}
      {greska && <Greska tekst={greska} ponovi={() => setPokusaj(pokusaj + 1)} />}
      {!greska && !p && <p role="status">Učitavanje detalja…</p>}
      {p && <>
        <h2>{p.naslov}</h2>
        <Status kod={p.status} />
        <dl>
          <dt>Datum prijave</dt><dd>{datum(p)}</dd>
          <dt>Kategorija</dt><dd>{p.kategorija.naziv}</dd>
          <dt>Lokacija</dt><dd>{lokacija(p)}</dd>
          <dt>Opis problema</dt><dd>{p.opis}</dd>
        </dl>
        {typeof fotografija === 'string' && /^(https:\/\/|\/(?!\/))/.test(fotografija) && (
          <img src={fotografija} alt="Fotografija prijavljenog problema"
            referrerPolicy="no-referrer" onError={e => { e.currentTarget.hidden = true; }} />
        )}
      </>}
    </dialog>
  );
}

function Lista({ rezultat, otvori, ponovi }) {
  const { podaci, greska } = rezultat;
  if (greska) return <Greska tekst={greska} ponovi={ponovi} />;
  if (!podaci) return <p className="ir-message" role="status">Učitavanje prijava…</p>;
  if (!podaci.length) return <p className="ir-message" role="status">Nema prijava za izabrane kriterijume.</p>;
  return (
    <ul>
      {podaci.map(p => (
        <li key={p.id}>
          <button className="ir-card" onClick={() => otvori(p.id)} aria-haspopup="dialog">
            <span className="ir-row"><small>#{p.id} · {datum(p)}</small><Status kod={p.status} /></span>
            <strong>{p.naslov}</strong>
            <span>{p.kategorija.naziv}</span>
            <span className="ir-address">{lokacija(p)}</span>
            <span className="ir-link">Pogledaj detalje ›</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function IncomingReports(izvor) {
  const { pregled, sesija, nazad } = izvor;
  const [status, setStatus] = useState('NA_CEKANJU');
  const [kategorijaId, setKategorija] = useState('');
  const [upit, setUpit] = useState('');
  const [id, otvori] = useState(null);
  const [verzija, setVerzija] = useState(0);
  const osvezi = () => setVerzija(v => v + 1);
  const kategorije = usePodaci('/api/kategorije', izvor, verzija);
  const { podaci: brojevi, greska } = usePodaci('/api/prijave/brojaci', izvor, verzija);
  const rezultat = usePodaci(putanjaListe({ status, kategorijaId }), izvor, verzija);
  const lista = rezultat.podaci
    ? { podaci: pretraziPristigle(rezultat.podaci, upit) }
    : rezultat;

  return (
    <div className="ir">
      <header><div className="ir-row">
        <strong><svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
          <circle cx="12" cy="10" r="2.7" />
        </svg>CityFix</strong>
        <span>{sesija?.korisnik.uloga === 'ADMIN' ? 'Administrator' : 'Službenik'}</span>
        <button onClick={nazad}>{pregled ? 'Izađi iz demo pregleda' : 'Odjavi se'}</button>
      </div></header>
      <main>
        <div className="ir-row"><h1>Pristigle prijave</h1><button onClick={osvezi}>Osveži</button></div>
        {pregled && <p className="ir-demo">Razvojni pregled · Probni podaci bez veze sa serverom</p>}
        {greska ? <Greska tekst={greska} ponovi={osvezi} /> :
          <div className="ir-totals">
            <div>Na čekanju<strong>{brojevi?.naCekanju ?? '–'}</strong></div>
            <div>Prihvaćene danas<strong>{brojevi?.prihvaceneDanas ?? '–'}</strong></div>
            <div>U obradi<strong>{brojevi?.uObradi ?? '–'}</strong></div>
          </div>}
        <div className="ir-tools">
          <label>Status<select value={status} onChange={e => setStatus(e.target.value)}>
            <option value="">Svi statusi</option>
            {Object.entries(statusi).map(([kod, naziv]) => <option key={kod} value={kod}>{naziv}</option>)}
          </select></label>
          <label>Kategorija<select value={kategorijaId} onChange={e => setKategorija(e.target.value)}>
            <option value="">Sve kategorije</option>
            {kategorije.podaci?.map(k => <option key={k.id} value={k.id}>{k.naziv}</option>)}
          </select></label>
          <label>Pretraga<input type="search" value={upit} onChange={e => setUpit(e.target.value)}
            placeholder="Naslov, adresa ili #broj prijave" /></label>
        </div>
        {kategorije.greska && <Greska tekst={'Kategorije: ' + kategorije.greska} ponovi={osvezi} />}
        <p className="ir-count">Najstarije prvo {lista.podaci && '· Broj prijava: ' + lista.podaci.length}</p>
        <Lista rezultat={lista} otvori={otvori} ponovi={osvezi} />
        {id !== null && <Detalji id={id} izvor={izvor} zatvori={() => otvori(null)} />}
      </main>
    </div>
  );
}
