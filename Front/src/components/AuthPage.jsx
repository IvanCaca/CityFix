import { useState } from 'react';
import './AuthPage.css';

/**
 * CityFix login i registracija (US-01 i US-16).
 *
 * Očekivane backend rute (još treba da ih napravi backend tim):
 * POST /api/auth/registracija
 * POST /api/auth/prijava
 *
 * onLogin(data, korisnickoIme) dobija odgovor API-ja nakon uspešne prijave.
 * Sama komponenta NE čuva tokene i NE odlučuje kako radi sesija.
 */
export default function AuthPage({ onLogin, initialView = 'login' }) {
  const [view, setView] = useState(initialView === 'register' ? 'register' : 'login');
  const [poruka, setPoruka] = useState('');
  const [greska, setGreska] = useState('');
  const [ucitava, setUcitava] = useState(false);
  const [login, setLogin] = useState({ korisnicko_ime: '', lozinka: '' });
  const [register, setRegister] = useState({
    ime: '', prezime: '', korisnicko_ime: '', email: '', lozinka: '',
  });

  function promeniPrikaz(sledeci) {
    setView(sledeci);
    setGreska('');
    setPoruka('');
  }

  function promeniLogin(event) {
    const { name, value } = event.target;
    setLogin((prev) => ({ ...prev, [name]: value }));
    setGreska('');
  }

  function promeniRegister(event) {
    const { name, value } = event.target;
    setRegister((prev) => ({ ...prev, [name]: value }));
    setGreska('');
  }

  async function posaljiZahtev(url, podaci) {
    let odgovor;
    try {
      odgovor = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include', // podrška ako backend koristi cookie sesiju
        body: JSON.stringify(podaci),
      });
    } catch {
      throw new Error('Nije moguće povezati se sa serverom. Proveri da li backend radi.');
    }

    const rezultat = await odgovor.json().catch(() => ({}));
    if (!odgovor.ok) {
      throw new Error(rezultat.poruka || rezultat.greska || rezultat.message || 'Zahtev nije uspeo. Proveri unete podatke.');
    }
    return rezultat;
  }

  async function registrujSe(event) {
    event.preventDefault();
    if (ucitava) return;
    setGreska('');
    setPoruka('');

    const podaci = {
      ime: register.ime.trim(),
      prezime: register.prezime.trim(),
      korisnicko_ime: register.korisnicko_ime.trim(),
      email: register.email.trim(),
      lozinka: register.lozinka,
    };

    if (Object.values(podaci).some((v) => !v)) {
      setGreska('Popuni sva obavezna polja.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(podaci.email)) {
      setGreska('Unesi ispravnu e-mail adresu.');
      return;
    }
    if (podaci.lozinka.length < 8) {
      setGreska('Lozinka mora da ima najmanje 8 karaktera.');
      return;
    }

    setUcitava(true);
    try {
      await posaljiZahtev('/api/auth/registracija', podaci);
      setLogin({ korisnicko_ime: podaci.korisnicko_ime, lozinka: '' });
      setRegister({ ime: '', prezime: '', korisnicko_ime: '', email: '', lozinka: '' });
      setView('login');
      setPoruka('Nalog je uspešno kreiran. Sada možeš da se prijaviš.');
    } catch (err) {
      setGreska(err.message);
    } finally {
      setUcitava(false);
    }
  }

  async function prijaviSe(event) {
    event.preventDefault();
    if (ucitava) return;
    setGreska('');
    setPoruka('');

    const podaci = {
      korisnicko_ime: login.korisnicko_ime.trim(),
      lozinka: login.lozinka,
    };
    if (!podaci.korisnicko_ime || !podaci.lozinka) {
      setGreska('Unesi korisničko ime i lozinku.');
      return;
    }

    setUcitava(true);
    try {
      const rezultat = await posaljiZahtev('/api/auth/prijava', podaci);
      setLogin((prev) => ({ ...prev, lozinka: '' }));
      if (onLogin) onLogin(rezultat, podaci.korisnicko_ime);
      else setPoruka('Uspešno si prijavljen/a.');
    } catch (err) {
      setGreska(err.message);
    } finally {
      setUcitava(false);
    }
  }

  const registracija = view === 'register';

  return (
    <main className="cf-auth">
      <aside className="cf-auth__hero" aria-label="O aplikaciji CityFix">
        <div className="cf-auth__brand">
          <span className="cf-auth__brand-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
              <circle cx="12" cy="10" r="2.7" />
            </svg>
          </span>
          <span>CityFix</span>
        </div>

        <div className="cf-auth__hero-copy">
          <h1>Prijavite problem u svom gradu za par minuta</h1>
          <p>Bolji grad počinje od nas. Jednostavno prijavite problem, pratite njegov status i budite deo promene.</p>
          <ul className="cf-auth__benefits">
            <li><span aria-hidden="true">✓</span> Prijavite komunalni problem</li>
            <li><span aria-hidden="true">✓</span> Pratite status svoje prijave</li>
            <li><span aria-hidden="true">✓</span> Pomozite da grad bude uređeniji</li>
          </ul>
        </div>
        <p className="cf-auth__hero-footer">CityFix · Za lepši grad</p>
      </aside>

      <section className="cf-auth__content" aria-label={registracija ? 'Registracija' : 'Prijava'}>
        <div className="cf-auth__mobile-brand">
          <span className="cf-auth__brand-icon" aria-hidden="true">◆</span>
          <strong>CityFix</strong>
        </div>
        <div className="cf-auth__card">
          {registracija && (
            <button type="button" className="cf-auth__back" onClick={() => promeniPrikaz('login')}>
              ← Nazad na prijavu
            </button>
          )}
          <h2>{registracija ? 'Registracija' : 'Prijava na sistem'}</h2>
          <p className="cf-auth__subtitle">
            {registracija ? 'Kreirajte nalog i prijavite probleme u svom gradu.' : 'Dobro došli nazad! Prijavite se na svoj nalog.'}
          </p>

          {greska && <div role="alert" className="cf-auth__alert cf-auth__alert--error">{greska}</div>}
          {poruka && <div role="status" className="cf-auth__alert cf-auth__alert--success">{poruka}</div>}

          {registracija ? (
            <form onSubmit={registrujSe} className="cf-auth__form">
              <div className="cf-auth__two-cols">
                <label className="cf-auth__field">
                  <span>Ime</span>
                  <input name="ime" value={register.ime} onChange={promeniRegister} placeholder="Unesite ime" autoComplete="given-name" required disabled={ucitava} />
                </label>
                <label className="cf-auth__field">
                  <span>Prezime</span>
                  <input name="prezime" value={register.prezime} onChange={promeniRegister} placeholder="Unesite prezime" autoComplete="family-name" required disabled={ucitava} />
                </label>
              </div>
              <label className="cf-auth__field">
                <span>Korisničko ime</span>
                <input name="korisnicko_ime" value={register.korisnicko_ime} onChange={promeniRegister} placeholder="Izaberite korisničko ime" autoComplete="username" required disabled={ucitava} />
              </label>
              <label className="cf-auth__field">
                <span>E-mail adresa</span>
                <input type="email" name="email" value={register.email} onChange={promeniRegister} placeholder="ime@primer.com" autoComplete="email" required disabled={ucitava} />
              </label>
              <label className="cf-auth__field">
                <span>Lozinka</span>
                <input type="password" name="lozinka" value={register.lozinka} onChange={promeniRegister} placeholder="Najmanje 8 karaktera" autoComplete="new-password" minLength={8} required disabled={ucitava} />
              </label>
              <p className="cf-auth__hint">Za bezbednost naloga koristite lozinku od najmanje 8 karaktera.</p>
              <button className="cf-auth__submit" type="submit" disabled={ucitava}>
                {ucitava ? 'Kreiranje naloga...' : 'Kreiraj nalog'}
              </button>
              <p className="cf-auth__switch">Već imate nalog?{' '}
                <button type="button" onClick={() => promeniPrikaz('login')}>Prijavite se</button>
              </p>
            </form>
          ) : (
            <form onSubmit={prijaviSe} className="cf-auth__form">
              <label className="cf-auth__field">
                <span>Korisničko ime</span>
                <input name="korisnicko_ime" value={login.korisnicko_ime} onChange={promeniLogin} placeholder="Unesite korisničko ime" autoComplete="username" required disabled={ucitava} />
              </label>
              <label className="cf-auth__field">
                <span>Lozinka</span>
                <input type="password" name="lozinka" value={login.lozinka} onChange={promeniLogin} placeholder="Unesite lozinku" autoComplete="current-password" required disabled={ucitava} />
              </label>
              <button className="cf-auth__submit" type="submit" disabled={ucitava}>
                {ucitava ? 'Prijavljivanje...' : 'Prijavi se'}
              </button>
              <p className="cf-auth__switch">Nemate nalog?{' '}
                <button type="button" onClick={() => promeniPrikaz('register')}>Registrujte se</button>
              </p>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}
