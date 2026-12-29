import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { db } from '../services/firebase';
import { collection, getDocs, doc, onSnapshot } from 'firebase/firestore';
import { ProductCard } from '../components/store/ProductCard';
import { CategoryNav } from '../components/store/CategoryNav';
import { CartDrawer } from '../components/store/CartDrawer';
import { CheckoutModal } from '../components/modals/CheckoutModal';
import { useCart } from '../context/CartContext';
import { obtenerTemaComercio } from '../utils/temasComercio';

const BANNER_POR_DEFECTO = '/StoreGladius.png';
const LOGO_POR_DEFECTO = '/StoreGladius.png';
const PREFIJO_MODO_CLIENTE = 'valhalla_modo_oscuro_cliente_';
const MAX_IMAGENES_PRODUCTO = 3;

const leerPreferenciaCliente = (storeId) => {
  if (!storeId) return null;
  try {
    const guardado = localStorage.getItem(`${PREFIJO_MODO_CLIENTE}${storeId}`);
    if (guardado === 'dark') return true;
    if (guardado === 'light') return false;
    return null;
  } catch {
    return null;
  }
};

const guardarPreferenciaCliente = (storeId, activo) => {
  if (!storeId) return;
  try {
    localStorage.setItem(
      `${PREFIJO_MODO_CLIENTE}${storeId}`,
      activo ? 'dark' : 'light'
    );
  } catch {
    // Ignorar errores de almacenamiento local
  }
};

const obtenerImagenesProducto = (product) => {
  if (!product) return [];
  const lista = Array.isArray(product.imagenes)
    ? product.imagenes.filter(Boolean)
    : product.imagen
    ? [product.imagen]
    : [];
  return lista.slice(0, MAX_IMAGENES_PRODUCTO);
};

const esProductoOutlet = (product) =>
  product.tipoPromo === 'outlet' ||
  product.enOutlet === true ||
  String(product.etiqueta || '').trim().toLowerCase() === 'outlet';

const esProductoRelampagoMarcado = (product) =>
  product.tipoPromo === 'relampago_contado' ||
  product.enRelampago === true ||
  product.soloContado === true ||
  String(product.etiqueta || '').toLowerCase().includes('relampago') ||
  String(product.etiqueta || '').toLowerCase().includes('relámpago');

