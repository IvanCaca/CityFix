import { useState } from 'react';
import AuthPage from './components/AuthPage';
import ReportPage from './components/ReportPage';
import MyReports from './components/MyReports';

function App() {
  const [prijavljen, setPrijavljen] = useState(null);
  const [lista, setLista] = useState(false);
  const parametri = new URLSearchParams(window.location.search);
  const pregledListe = import.meta.env.DEV && parametri.has('us04');
  const gradjanin = prijavljen?.korisnik?.uloga === 'GRADJANIN';
  const pregled = import.meta.env.DEV && parametri.has('us02');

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
