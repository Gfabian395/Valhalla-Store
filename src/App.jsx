import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { signOut, onAuthStateChanged } from 'firebase/auth';
import { CartProvider } from './context/CartContext';
import { MainLayout } from './layouts/MainLayout';
import { Home } from './pages/Home';
import { CatalogoPublico } from './pages/CatalogoPublico'; // Vista pública para clientes del QR
import { Demo } from './pages/Demo';
import Armado from './pages/Armado'; // Dashboard unificado de armado y mostrador
import Configuracion from './pages/Configuracion'; // Ajustes, tema, suscripción y datos del comercio
import { auth } from './services/firebase';
import { obtenerTemaComercio } from './utils/temasComercio';

const leerColorTemaGuardado = () => {
  try {
    const comercioGuardado = JSON.parse(localStorage.getItem('valhalla_comercio')) || {};
    return comercioGuardado.colorTema || 'emerald';
  } catch {
    return 'emerald';
  }
};

function RutaProtegidaOperativa({ user, children }) {
  if (!user) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function VistaOperativaStore({ Component, storeIdFallback, colorTema }) {
  const { storeId } = useParams();
  const storeIdResuelto = storeId || storeIdFallback || '';
  return <Component storeId={storeIdResuelto} colorTema={colorTema} />;
}

function RedirigirSucursalAArmado() {
  const { storeId } = useParams();
  return <Navigate to={storeId ? `/store/${storeId}/armado` : '/armado'} replace />;
}

function App() {
  const [vistaAdmin, setVistaAdmin] = useState(true);
  const [user, setUser] = useState(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [colorTemaActivo, setColorTemaActivo] = useState(() => leerColorTemaGuardado());

  // Escuchar autenticación para identificar el comercio activo
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setLoadingAuth(false);
    });
    return () => unsubscribe();
  }, []);

  // Mantener sincronizado el tema selectivo del comercio en toda la app
  useEffect(() => {
    const sincronizarTema = (evento) => {
      setColorTemaActivo(evento?.detail?.colorTema || leerColorTemaGuardado());
    };

    window.addEventListener('valhalla:tema-cambiado', sincronizarTema);
    window.addEventListener('valhalla:comercio-actualizado', sincronizarTema);
    window.addEventListener('storage', sincronizarTema);
    return () => {
      window.removeEventListener('valhalla:tema-cambiado', sincronizarTema);
      window.removeEventListener('valhalla:comercio-actualizado', sincronizarTema);
      window.removeEventListener('storage', sincronizarTema);
    };
  }, []);

  const handleLogout = async () => {
    try {
      await signOut(auth);
      localStorage.removeItem('valhalla_store_id');
      localStorage.removeItem('valhallastore_id');
      localStorage.removeItem('valhalla_comercio');
      setUser(null);
      setColorTemaActivo('emerald');
      window.dispatchEvent(
        new CustomEvent('valhalla:tema-cambiado', { detail: { colorTema: 'emerald' } })
      );
    } catch (error) {
      console.error('Error al cerrar sesión:', error);
    }
  };

  const temaInicial = obtenerTemaComercio(colorTemaActivo);
  const storeIdActivo = user ? user.uid : '';

  if (loadingAuth) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3 text-slate-600 font-mono text-xs">
        <div
          className={`w-8 h-8 border-2 border-slate-200 border-t-current rounded-full animate-spin ${temaInicial.loaderTexto}`}
        />
        <span>Cargando Valhalla Store...</span>
      </div>
    );
  }

  return (
    <CartProvider>
      <Router>
        <Routes>
          {/* Vista pública exclusiva para los clientes del QR */}
          <Route path="/store/:storeId" element={<CatalogoPublico />} />

          {/* Demo temporal (1 hora, sin Firebase ni inicio de sesión) */}
          <Route path="/demo" element={<Demo />} />

          {/* Rutas administrativas y operativas del comerciante (envueltas en MainLayout) */}
          <Route
            path="/*"
            element={
              <MainLayout
                vistaAdmin={vistaAdmin}
                setVistaAdmin={setVistaAdmin}
                onLogout={handleLogout}
                colorTema={colorTemaActivo}
              >
                <Routes>
                  <Route
                    path="/"
                    element={
                      <Home
                        vistaAdmin={vistaAdmin}
                        storeId={storeIdActivo}
                        colorTema={colorTemaActivo}
                      />
                    }
                  />
                  <Route
                    path="/store/:storeId/armado"
                    element={
                      <RutaProtegidaOperativa user={user}>
                        <VistaOperativaStore
                          Component={Armado}
                          storeIdFallback={storeIdActivo}
                          colorTema={colorTemaActivo}
                        />
                      </RutaProtegidaOperativa>
                    }
                  />
                  <Route
                    path="/armado"
                    element={
                      <RutaProtegidaOperativa user={user}>
                        <Armado
                          storeId={storeIdActivo}
                          colorTema={colorTemaActivo}
                        />
                      </RutaProtegidaOperativa>
                    }
                  />
                  {/* Redirecciones de compatibilidad para rutas obsoletas de Sucursal */}
                  <Route
                    path="/store/:storeId/sucursal"
                    element={<RedirigirSucursalAArmado />}
                  />
                  <Route
                    path="/sucursal"
                    element={<Navigate to="/armado" replace />}
                  />
                  <Route
                    path="/configuracion"
                    element={
                      <RutaProtegidaOperativa user={user}>
                        <Configuracion
                          storeId={storeIdActivo}
                          colorTema={colorTemaActivo}
                        />
                      </RutaProtegidaOperativa>
                    }
                  />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </MainLayout>
            }
          />
        </Routes>
      </Router>
    </CartProvider>
  );
}

export default App;
