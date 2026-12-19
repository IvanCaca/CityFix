import { useState } from 'react';
import './AuthPage.css';
import './AuthPage-password.css';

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
  const [vidljivaLozinkaRegistracija, setVidljivaLozinkaRegistracija] = useState(false);
  const [vidljivaLozinkaPrijava, setVidljivaLozinkaPrijava] = useState(false);
  const [login, setLogin] = useState({ korisnicko_ime: '', lozinka: '' });
  const [register, setRegister] = useState({
    ime: '', prezime: '', korisnicko_ime: '', email: '', lozinka: '',
  });

  function promeniPrikaz(sledeci) {
    setView(sledeci);
    setVidljivaLozinkaRegistracija(false);
    setVidljivaLozinkaPrijava(false);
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

    const tipOdgovora = odgovor.headers.get('content-type') || '';
    const jesteJson = tipOdgovora.includes('application/json');
    const rezultat = jesteJson ? await odgovor.json().catch(() => null) : null;

    if (!odgovor.ok) {
      const osnovnaGreska = rezultat?.poruka || rezultat?.greska || rezultat?.message;
      const greskePolja = rezultat?.polja && typeof rezultat.polja === 'object'
        ? Object.entries(rezultat.polja).map(([polje, razlog]) => `${polje}: ${razlog}`).join(' | ')
        : '';

      if (osnovnaGreska || greskePolja) {
        throw new Error([osnovnaGreska, greskePolja].filter(Boolean).join(' — '));
      }
      if (odgovor.status === 404) {
        throw new Error('API ruta nije pronađena (404). Proveri da li je backend pokrenut i Vite proxy podešen.');
      }
      throw new Error(`Server je vratio grešku ${odgovor.status}. Proveri backend i Network karticu u pregledaču.`);
    }

    // Bezbednosna provera: Vite bez proxy-ja može da vrati svoju HTML stranicu,
    // ponekad čak sa statusom 200. To NE sme da se prikaže kao uspešna registracija.
    if (!jesteJson || !rezultat || typeof rezultat !== 'object') {
      throw new Error('Nije dobijen JSON odgovor od API-ja. Verovatno backend nije povezan sa frontendom (proveri Vite proxy i port 3001).');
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
      korisnickoIme: register.korisnicko_ime,
      email: register.email.trim(),
      lozinka: register.lozinka,
    };

    if (/[^a-zA-Z0-9._-]/.test(podaci.korisnickoIme)) {
      setGreska('Za korisničko ime koristi samo slova A–Z i a–z, cifre 0–9, tačku (.), donju crtu (_) i crticu (-). Razmaci i slova č, ć, š, ž i đ nisu dozvoljeni.');
      return;
    }
    if (podaci.korisnickoIme.length < 3 || podaci.korisnickoIme.length > 30) {
      setGreska('Korisničko ime mora da ima od 3 do 30 karaktera.');
      return;
    }
    if (Object.values(podaci).some((v) => !v)) {
      setGreska('Popuni sva obavezna polja.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(podaci.email)) {
      setGreska('Unesi ispravnu e-mail adresu.');
      return;
    }
    if (!podaci.lozinka.trim()) {
      setGreska('Lozinka ne može da sadrži samo razmake.');
      return;
    }
    if (podaci.lozinka.length < 8 || podaci.lozinka.length > 64) {
      setGreska('Lozinka mora da ima od 8 do 64 karaktera.');
      return;
    }

    setUcitava(true);
    try {
      await posaljiZahtev('/api/auth/registracija', podaci);
      setLogin({ korisnicko_ime: podaci.korisnickoIme, lozinka: '' });
      setRegister({ ime: '', prezime: '', korisnicko_ime: '', email: '', lozinka: '' });
      promeniPrikaz('login');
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
      korisnickoIme: login.korisnicko_ime.trim(),
      lozinka: login.lozinka,
    };
    if (!podaci.korisnickoIme || !podaci.lozinka) {
      setGreska('Unesi korisničko ime i lozinku.');
      return;
    }

    setUcitava(true);
    try {
      const rezultat = await posaljiZahtev('/api/auth/prijava', podaci);
      setLogin((prev) => ({ ...prev, lozinka: '' }));
      if (onLogin) onLogin(rezultat, podaci.korisnickoIme);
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
                  <input maxLength={50} name="ime" value={register.ime} onChange={promeniRegister} placeholder="Unesite ime" autoComplete="given-name" required disabled={ucitava} />
                </label>
                <label className="cf-auth__field">
                  <span>Prezime</span>
                  <input maxLength={50} name="prezime" value={register.prezime} onChange={promeniRegister} placeholder="Unesite prezime" autoComplete="family-name" required disabled={ucitava} />
                </label>
              </div>
              <label className="cf-auth__field">
                <span>Korisničko ime</span>
                <input minLength={3} maxLength={30} name="korisnicko_ime" value={register.korisnicko_ime} onChange={promeniRegister} placeholder="Izaberite korisničko ime" autoComplete="username" required disabled={ucitava} />
              </label>
              <label className="cf-auth__field">
                <span>E-mail adresa</span>
                <input type="email" maxLength={254} name="email" value={register.email} onChange={promeniRegister} placeholder="ime@primer.com" autoComplete="email" required disabled={ucitava} />
              </label>
              <div className="cf-auth__field">
                <label htmlFor="cf-register-password">Lozinka</label>
                <div className="cf-auth__password-wrap">
                  <input id="cf-register-password" type={vidljivaLozinkaRegistracija ? 'text' : 'password'} maxLength={64} name="lozinka" value={register.lozinka} onChange={promeniRegister} placeholder="Najmanje 8 karaktera" autoComplete="new-password" minLength={8} required disabled={ucitava} />
                  <button type="button" className="cf-auth__password-toggle"
                    aria-label={vidljivaLozinkaRegistracija ? 'Sakrij lozinku' : 'Prikaži lozinku'}
                    aria-pressed={vidljivaLozinkaRegistracija}
                    title={vidljivaLozinkaRegistracija ? 'Sakrij lozinku' : 'Prikaži lozinku'}
                    onClick={() => setVidljivaLozinkaRegistracija((prethodno) => !prethodno)} disabled={ucitava}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z" />
                      <circle cx="12" cy="12" r="3" />
                      {vidljivaLozinkaRegistracija && <path d="M3 3l18 18" />}
                    </svg>
                  </button>
                </div>
              </div>
              <p className="cf-auth__hint">Za bezbednost naloga koristite lozinku od 8 do 64 karaktera.</p>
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
                <input maxLength={30} name="korisnicko_ime" value={login.korisnicko_ime} onChange={promeniLogin} placeholder="Unesite korisničko ime" autoComplete="username" required disabled={ucitava} />
              </label>
              <div className="cf-auth__field">
                <label htmlFor="cf-login-password">Lozinka</label>
                <div className="cf-auth__password-wrap">
                  <input id="cf-login-password" type={vidljivaLozinkaPrijava ? 'text' : 'password'} maxLength={64} name="lozinka" value={login.lozinka} onChange={promeniLogin} placeholder="Unesite lozinku" autoComplete="current-password" required disabled={ucitava} />
                  <button type="button" className="cf-auth__password-toggle"
                    aria-label={vidljivaLozinkaPrijava ? 'Sakrij lozinku' : 'Prikaži lozinku'}
                    aria-pressed={vidljivaLozinkaPrijava}
                    title={vidljivaLozinkaPrijava ? 'Sakrij lozinku' : 'Prikaži lozinku'}
                    onClick={() => setVidljivaLozinkaPrijava((prethodno) => !prethodno)} disabled={ucitava}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z" />
                      <circle cx="12" cy="12" r="3" />
                      {vidljivaLozinkaPrijava && <path d="M3 3l18 18" />}
                    </svg>
                  </button>
                </div>
              </div>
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
