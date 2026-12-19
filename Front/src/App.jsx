import { useState } from 'react';
import AuthPage from './components/AuthPage';
import ReportPage from './components/ReportPage';
import MyReports from './components/MyReports';
import IncomingReports from './components/IncomingReports';

function App() {
  const [prijavljen, setPrijavljen] = useState(null);
  const [lista, setLista] = useState(false);
  const parametri = new URLSearchParams(window.location.search);
  const pregledListe = import.meta.env.DEV && parametri.has('us04');
  const gradjanin = prijavljen?.korisnik?.uloga === 'GRADJANIN';
  const pregled = import.meta.env.DEV && parametri.has('us02');

  if (import.meta.env.DEV && parametri.has('us08')) {
    return <IncomingReports pregled scenario={parametri.get('stanje')}
      nazad={() => window.location.replace(window.location.pathname)} />;
  }

  if (['SLUZBENIK', 'ADMIN'].includes(prijavljen?.korisnik?.uloga)) {
    return <IncomingReports sesija={prijavljen} nazad={() => setPrijavljen(null)} />;
  }

  if (pregledListe) {
    return <MyReports pregled scenario={parametri.get('stanje')} nova={() => window.location.assign('?us02')} />;
  }

  if (prijavljen || pregled) {
    return (
      <>
        {lista && gradjanin && (
          <MyReports sesija={prijavljen} nova={() => setLista(false)} />
        )}
        <div hidden={lista}>
          <ReportPage
            sesija={prijavljen}
            pregled={pregled}
            mojePrijave={gradjanin ? () => setLista(true) : undefined}
            naPrijavu={() => {
              if (pregled) window.location.replace(window.location.pathname);
              else setPrijavljen(null);
            }}
          />
        </div>
      </>
    );
  }

  return (
    <AuthPage
      onLogin={(podaci) => {
        setPrijavljen(podaci);
      }}
    />
  );
}

export default App;
