import React, { useState, useEffect, useRef } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../../services/firebase';
import { useCart } from '../../context/CartContext';
import { obtenerTemaComercio } from '../../utils/temasComercio';

const CLAVE_MODO_OSCURO = 'valhalla_modo_oscuro';
const LOGO_POR_DEFECTO = '/StoreGladius.png';

const leerComercioGuardado = () => {
  try {
    return JSON.parse(localStorage.getItem('valhalla_comercio')) || {};
  } catch {
    return {};
  }
};

const leerModoOscuroGuardado = () => {
  try {
    const directo = localStorage.getItem(CLAVE_MODO_OSCURO);
    if (directo === 'dark' || directo === 'light') {
      return directo === 'dark';
    }
    return Boolean(leerComercioGuardado().modoOscuro);
  } catch {
    return false;
  }
};

const aplicarModoOscuroEnDom = (esOscuro, emitirEvento = true) => {
  const activo = Boolean(esOscuro);
  const root = document.documentElement;
  root.classList.toggle('dark', activo);
  root.dataset.themeMode = activo ? 'dark' : 'light';

  try {
    localStorage.setItem(CLAVE_MODO_OSCURO, activo ? 'dark' : 'light');
    const comercioActual = leerComercioGuardado();
    localStorage.setItem(
      'valhalla_comercio',
      JSON.stringify({ ...comercioActual, modoOscuro: activo })
    );
  } catch {
    // Ignorar errores de almacenamiento
  }

  if (emitirEvento) {
    window.dispatchEvent(
      new CustomEvent('valhalla:modo-oscuro-cambiado', {
        detail: { modoOscuro: activo }
      })
    );
  }
};

