import { useEffect, useRef, useState } from 'react';
import { procitaj, proveriOdgovor, putanjaListe, pripremiPromenu, promeniStatus } from './incomingApi';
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

function vremeIzmene(vreme) {
  // SQLite datetime('now') vraća UTC bez oznake zone.
  const datum = new Date(vreme.includes('T') ? vreme : vreme.replace(' ', 'T') + 'Z');
  return datum.toLocaleString('sr-Latn-RS');
}

function PromenaStatusa({ prijava, izvor, salje, setSalje, primeni }) {
  const odbijanje = useRef(null);
  const [novi, setNovi] = useState('');
  const [razlog, setRazlog] = useState('');
  const [greska, setGreska] = useState('');
  const [poruka, setPoruka] = useState('');

  function otkazi() {
    odbijanje.current.close();
    setNovi('');
    setRazlog('');
    setGreska('');
  }

  async function potvrdi(event) {
    event.preventDefault();
    if (salje) return;
    setGreska('');
    setPoruka('');
    try {
      const telo = pripremiPromenu(prijava.status, novi, razlog);
      setSalje(true);
      let rezultat;
      if (import.meta.env.DEV && izvor.pregled) {
        const { simulirajPromenu } = await import('./incomingDevelopment');
        rezultat = await simulirajPromenu(prijava.id, telo, izvor.scenario);
      } else {
        rezultat = await promeniStatus(prijava.id, telo, izvor.sesija);
      }
      otkazi();
      primeni(rezultat);
      const uvod = izvor.pregled ? 'Simulacija bez čuvanja na serveru' : 'Status je promenjen';
      setPoruka(uvod + ' · ' + statusi[rezultat.status] + ' · ' + vremeIzmene(rezultat.izmenjena));
    } catch (err) {
      setGreska(err instanceof TypeError ? 'Proverite vezu i osvežite listu pre novog pokušaja.' : err.message);
    } finally {
      setSalje(false);
    }
  }

  return (
    <section className="ir-change">
      <h3>Promena statusa</h3>
      {izvor.pregled && <small>Simulacija · Promene važe samo do ponovnog učitavanja stranice.</small>}
      <label>Novi status
        <select disabled={salje} value={novi} onChange={e => {
          setNovi(e.target.value);
          setGreska('');
          setPoruka('');
        }}>
          <option value="">Izaberite status</option>
          {Object.entries(statusi).map(([kod, naziv]) => (
            <option key={kod} value={kod} disabled={prijava.status === kod}>{naziv}</option>
          ))}
        </select>
      </label>
      <button className="ir-confirm" disabled={!novi || salje}
        onClick={novi === 'ODBIJENA' ? () => odbijanje.current.showModal() : potvrdi}>
        {salje ? 'Promena u toku…' : novi === 'ODBIJENA' ? 'Unesi razlog odbijanja' : 'Potvrdi promenu'}
      </button>
      {poruka && <p role="status">{poruka}</p>}
      {greska && novi !== 'ODBIJENA' && <p role="alert">{greska}</p>}
      <dialog ref={odbijanje} aria-labelledby="ir-reject-title" onCancel={e => {
        e.preventDefault();
        e.stopPropagation();
        if (!salje) otkazi();
      }}>
        <form onSubmit={potvrdi}>
          <h3 id="ir-reject-title">Odbijanje prijave #{prijava.id}</h3>
          {izvor.pregled && <small>Simulacija bez slanja na server</small>}
          <label>Razlog odbijanja (5–500 znakova)
            <textarea rows={5} aria-required="true" value={razlog} disabled={salje}
              onChange={e => { setRazlog(e.target.value); setGreska(''); }} />
          </label>
          {greska && <p role="alert">{greska}</p>}
          <div className="ir-row">
            <button type="button" disabled={salje} onClick={otkazi}>Otkaži</button>
            <button className="ir-confirm" disabled={salje}>{salje ? 'Promena u toku…' : 'Potvrdi odbijanje'}</button>
          </div>
        </form>
      </dialog>
    </section>
  );
}

function Detalji({ id, izvor, zatvori, osvezi }) {
  const dijalog = useRef(null);
  const [pokusaj, setPokusaj] = useState(0);
  const [salje, setSalje] = useState(false);
  const [izmena, setIzmena] = useState(null);
  const { podaci, greska } = usePodaci('/api/prijave/' + id, izvor, pokusaj);
  const p = izmena ?? podaci;
  // PR #3 još ne vraća fotografiju. Naziv polja se podešava tek po potvrdi ugovora.
  const fotoPolje = import.meta.env.VITE_US08_FOTO_POLJE;
  const fotografija = fotoPolje && p?.[fotoPolje];
  useEffect(() => {
    const element = dijalog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog ref={dijalog} aria-labelledby="ir-title" onCancel={e => {
      e.preventDefault();
      if (!salje) zatvori();
    }}>
      <div className="ir-row">
        <strong id="ir-title">Detalji prijave #{id}</strong>
        <button onClick={zatvori} disabled={salje}>Zatvori</button>
      </div>
      {izvor.pregled && <small>Probni podaci</small>}
      {greska && <Greska tekst={greska} ponovi={() => setPokusaj(pokusaj + 1)} />}
      {!greska && !p && <p role="status">Učitavanje detalja…</p>}
      {p && <>
        <h2>{p.naslov}</h2>
        <Status kod={p.status} />
        <dl>
          <dt>Datum prijave</dt><dd>{datum(p)}</dd>
          {p.izmenjena && <><dt>Poslednja izmena</dt><dd>{vremeIzmene(p.izmenjena)}</dd></>}
          {p.razlogOdbijanja && <><dt>Razlog odbijanja</dt><dd>{p.razlogOdbijanja}</dd></>}
          <dt>Kategorija</dt><dd>{p.kategorija.naziv}</dd>
          <dt>Lokacija</dt><dd>{lokacija(p)}</dd>
          <dt>Opis problema</dt><dd>{p.opis}</dd>
        </dl>
        {typeof fotografija === 'string' && /^(https:\/\/|\/(?!\/))/.test(fotografija) && (
          <img src={fotografija} alt="Fotografija prijavljenog problema"
            referrerPolicy="no-referrer" onError={e => { e.currentTarget.hidden = true; }} />
        )}
        <PromenaStatusa prijava={p} izvor={izvor} salje={salje} setSalje={setSalje}
          primeni={rezultat => { setIzmena(rezultat); osvezi(); }} />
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
        {id !== null && <Detalji id={id} izvor={izvor} osvezi={osvezi} zatvori={() => otvori(null)} />}
      </main>
    </div>
  );
}
