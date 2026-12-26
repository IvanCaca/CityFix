import { useEffect, useRef, useState } from 'react';
import { probneKategorije } from './reportDevelopment';
import { ucitajKategorije, posaljiPrijavu } from './reportApi';
import './ReportPage.css';

const polja = [
  { ime: 'kategorija', labela: 'Kategorija', greska: 'Izaberite kategoriju problema.' },
  { ime: 'naslov', labela: 'Naslov', primer: 'Na primer, ne radi ulična rasveta', greska: 'Unesite naslov problema.' },
  { ime: 'opis', labela: 'Opis problema', primer: 'Šta ste primetili i koliko dugo problem traje?', greska: 'Opišite problem.' },
  { ime: 'adresa', labela: 'Adresa', primer: 'Ulica, broj i mesto', greska: 'Unesite adresu problema.' },
];

function proveri(podaci) {
  const greske = {};
  for (const polje of polja) {
    if (!podaci[polje.ime]) greske[polje.ime] = polje.greska;
  }
  return greske;
}

export default function ReportPage({ pregled, sesija, naPrijavu, mojePrijave }) {
  const formaRef = useRef(null);
  const [kategorije, setKategorije] = useState(pregled ? probneKategorije : []);
  const [greskaKategorija, setGreskaKategorija] = useState('');
  const [greske, setGreske] = useState({});
  const [poruka, setPoruka] = useState('');
  const [greska, setGreska] = useState('');
  const [salje, setSalje] = useState(false);

  useEffect(() => {
    if (pregled) return;
    const kontroler = new AbortController();
    ucitajKategorije(kontroler.signal)
      .then(setKategorije)
      .catch(err => {
        if (!kontroler.signal.aborted) setGreskaKategorija(err.message);
      });
    return () => kontroler.abort();
  }, [pregled]);

  function izmeni(event) {
    const ime = event.target.name;
    setGreske(prethodne => ({ ...prethodne, [ime]: '' }));
    setGreska('');
    setPoruka('');
  }

  async function posalji(event) {
    event.preventDefault();
    if (salje) return;
    const forma = event.currentTarget;
    const podaci = Object.fromEntries(new FormData(forma));
    for (const ime in podaci) podaci[ime] = podaci[ime].trim();

    const problemi = proveri(podaci);
    setGreske(problemi);
    setGreska('');
    setPoruka('');
    const prvo = Object.keys(problemi)[0];
    if (prvo) {
      forma.elements.namedItem(prvo).focus();
      return;
    }
    if (pregled) {
      setPoruka('Sva obavezna polja su popunjena. Prijava nije poslata niti sačuvana.');
      return;
    }

    setSalje(true);
    try {
      const status = await posaljiPrijavu(podaci, sesija?.token);
      forma.reset();
      setPoruka('Prijava je sačuvana. Status: ' + status);
    } catch (err) {
      setGreska(err.message);
    } finally {
      setSalje(false);
    }
  }

  function polje({ ime, labela, primer }) {
    const atributi = {
      id: ime, name: ime, required: true, disabled: salje,
      'aria-invalid': Boolean(greske[ime]),
      'aria-describedby': greske[ime] ? ime + '-greska' : undefined,
    };
    return (
      <div key={ime}>
        <label htmlFor={ime}>{labela} *</label>
        {ime === 'kategorija' ? (
          <select {...atributi} defaultValue="" disabled={salje || !kategorije.length}>
            <option value="" disabled>{kategorije.length ? 'Izaberite kategoriju' : 'Kategorije nisu učitane'}</option>
            {kategorije.map(k => <option key={k.id} value={k.id}>{k.naziv}</option>)}
          </select>
        ) : ime === 'opis' ? (
          <textarea {...atributi} placeholder={primer} rows={4} />
        ) : (
          <input {...atributi} placeholder={primer} />
        )}
        {greske[ime] && <p id={ime + '-greska'} role="alert" className="cf-report__error">{greske[ime]}</p>}
        {ime === 'kategorija' && greskaKategorija && <p role="alert" className="cf-report__error">{greskaKategorija}</p>}
      </div>
    );
  }

  function otkazi() {
    if (window.confirm('Napustiti formu i vratiti se na prijavu na sistem? Uneti podaci će biti obrisani.')) {
      formaRef.current.reset();
      naPrijavu();
    }
  }

  const [kategorija, naslov, opis, adresa] = polja;
  return (
    <div className="cf-report">
      <header>
        <div className="cf-report__bar">
          <strong className="cf-report__brand"><Ikona ime="pin" />CityFix</strong>
          <nav aria-label="Glavna navigacija">
            <button disabled={!mojePrijave || salje} onClick={mojePrijave}
              title={pregled ? 'Razvojni pregled je na ?us04' : undefined}><Ikona ime="lista" />Moje prijave</button>
            <button disabled title="Mapa još nije dostupna"><Ikona ime="mapa" />Mapa</button>
            <button disabled title="Obaveštenja još nisu dostupna"><Ikona ime="zvono" />Obaveštenja</button>
          </nav>
          <button type="button" className="cf-report__primary" aria-current="page"
            onClick={() => formaRef.current.elements.namedItem('kategorija').focus()}>
            ＋ Nova prijava
          </button>
          <span className="cf-report__user"><Ikona ime="profil" />{pregled ? 'Razvojni pregled' : 'Korisnik'}</span>
        </div>
      </header>
      <main>
        <button className="cf-report__back" onClick={otkazi} disabled={salje} aria-label="Nazad na prijavu na sistem">
          <Ikona ime="nazad" /><span>Nazad na prijavu na sistem</span>
        </button>
        <h1>Nova prijava</h1>
        {mojePrijave && <button className="cf-report__mobile-list" onClick={mojePrijave} disabled={salje}>Moje prijave</button>}
        <p className="cf-report__intro">Polja označena zvezdicom (*) su obavezna.</p>
        {pregled && <p className="cf-report__preview">Razvojni pregled · Probne kategorije, bez slanja i čuvanja.</p>}
        <form ref={formaRef} noValidate onSubmit={posalji} onChange={izmeni}>
          <section className="cf-report__details">
            <h2>Opis problema</h2>
            {polje(kategorija)}
            {polje(naslov)}
            {polje(opis)}
            <div className="cf-report__photo">
              <strong>Fotografija (opciono)</strong>
              <div className="cf-report__drop">
                <Ikona ime="kamera" />
                <b>Dodaj fotografiju</b>
                <small>Dodavanje fotografije još nije dostupno.</small>
              </div>
            </div>
          </section>
          <section className="cf-report__location">
            <h2>Lokacija *</h2>
            <div className="cf-report__modes">
              <strong>Unesi adresu</strong>
              <button type="button" disabled>Označi na mapi</button>
            </div>
            <div className="cf-report__map">
              <Ikona ime="mapa" />
              Izbor na mapi još nije dostupan. Unesite adresu.
            </div>
            {polje(adresa)}
          </section>
          {greska && <p role="alert" className="cf-report__error">{greska}</p>}
          {poruka && <p role="status" className="cf-report__notice">{poruka}</p>}
          <footer>
            <p className="cf-report__notice">Nakon slanja prijava dobija status „Na čekanju“ dok je komunalni službenik ne pregleda.</p>
            <button type="button" className="cf-report__cancel" disabled={salje} onClick={otkazi}>Otkaži</button>
            <button type="submit" className="cf-report__primary" disabled={salje || !kategorije.length}>
              {pregled ? 'Proveri unos' : salje ? 'Slanje…' : 'Pošalji prijavu'}
            </button>
          </footer>
        </form>
      </main>
    </div>
  );
}

const putanje = {
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  nazad: 'M15 5l-7 7 7 7',
  lista: 'M3 6h1m4 0h13M3 12h1m4 0h13M3 18h1m4 0h13',
  mapa: 'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17m6-14v17',
  zvono: 'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0',
  profil: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
  kamera: 'M2 7h5l2-3h6l2 3h5v13H2zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
};

function Ikona({ ime }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
      <path d={putanje[ime]} />
    </svg>
  );
}
