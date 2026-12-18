
import { useState } from 'react';
import AuthPage from './components/AuthPage';
import ReportPage from './components/ReportPage';

function App() {
  const [prijavljen, setPrijavljen] = useState(null);

  const pregled = import.meta.env.DEV && new URLSearchParams(window.location.search).has('us02');

  if (prijavljen || pregled) {
    return (
      <ReportPage
        pregled={pregled}
        naPrijavu={() => {
          if (pregled) window.location.replace(window.location.pathname);
          else setPrijavljen(null);
        }}
      />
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