export const Navbar = ({ vistaAdmin, onLogout, colorTema }) => {
  const { totalItems } = useCart();
  const [modalCompartirOpen, setModalCompartirOpen] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [comercioSync, setComercioSync] = useState(() => leerComercioGuardado());
  const [modoOscuro, setModoOscuro] = useState(() => leerModoOscuroGuardado());
  const [errorLogo, setErrorLogo] = useState(false);
  const sincronizandoDesdeFueraRef = useRef(false);

  useEffect(() => {
    aplicarModoOscuroEnDom(modoOscuro, false);
  }, []);

  useEffect(() => {
    const sincronizarComercio = (evento) => {
      const actual = leerComercioGuardado();
      if (evento?.detail?.colorTema) {
        setComercioSync({ ...actual, colorTema: evento.detail.colorTema });
      } else {
        setComercioSync(actual);
      }
      setErrorLogo(false);
      if (typeof evento?.detail?.modoOscuro === 'boolean') {
        sincronizandoDesdeFueraRef.current = true;
        setModoOscuro(evento.detail.modoOscuro);
        aplicarModoOscuroEnDom(evento.detail.modoOscuro, false);
        setTimeout(() => {
          sincronizandoDesdeFueraRef.current = false;
        }, 0);
      }
    };

    const sincronizarModo = (evento) => {
      const siguiente =
        typeof evento?.detail?.modoOscuro === 'boolean'
          ? evento.detail.modoOscuro
          : leerModoOscuroGuardado();
      sincronizandoDesdeFueraRef.current = true;
      setModoOscuro(siguiente);
      aplicarModoOscuroEnDom(siguiente, false);
      setTimeout(() => {
        sincronizandoDesdeFueraRef.current = false;
      }, 0);
    };

    window.addEventListener('valhalla:tema-cambiado', sincronizarComercio);
    window.addEventListener('valhalla:comercio-actualizado', sincronizarComercio);
    window.addEventListener('valhalla:modo-oscuro-cambiado', sincronizarModo);
    window.addEventListener('storage', sincronizarComercio);
    return () => {
      window.removeEventListener('valhalla:tema-cambiado', sincronizarComercio);
      window.removeEventListener('valhalla:comercio-actualizado', sincronizarComercio);
      window.removeEventListener('valhalla:modo-oscuro-cambiado', sincronizarModo);
      window.removeEventListener('storage', sincronizarComercio);
    };
  }, []);

  // SAAS MULTI-TENANT: ID único del comercio desde localStorage
  const storeId =
    localStorage.getItem('valhalla_store_id') ||
    localStorage.getItem('valhallastore_id') ||
    '';

  const handleToggleModoOscuro = async () => {
    if (sincronizandoDesdeFueraRef.current) return;
    const siguiente = !modoOscuro;
    setModoOscuro(siguiente);
    aplicarModoOscuroEnDom(siguiente, true);

    const comercioIdDestino = storeId || auth.currentUser?.uid || '';
    if (vistaAdmin && comercioIdDestino && auth.currentUser) {
      try {
        await updateDoc(doc(db, 'comercios', comercioIdDestino), {
          modoOscuro: siguiente,
          actualizadoEn: serverTimestamp()
        });
      } catch (error) {
        console.error('No se pudo sincronizar modoOscuro en Firestore:', error);
      }
    }
  };

  const nombreComercio =
    comercioSync.name || comercioSync.nombreComercio || 'Tienda';
  const tema = obtenerTemaComercio(colorTema || comercioSync.colorTema || 'emerald');

  const logoPersonalizado = String(
    comercioSync.logoUrl || comercioSync.logo || ''
  ).trim();
  const usandoLogoPersonalizado = Boolean(logoPersonalizado && !errorLogo);
  const srcLogo = usandoLogoPersonalizado ? logoPersonalizado : LOGO_POR_DEFECTO;

  // Rutas de navegación para las pestañas superiores
  const rutaCatalogo = storeId ? `/store/${storeId}` : '/';
  const rutaArmado = storeId ? `/store/${storeId}/armado` : '/armado';
  const rutaConfiguracion = '/configuracion';

  // URL pública y única del catálogo de este comercio
  const baseUrl = window.location.origin;
  const currentUrl = storeId ? `${baseUrl}/store/${storeId}` : baseUrl;

  // Código QR único de alta resolución basado en la URL pública de la tienda
  const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=${encodeURIComponent(
    currentUrl
  )}`;

  const copiarEnlace = () => {
    navigator.clipboard.writeText(currentUrl);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2500);
  };

  const handleImprimir = () => {
    window.print();
  };

  const clasePestana = ({ isActive }) =>
    `px-2.5 sm:px-3 py-1.5 rounded-xl text-[10px] sm:text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 border ${
      isActive
        ? `${tema.botonPrimario} shadow-xs border-transparent`
        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white'
    }`;

  return (
    <>
      {/* ESTILOS DE IMPRESIÓN: compactos para salir en 1 sola hoja A4 */}
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #print-area-exclusive, #print-area-exclusive * {
            visibility: visible !important;
          }
          #print-area-exclusive {
            position: fixed !important;
            left: 50% !important;
            top: 50% !important;
            transform: translate(-50%, -50%) !important;
            width: 100% !important;
            max-width: 450px !important;
            margin: 0 !important;
            padding: 10px !important;
            background: white !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: center !important;
            align-items: center !important;
            box-shadow: none !important;
            border: none !important;
            z-index: 99999 !important;
          }
          .no-print {
            display: none !important;
          }
          @page {
            size: A4 portrait;
            margin: 0;
          }
        }
      `}</style>

      <header
        className={`bg-white/95 dark:bg-slate-900/95 backdrop-blur-md text-slate-900 dark:text-slate-100 sticky top-0 z-40 shadow-md border-b-2 ${tema.bordeDestacado} w-full max-w-full overflow-x-clip transition-colors duration-200`}
      >
        <div className="max-w-7xl mx-auto px-2.5 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2 min-w-0">
          {/* Logo cuadrado del comercio (con fallback al Gladiador de Valhalla) */}
          <Link to="/" className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
            <div
              className={`w-9 h-9 sm:w-11 sm:h-11 rounded-2xl border flex items-center justify-center overflow-hidden shrink-0 shadow-inner dark:bg-slate-800 dark:border-slate-700 ${tema.iconoSuave}`}
            >
              <img
                src={srcLogo}
                alt={`Logo de ${nombreComercio}`}
                className={`w-full h-full hover:scale-110 transition-transform duration-300 ${
                  usandoLogoPersonalizado ? 'object-cover' : 'object-contain'
                }`}
                onError={() => setErrorLogo(true)}
              />
            </div>
            <div className="min-w-0">
              <span
                className={`text-sm sm:text-lg md:text-xl font-black tracking-wider block leading-none whitespace-nowrap ${tema.textoAcento}`}
              >
                {usandoLogoPersonalizado ? nombreComercio : 'VALHALLA'}
              </span>
              <span className="hidden xs:block sm:block text-[9px] sm:text-xs font-bold tracking-widest text-slate-400 uppercase whitespace-nowrap">
                Store Digital
              </span>
            </div>
          </Link>

          {/* Pestañas superiores: Panel, Catálogo, Pedidos / Armado y Configuración */}
          <nav
            aria-label="Secciones de la tienda"
            className="hidden lg:flex items-center gap-1.5"
          >
            <NavLink to="/" end className={clasePestana}>
              <i className="bx bx-store text-sm"></i>
              Panel
            </NavLink>
            <NavLink to={rutaCatalogo} className={clasePestana}>
              <i className="bx bx-grid-alt text-sm"></i>
              Catálogo
            </NavLink>
            <NavLink to={rutaArmado} className={clasePestana}>
              <i className="bx bx-package text-sm"></i>
              Pedidos
            </NavLink>
            <NavLink to={rutaConfiguracion} className={clasePestana}>
              <i className="bx bx-cog text-sm"></i>
              Configuración
            </NavLink>
          </nav>

          {/* Acciones de Tema Oscuro, Compartir, Carrito y Sesión */}
          <div className="flex items-center gap-1 sm:gap-2 md:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleModoOscuro}
              title={modoOscuro ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
              aria-label="Alternar tema oscuro"
              className="bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-100 border border-slate-200 dark:border-slate-700 px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[10px] sm:text-xs font-black uppercase tracking-wider flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <i
                className={`bx ${
                  modoOscuro ? 'bx-sun text-amber-400' : 'bx-moon'
                } text-sm sm:text-base`}
              ></i>
              <span className="hidden md:inline">{modoOscuro ? 'Claro' : 'Oscuro'}</span>
            </button>

            <button
              type="button"
              onClick={() => setModalCompartirOpen(true)}
              className={`border px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[10px] sm:text-xs font-black uppercase tracking-wider flex items-center gap-1 transition-all shadow-xs cursor-pointer whitespace-nowrap shrink-0 ${tema.botonContornoSuave}`}
              title="Compartir Catálogo (QR y Enlace)"
            >
              <i className="bx bx-qr text-sm sm:text-base"></i>
              <span className="hidden sm:inline">Compartir</span>
            </button>

            {!vistaAdmin && (
              <div className="bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 sm:px-3 py-1.5 rounded-xl flex items-center gap-1 whitespace-nowrap shrink-0">
                <i className={`bx bx-cart text-base sm:text-xl ${tema.loaderTexto}`}></i>
                <span className="text-[10px] sm:text-xs font-black text-slate-800 dark:text-slate-100">
                  {totalItems} <span className="hidden sm:inline">ítems</span>
                </span>
              </div>
            )}

            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[10px] sm:text-xs font-bold uppercase tracking-wider flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
                title="Cerrar Sesión"
              >
                <i className="bx bx-log-out text-sm sm:text-base"></i>
                <span className="hidden md:inline">Salir</span>
              </button>
            )}
          </div>
        </div>

        {/* Barra de pestañas secundaria para mobile / tablet */}
        <div className="flex lg:hidden items-center gap-1.5 px-2.5 sm:px-4 pb-2 overflow-x-auto no-print">
          <NavLink to="/" end className={clasePestana}>
            <i className="bx bx-store text-sm"></i>
            Panel
          </NavLink>
          <NavLink to={rutaCatalogo} className={clasePestana}>
            <i className="bx bx-grid-alt text-sm"></i>
            Catálogo
          </NavLink>
          <NavLink to={rutaArmado} className={clasePestana}>
            <i className="bx bx-package text-sm"></i>
            Pedidos
          </NavLink>
          <NavLink to={rutaConfiguracion} className={clasePestana}>
            <i className="bx bx-cog text-sm"></i>
            Configuración
          </NavLink>
        </div>
      </header>

      {/* MODAL FOLLETO PROFESIONAL */}
      {modalCompartirOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 transition-all duration-300 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-2xl sm:max-w-4xl w-full p-5 sm:p-8 shadow-2xl border border-slate-100 dark:border-slate-800 relative my-auto">
            <button
              type="button"
              onClick={() => setModalCompartirOpen(false)}
              className="no-print absolute top-5 right-5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 w-10 h-10 rounded-full flex items-center justify-center font-bold text-lg transition-colors cursor-pointer z-20 shadow-xs"
            >
              ✕
            </button>

            <div className="no-print text-center mb-4 sm:mb-5">
              <span
                className={`text-[10px] sm:text-xs font-black tracking-widest uppercase px-3.5 py-1 rounded-full border inline-block mb-1.5 shadow-2xs ${tema.badgeSuave}`}
              >
                Folleto Multicomercio ({nombreComercio})
              </span>
              <h3 className="text-xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
                Compartí tu Catálogo
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                Código QR único e irrepetible para que tus clientes accedan directo a tus productos sin registros.
              </p>
            </div>

            <div
              id="print-area-exclusive"
              className={`bg-linear-to-b from-slate-50 to-white border-2 ${tema.cajaPrecio} rounded-3xl p-6 sm:p-10 flex flex-col items-center justify-center relative shadow-inner`}
            >
              <div className="hidden print:block text-center mb-2">
                <h1 className="text-2xl font-black text-slate-900 uppercase tracking-wider">
                  {nombreComercio}
                </h1>
                <p
                  className={`text-xs font-bold tracking-widest uppercase ${tema.loaderTexto}`}
                >
                  Escaneá para ver el Catálogo Digital
                </p>
              </div>

              <div className="relative w-full max-w-70 sm:max-w-100 aspect-square flex items-center justify-center my-1">
                <img
                  src="/GladiusQR.png"
                  alt="Gladiador Presentando QR"
                  className="w-full h-full object-contain drop-shadow-2xl"
                  onError={(e) => {
                    e.target.src = LOGO_POR_DEFECTO;
                  }}
                />

                <div
                  className={`absolute top-[38%] left-[16%] w-[38%] h-[38%] bg-white p-1.5 sm:p-2 rounded-2xl shadow-2xl border-2 ${tema.bordeDestacado} flex items-center justify-center`}
                >
                  <img
                    src={qrCodeUrl}
                    alt="QR Único del Comercio"
                    className="w-full h-full object-contain rounded-xl bg-white"
                  />
                </div>
              </div>

              <span
                className={`text-[11px] sm:text-sm font-bold bg-white px-4 py-1.5 rounded-full border shadow-xs mt-3 ${tema.badgeSuave}`}
              >
                Escaneá con cualquier celular
              </span>
            </div>

            <div className="space-y-3 mt-4 sm:mt-5">
              <div className="bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 text-xs sm:text-sm text-slate-700 dark:text-slate-200 font-mono truncate select-all text-center shadow-inner font-bold">
                {currentUrl}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 no-print">
                <button
                  type="button"
                  onClick={copiarEnlace}
                  className={`w-full font-black py-3.5 rounded-2xl text-xs sm:text-sm uppercase tracking-wider shadow-xl flex items-center justify-center gap-2 transition-transform active:scale-95 cursor-pointer ${tema.botonPrimario}`}
                >
                  <i className={`bx ${copiado ? 'bx-check text-lg' : 'bx-copy text-lg'}`}></i>
                  {copiado ? '¡Enlace Copiado!' : 'Copiar Enlace'}
                </button>

                <button
                  type="button"
                  onClick={handleImprimir}
                  className={`w-full bg-slate-900 hover:bg-slate-800 border border-slate-700 font-black py-3.5 rounded-2xl text-xs sm:text-sm uppercase tracking-wider shadow-xl flex items-center justify-center gap-2 transition-transform active:scale-95 cursor-pointer ${tema.subtituloBanner}`}
                >
                  <i className="bx bx-printer text-lg"></i>
                  Imprimir Folleto QR
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