const coincideConBusqueda = (product, termino) => {
  const q = String(termino || '').trim().toLowerCase();
  if (!q) return true;

  const textosFicha = Array.isArray(product.fichaTecnica)
    ? product.fichaTecnica.map((item) => `${item?.clave || ''} ${item?.valor || ''}`).join(' ')
    : product.fichaTecnica && typeof product.fichaTecnica === 'object'
    ? Object.entries(product.fichaTecnica)
        .map(([k, v]) => `${k} ${v}`)
        .join(' ')
    : '';

  const campos = [
    product.nombre,
    product.categoria,
    product.descripcion,
    product.etiqueta,
    product.tipoPromo,
    product.disponibilidad,
    product.demoraPedido,
    textosFicha,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return campos.includes(q);
};

const formatearRestante = (msRestantes) => {
  const totalSeg = Math.max(0, Math.floor(msRestantes / 1000));
  const horas = Math.floor(totalSeg / 3600);
  const minutos = Math.floor((totalSeg % 3600) / 60);
  const segundos = totalSeg % 60;
  return `${String(horas).padStart(2, '0')}:${String(minutos).padStart(2, '0')}:${String(
    segundos
  ).padStart(2, '0')}`;
};

export const CatalogoPublico = () => {
  const { storeId } = useParams();
  const { totalItems } = useCart();

  const [comercio, setComercio] = useState(null);
  const [productos, setProductos] = useState([]);
  const [categorias, setCategorias] = useState(['Todos']);
  const [loading, setLoading] = useState(true);
  const [filtroCat, setFiltroCat] = useState('Todos');
  const [busqueda, setBusqueda] = useState('');
  const [ahoraMs, setAhoraMs] = useState(() => Date.now());
  const [errorTienda, setErrorTienda] = useState(false);
  const [bannerError, setBannerError] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [modoOscuroVista, setModoOscuroVista] = useState(
    () => leerPreferenciaCliente(storeId) ?? false
  );

  const [carruselProducto, setCarruselProducto] = useState(null);
  const [carruselIdx, setCarruselIdx] = useState(0);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => {
      setAhoraMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Aplicar el tema elegido en el DOM de la tienda pública
  useEffect(() => {
    const activo = Boolean(modoOscuroVista);
    document.documentElement.classList.toggle('dark', activo);
    document.documentElement.dataset.themeMode = activo ? 'dark' : 'light';
  }, [modoOscuroVista]);

  useEffect(() => {
    let cancelado = false;

    if (!storeId) {
      setErrorTienda(true);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    setErrorTienda(false);
    setBannerError(false);
    setLogoError(false);
    setFiltroCat('Todos');
    setBusqueda('');

    const prefInicial = leerPreferenciaCliente(storeId);
    if (prefInicial !== null) {
      setModoOscuroVista(prefInicial);
    }

    const cargarCategoriasYProductos = async () => {
      try {
        const catSnapshot = await getDocs(collection(db, 'comercios', storeId, 'categorias'));
        if (cancelado) return;

        const listaCatsDocs = catSnapshot.docs
          .map((item) => ({ id: item.id, nombre: item.data().nombre }))
          .filter((c) => Boolean(c.nombre));

        setCategorias(['Todos', ...listaCatsDocs.map((c) => c.nombre)]);

        const productosPorCategoria = await Promise.all(
          listaCatsDocs.map(async (cat) => {
            const prodSnap = await getDocs(
              collection(db, 'comercios', storeId, 'categorias', cat.id, 'productos')
            );
            return prodSnap.docs.map((item) => ({
              id: item.id,
              categoriaId: cat.id,
              categoria: item.data().categoria || cat.nombre,
              ...item.data(),
            }));
          })
        );

        if (!cancelado) {
          setProductos(productosPorCategoria.flat());
        }
      } catch (error) {
        console.error('Error al cargar categorías/productos de la tienda:', error);
      }
    };

    cargarCategoriasYProductos();

    const comercioDocRef = doc(db, 'comercios', storeId);
    const unsubComercio = onSnapshot(
      comercioDocRef,
      (comercioSnap) => {
        if (cancelado) return;
        if (!comercioSnap.exists()) {
          setErrorTienda(true);
          setLoading(false);
          return;
        }

        const dataComercio = { id: comercioSnap.id, ...comercioSnap.data() };
        setComercio(dataComercio);
        setLogoError(false);
        setBannerError(false);
        setErrorTienda(false);
        setLoading(false);

        // Si el visitante no eligió un tema manualmente, respetar el configurado por el comercio
        const preferenciaVisitante = leerPreferenciaCliente(storeId);
        if (preferenciaVisitante === null && typeof dataComercio.modoOscuro === 'boolean') {
          setModoOscuroVista(dataComercio.modoOscuro);
        }

        try {
          const actual = JSON.parse(localStorage.getItem('valhalla_comercio')) || {};
          localStorage.setItem(
            'valhalla_comercio',
            JSON.stringify({
              ...actual,
              id: dataComercio.id,
              colorTema: dataComercio.colorTema || actual.colorTema || 'emerald',
              logoUrl: dataComercio.logoUrl || dataComercio.logo || actual.logoUrl || '',
              aliasTransferencia:
                dataComercio.aliasTransferencia ??
                dataComercio.alias ??
                dataComercio.aliasComercio ??
                actual.aliasTransferencia ??
                '',
            })
          );
        } catch {
          // Ignorar errores de almacenamiento local
        }
      },
      (error) => {
        if (cancelado) return;
        console.error('Error al escuchar la tienda pública:', error);
        setErrorTienda(true);
        setLoading(false);
      }
    );

    return () => {
      cancelado = true;
      unsubComercio();
    };
  }, [storeId]);

  const handleToggleModoCliente = () => {
    const siguiente = !modoOscuroVista;
    setModoOscuroVista(siguiente);
    guardarPreferenciaCliente(storeId, siguiente);
  };

  const tema = obtenerTemaComercio(comercio?.colorTema || 'emerald');

  const relampagoExpiraEn = comercio?.relampagoExpiraEn || null;
  const relampagoActivo = Boolean(relampagoExpiraEn && Number(relampagoExpiraEn) > ahoraMs);
  const tiempoRestanteRelampago = relampagoActivo
    ? formatearRestante(Number(relampagoExpiraEn) - ahoraMs)
    : '00:00:00';

  const handleAbrirCarrusel = (product, indiceInicial = 0) => {
    const imgs = obtenerImagenesProducto(product);
    if (imgs.length === 0) return;
    const idxValido = indiceInicial >= 0 && indiceInicial < imgs.length ? indiceInicial : 0;
    setCarruselProducto(product);
    setCarruselIdx(idxValido);
  };

  const handleCerrarCarrusel = () => {
    setCarruselProducto(null);
    setCarruselIdx(0);
  };

  const handleCarruselAnterior = () => {
    if (!carruselProducto) return;
    const imgs = obtenerImagenesProducto(carruselProducto);
    if (imgs.length <= 1) return;
    setCarruselIdx((prev) => (prev - 1 + imgs.length) % imgs.length);
  };

  const handleCarruselSiguiente = () => {
    if (!carruselProducto) return;
    const imgs = obtenerImagenesProducto(carruselProducto);
    if (imgs.length <= 1) return;
    setCarruselIdx((prev) => (prev + 1) % imgs.length);
  };

  const baseFiltrada = productos.filter((p) => {
    const pasaCategoria =
      filtroCat === 'Todos' ||
      p.categoria?.trim().toLowerCase() === filtroCat.trim().toLowerCase();
    const pasaBusqueda = coincideConBusqueda(p, busqueda);
    return pasaCategoria && pasaBusqueda;
  });

  const productosRelampago = relampagoActivo
    ? baseFiltrada.filter((p) => esProductoRelampagoMarcado(p))
    : [];
  const productosOutlet = baseFiltrada.filter((p) => esProductoOutlet(p));
  const productosCatalogo = baseFiltrada;

  const urlBannerComercio = (comercio?.bannerUrl || comercio?.banner || '').trim();
  const bannerSrc = !bannerError && urlBannerComercio ? urlBannerComercio : BANNER_POR_DEFECTO;

  const urlLogoComercio = String(comercio?.logoUrl || comercio?.logo || '').trim();
  const usandoLogoPersonalizado = Boolean(urlLogoComercio && !logoError);
  const logoSrc = usandoLogoPersonalizado ? urlLogoComercio : LOGO_POR_DEFECTO;

  const nombreTienda =
    comercio?.name || comercio?.nombreComercio || comercio?.nombre || 'Tienda Digital';
  const aliasComercio = String(
    comercio?.aliasTransferencia ||
      comercio?.alias ||
      comercio?.aliasComercio ||
      comercio?.datosBancarios?.alias ||
      ''
  ).trim();

  const imagenesCarruselActual = obtenerImagenesProducto(carruselProducto);
  const slidesCarrusel =
    imagenesCarruselActual.length > 0 ? imagenesCarruselActual : [BANNER_POR_DEFECTO];

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <p className={`font-bold text-xs uppercase tracking-widest animate-pulse ${tema.loaderTexto}`}>
          Cargando Catálogo Digital...
        </p>
      </div>
    );
  }

  if (errorTienda) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-4 text-center">
        <div className="w-16 h-16 bg-rose-100 text-rose-600 rounded-3xl flex items-center justify-center mb-3 shadow-sm">
          <i className="bx bx-store-alt text-3xl"></i>
        </div>
        <h2 className="text-xl font-black text-slate-900 dark:text-white mb-1">
          Comercio no encontrado
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-6">
          El enlace al catálogo que intentaste abrir no existe o la tienda no está disponible.
        </p>
        <Link
          to="/"
          className={`font-black px-6 py-3 rounded-2xl text-xs uppercase tracking-wider shadow-lg ${tema.botonPrimario}`}
        >
          Ir a Valhalla Store 🚀
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-28 transition-colors duration-200">
      <header
        className={`bg-white/95 dark:bg-slate-900/95 backdrop-blur-md sticky top-0 z-40 shadow-xs border-b-2 ${tema.bordeDestacado}`}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-4 py-3 flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div
              className={`w-10 h-10 sm:w-11 sm:h-11 rounded-2xl border flex items-center justify-center overflow-hidden shrink-0 shadow-inner dark:bg-slate-800 dark:border-slate-700 ${tema.iconoSuave}`}
            >
              <img
                src={logoSrc}
                alt={`Logo de ${nombreTienda}`}
                onError={() => setLogoError(true)}
                className={`w-full h-full ${
                  usandoLogoPersonalizado ? 'object-cover' : 'object-contain'
                }`}
              />
            </div>
            <div className="min-w-0">
              <span
                className={`text-base sm:text-lg md:text-xl font-black tracking-wider block leading-none truncate ${tema.textoAcento}`}
              >
                {nombreTienda}
              </span>
              <span className="text-[10px] md:text-xs font-bold tracking-widest text-slate-400 uppercase block truncate">
                Catálogo Oficial
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleModoCliente}
              title={modoOscuroVista ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
              aria-label="Alternar tema claro u oscuro"
              className="bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-100 border border-slate-200 dark:border-slate-700 px-2.5 sm:px-3 py-1.5 rounded-xl text-[10px] sm:text-xs font-black uppercase tracking-wider flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
            >
              <i
                className={`bx ${
                  modoOscuroVista ? 'bx-sun text-amber-400' : 'bx-moon'
                } text-sm sm:text-base`}
              ></i>
              <span className="hidden sm:inline">
                {modoOscuroVista ? 'Claro' : 'Oscuro'}
              </span>
            </button>

            <div
              className={`border px-2.5 sm:px-3 py-1.5 rounded-xl flex items-center gap-1.5 shadow-2xs whitespace-nowrap ${tema.badgeSuave}`}
            >
              <i className={`bx bx-cart text-lg sm:text-xl ${tema.loaderTexto}`}></i>
              <span className="text-[11px] sm:text-xs font-black">
                {totalItems} <span className="hidden sm:inline">ítems</span>
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-3 sm:px-4 py-4 sm:py-6 min-w-0 space-y-6">
        <section
          aria-label={`Banner de ${nombreTienda}`}
          className="relative w-full h-36 sm:h-56 md:h-64 rounded-3xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs"
        >
          <img
            src={bannerSrc}
            alt={`Banner de ${nombreTienda}`}
            onError={() => setBannerError(true)}
            className="w-full h-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-linear-to-t from-slate-950/70 via-slate-950/20 to-transparent flex items-end p-3.5 sm:p-6 min-w-0">
            <div className="min-w-0">
              <p
                className={`text-[9px] sm:text-[10px] font-black uppercase tracking-widest truncate ${tema.subtituloBanner}`}
              >
                Tienda Oficial
              </p>
              <h1 className="text-lg sm:text-2xl md:text-3xl font-black text-white leading-tight truncate">
                {nombreTienda}
              </h1>
            </div>
          </div>
        </section>

        <CategoryNav
          categorias={categorias}
          categoriaSeleccionada={filtroCat}
          onSelectCategoria={setFiltroCat}
          vistaAdmin={false}
          colorTema={tema.id}
          tema={tema}
        />

        {/* Buscador del Comercio */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-3.5 sm:p-4 shadow-xs min-w-0">
          <div className="relative flex items-center">
            <i
              className={`bx bx-search text-lg absolute left-3.5 pointer-events-none ${tema.loaderTexto}`}
            ></i>
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder={`Buscar en ${nombreTienda}...`}
              className={`w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl pl-10 pr-9 py-2.5 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 outline-none transition-all ${tema.inputFoco}`}
            />
            {busqueda && (
              <button
                type="button"
                onClick={() => setBusqueda('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-2.5 w-6 h-6 rounded-full bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-black flex items-center justify-center cursor-pointer"
              >
                ×
              </button>
            )}
          </div>
        </div>

        {/* Sección Fuego: Oferta Relámpago */}
        {relampagoActivo && productosRelampago.length > 0 && (
          <section className="bg-orange-50/70 dark:bg-orange-950/30 border-2 border-orange-300 dark:border-orange-700 rounded-3xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="bg-orange-600 text-white text-xs font-black px-3 py-1 rounded-full uppercase tracking-wider shadow-xs">
                🔥 Oferta Relámpago · Solo de Contado
              </span>
              <span className="font-mono text-xs sm:text-sm font-black bg-slate-900 text-orange-300 px-3 py-1 rounded-xl">
                Termina en: {tiempoRestanteRelampago}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3 md:gap-4 min-w-0">
              {productosRelampago.map((product) => (
                <ProductCard
                  key={`relampago-${product.id}`}
                  product={product}
                  relampagoActivo={relampagoActivo}
                  colorTema={tema.id}
                  tema={tema}
                  onImageClick={handleAbrirCarrusel}
                />
              ))}
            </div>
          </section>
        )}

        {/* Sección Outlet */}
        {productosOutlet.length > 0 && (
          <section className="bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-black uppercase tracking-wider text-slate-900 dark:text-white">
                🏷️ Outlet
              </h2>
              <span className="text-[11px] font-bold text-slate-500">
                {productosOutlet.length} {productosOutlet.length === 1 ? 'producto' : 'productos'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3 md:gap-4 min-w-0">
              {productosOutlet.map((product) => (
                <ProductCard
                  key={`outlet-${product.id}`}
                  product={product}
                  relampagoActivo={relampagoActivo}
                  colorTema={tema.id}
                  tema={tema}
                  onImageClick={handleAbrirCarrusel}
                />
              ))}
            </div>
          </section>
        )}

        {/* Catálogo General */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm sm:text-base font-black uppercase tracking-wider text-slate-900 dark:text-white">
              {filtroCat === 'Todos' ? 'Todos los Productos' : `Categoría: ${filtroCat}`}
            </h2>
            <span className="text-[11px] font-bold text-slate-500">
              {productosCatalogo.length}{' '}
              {productosCatalogo.length === 1 ? 'resultado' : 'resultados'}
            </span>
          </div>

          {productosCatalogo.length === 0 ? (
            <div className="text-center py-20 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-8 shadow-xs">
              <p className="text-slate-600 dark:text-slate-300 font-bold text-sm">
                {busqueda.trim()
                  ? `No se encontraron productos para "${busqueda.trim()}" en ${nombreTienda}.`
                  : 'No hay productos cargados en esta categoría actualmente.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3 md:gap-4 min-w-0">
              {productosCatalogo.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  relampagoActivo={relampagoActivo}
                  colorTema={tema.id}
                  tema={tema}
                  onImageClick={handleAbrirCarrusel}
                />
              ))}
            </div>
          )}
        </section>
      </main>

      {carruselProducto && (
        <div
          onClick={handleCerrarCarrusel}
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 rounded-3xl max-w-xl w-full p-5 md:p-6 shadow-2xl border border-slate-200 dark:border-slate-800 relative"
          >
            <button
              type="button"
              onClick={handleCerrarCarrusel}
              aria-label="Cerrar visor de imágenes"
              className="absolute top-4 right-4 text-slate-500 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm transition-colors cursor-pointer"
            >
              ✕
            </button>

            <div className="pr-10 mb-3">
              <span
                className={`text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full border ${tema.badgeSuave}`}
              >
                Galería ({carruselIdx + 1} / {slidesCarrusel.length})
              </span>
              <h3 className="text-base md:text-lg font-black text-slate-900 dark:text-white mt-1.5">
                {carruselProducto.nombre}
              </h3>
            </div>

            <div className="relative w-full h-64 sm:h-80 bg-slate-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
              {slidesCarrusel.map((imgUrl, idx) => {
                const esActiva = idx === carruselIdx;
                return (
                  <img
                    key={`${idx}-${imgUrl.slice(0, 24)}`}
                    src={imgUrl}
                    alt={`${carruselProducto.nombre} - imagen ${idx + 1}`}
                    className={`absolute inset-0 w-full h-full object-contain p-2 transition-opacity duration-700 ease-in-out ${
                      esActiva ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
                    }`}
                  />
                );
              })}

              {slidesCarrusel.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={handleCarruselAnterior}
                    aria-label="Imagen anterior en carrusel"
                    className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-white/95 hover:bg-white text-slate-800 border border-slate-200 shadow-md flex items-center justify-center text-lg font-black cursor-pointer"
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    onClick={handleCarruselSiguiente}
                    aria-label="Siguiente imagen en carrusel"
                    className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-white/95 hover:bg-white text-slate-800 border border-slate-200 shadow-md flex items-center justify-center text-lg font-black cursor-pointer"
                  >
                    ›
                  </button>
                </>
              )}
            </div>

            {slidesCarrusel.length > 1 && (
              <div className="flex items-center justify-center gap-2.5 mt-4">
                {slidesCarrusel.map((imgUrl, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setCarruselIdx(idx)}
                    aria-label={`Seleccionar imagen ${idx + 1}`}
                    className={`w-14 h-14 rounded-xl overflow-hidden border-2 bg-slate-50 p-1 transition-all cursor-pointer ${
                      carruselIdx === idx
                        ? `${tema.miniaturaActiva} scale-105 shadow-xs`
                        : 'border-slate-200 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={imgUrl}
                      alt={`Miniatura ${idx + 1}`}
                      className="w-full h-full object-contain"
                    />
                  </button>
                ))}
              </div>
            )}

            {carruselProducto.descripcion && (
              <p className="mt-4 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 leading-relaxed">
                {carruselProducto.descripcion}
              </p>
            )}
          </div>
        </div>
      )}

      <CartDrawer
        onOpenCheckout={() => setIsCheckoutOpen(true)}
        colorTema={tema.id}
        tema={tema}
      />

      <CheckoutModal
        isOpen={isCheckoutOpen}
        onClose={() => setIsCheckoutOpen(false)}
        colorTema={tema.id}
        storeId={storeId}
        comercio={comercio}
        aliasTransferencia={aliasComercio}
      />
    </div>
  );
};
