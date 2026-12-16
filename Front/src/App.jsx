
import { useState } from 'react';
import AuthPage from './components/AuthPage';

function App() {
  const [prijavljen, setPrijavljen] = useState(null);

  if (prijavljen) {
    return (
      <div style={{ padding: '40px' }}>
        <h1>Dobro došli u CityFix!</h1>
        <p>Uspešno ste se prijavili.</p>

        <button onClick={() => setPrijavljen(null)}>
          Nazad na prijavu
        </button>
      </div>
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
