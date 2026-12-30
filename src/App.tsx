import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { BarberDashboard } from './components/BarberDashboard';
import { CustomerView } from './components/CustomerView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { auth, testConnection } from './lib/firebase';

function isBarberHash(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hash.startsWith('#/barber');
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [route, setRoute] = useState<'customer' | 'barber'>(() =>
    isBarberHash() ? 'barber' : 'customer'
  );

  useEffect(() => {
    testConnection();
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(isBarberHash() ? 'barber' : 'customer');
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigateToCustomer = () => {
    window.location.hash = '#/';
    setRoute('customer');
  };

  return (
    <ErrorBoundary>
      {route === 'barber' ? (
        <BarberDashboard
          authReady={authReady}
          user={user}
          onNavigateCustomer={navigateToCustomer}
        />
      ) : (
        <CustomerView authReady={authReady} user={user} />
      )}
    </ErrorBoundary>
  );
}
