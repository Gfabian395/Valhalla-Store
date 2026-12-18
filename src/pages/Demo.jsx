import React, { useState, useEffect, useRef } from 'react';
import { ProductCard } from '../components/store/ProductCard';
import { CategoryNav } from '../components/store/CategoryNav';
import { LISTA_TEMAS_COMERCIO, obtenerTemaComercio } from '../utils/temasComercio';
import {
  cargarSesionDemo,
  guardarSesionDemo,
  crearSesionDemoInicial,
  limpiarSesionDemo,
  generarIdDemo
} from '../utils/demoStore';

const BANNER_POR_DEFECTO = '/StoreGladius.png';
const MAX_IMAGENES_PRODUCTO = 3;
const MAX_ANCHO_IMAGEN = 640;
const CALIDAD_JPEG = 0.62;

const estadoInicialProducto = (categoriaSugerida = '') => ({
  nombre: '',
  precioOferta: '',
  imagen: '',
  imagenes: [],
  categoria: categoriaSugerida,
  tipoPromo: 'oferta',
  etiqueta: 'OFERTA',
  soloContado: false,
  precioRelampago: '',
  precioOutlet: '',
  motivoOutlet: '',
  disponibilidad: 'normal',
  stock: '',
  stockPorTalle: {},
  precioPorTalle: {},
  demoraPedido: '',
  usaTalles: false,
  tallesInput: '',
  descripcion: ''
});

const parsearTallesTexto = (texto) =>
  String(texto || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

const parsearDuracionHHMM = (valor) => {
  const limpio = String(valor || '').trim();
  const partes = limpio.split(':');
  if (partes.length === 2) {
    const horas = Math.max(0, Math.min(99, parseInt(partes[0], 10) || 0));
    const minutos = Math.max(0, Math.min(59, parseInt(partes[1], 10) || 0));
    return (horas * 3600 + minutos * 60) * 1000;
  }
  return Math.round(Math.max(0, Number(limpio) || 0) * 3600 * 1000);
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

const comprimirImagenEnNavegador = (file, maxAncho = MAX_ANCHO_IMAGEN, calidad = CALIDAD_JPEG) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('No se pudo decodificar la imagen.'));
      img.onload = () => {
        let ancho = img.width;
        let alto = img.height;
        if (ancho > maxAncho) {
          alto = Math.round((alto * maxAncho) / ancho);
          ancho = maxAncho;
        }
        const canvas = document.createElement('canvas');
        canvas.width = ancho;
        canvas.height = alto;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(String(reader.result || ''));
        ctx.drawImage(img, 0, 0, ancho, alto);
        resolve(canvas.toDataURL('image/jpeg', calidad));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });

const esProductoOutlet = (p) =>
  p.tipoPromo === 'outlet' || p.enOutlet === true || String(p.etiqueta || '').toLowerCase() === 'outlet';

const esProductoRelampagoMarcado = (p) =>
  p.tipoPromo === 'relampago_contado' ||
  p.enRelampago === true ||
  p.soloContado === true ||
  String(p.etiqueta || '').toLowerCase().includes('relampago') ||
  String(p.etiqueta || '').toLowerCase().includes('relámpago');

export const Demo = () => {
  const [sesion, setSesion] = useState(() => {
    const existente = cargarSesionDemo();
    if (existente) return existente;
    const nueva = crearSesionDemoInicial();
    guardarSesionDemo(nueva);
    return nueva;
  });

  const [demoExpirada, setDemoExpirada] = useState(false);
  const [ahoraMs, setAhoraMs] = useState(() => Date.now());
  const [filtroCat, setFiltroCat] = useState('Todos');
  const [busqueda, setBusqueda] = useState('');
  const [duracionRelampagoHHMM, setDuracionRelampagoHHMM] = useState('01:00');
  const [avisoStorage, setAvisoStorage] = useState('');

  // Modales
  const [modalBannerOpen, setModalBannerOpen] = useState(false);
  const [bannerUrlInput, setBannerUrlInput] = useState('');
  const [modalCatOpen, setModalCatOpen] = useState(false);
  const [nuevaCat, setNuevaCat] = useState('');
  const [modalProdOpen, setModalProdOpen] = useState(false);
  const [productoEditandoId, setProductoEditandoId] = useState(null);
  const [nuevoProd, setNuevoProd] = useState(() => estadoInicialProducto('Indumentaria'));

  const [modalRelampagoProd, setModalRelampagoProd] = useState(null);
  const [precioRelampagoInput, setPrecioRelampagoInput] = useState('');
  const [duracionModalHHMM, setDuracionModalHHMM] = useState('01:00');

  const [modalOutletProd, setModalOutletProd] = useState(null);
  const [precioOutletInput, setPrecioOutletInput] = useState('');
  const [motivoOutletInput, setMotivoOutletInput] = useState('');

  const limpiezaRef = useRef(false);
  const tema = obtenerTemaComercio(sesion?.colorTema || 'emerald');

  const persistir = (updater) => {
    setSesion((prev) => {
      const siguiente = typeof updater === 'function' ? updater(prev) : updater;
      const ok = guardarSesionDemo(siguiente);
      if (!ok) {
        setAvisoStorage('Almacenamiento temporal lleno: usá imágenes más livianas o menos fotos.');
      } else if (avisoStorage) {
        setAvisoStorage('');
      }
      return siguiente;
    });
  };

  useEffect(() => {
    const id = setInterval(() => setAhoraMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Vencimiento automático de 1 hora de la demo
  useEffect(() => {
    if (!sesion?.expiresAt) return;
    if (ahoraMs >= Number(sesion.expiresAt)) {
      limpiarSesionDemo();
      setDemoExpirada(true);
    }
  }, [ahoraMs, sesion?.expiresAt]);

  // Limpieza automática de oferta relámpago al vencer
  useEffect(() => {
    const exp = sesion?.relampagoExpiraEn ? Number(sesion.relampagoExpiraEn) : 0;
    if (!exp || ahoraMs < exp || limpiezaRef.current) return;
    limpiezaRef.current = true;
    persistir((prev) => ({
      ...prev,
      relampagoExpiraEn: null,
      productos: (prev.productos || []).map((p) =>
        esProductoRelampagoMarcado(p)
          ? {
              ...p,
              tipoPromo: 'oferta',
              enRelampago: false,
              soloContado: false,
              precioRelampago: null,
              etiqueta: 'OFERTA'
            }
          : p
      )
    }));
    limpiezaRef.current = false;
  }, [ahoraMs, sesion?.relampagoExpiraEn]);

  const handleReiniciarDemo = () => {
    limpiarSesionDemo();
    const nueva = crearSesionDemoInicial();
    guardarSesionDemo(nueva);
    setSesion(nueva);
    setDemoExpirada(false);
    setFiltroCat('Todos');
    setBusqueda('');
    setAvisoStorage('');
  };

  if (demoExpirada) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center space-y-5">
        <div className="bg-white border-2 border-slate-200 rounded-3xl p-8 shadow-xl space-y-4">
          <span className="inline-block text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
            Sesión Demo Finalizada
          </span>
          <h1 className="text-2xl font-black text-slate-900">
            Se cumplió la hora de prueba
          </h1>
          <p className="text-sm text-slate-600">
            Todos los cambios temporales de esta demo fueron eliminados automáticamente. No se
            guardó nada en la base de datos oficial.
          </p>
          <button
            type="button"
            onClick={handleReiniciarDemo}
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black py-3.5 rounded-2xl text-xs uppercase tracking-wider shadow-lg cursor-pointer"
          >
            Iniciar otra Demo de 1 hora
          </button>
        </div>
      </div>
    );
  }

  const tiempoDemoRestante = formatearRestante(Math.max(0, Number(sesion.expiresAt) - ahoraMs));
  const relampagoActivo = Boolean(
    sesion.relampagoExpiraEn && Number(sesion.relampagoExpiraEn) > ahoraMs
  );
  const tiempoRelampagoRestante = relampagoActivo
    ? formatearRestante(Number(sesion.relampagoExpiraEn) - ahoraMs)
    : '00:00:00';

  const categoriasParaNav = [{ id: '__todos__', nombre: 'Todos' }, ...(sesion.categorias || [])];
  const categoriasEditables = (sesion.categorias || []).map((c) => c.nombre).filter(Boolean);

  const handleCrearCategoria = (e) => {
    e.preventDefault();
    if (!nuevaCat.trim()) return;
    persistir((prev) => ({
      ...prev,
      categorias: [...(prev.categorias || []), { id: generarIdDemo('cat'), nombre: nuevaCat.trim() }]
    }));
    setNuevaCat('');
    setModalCatOpen(false);
  };

  const handleEliminarCategoria = (catObj) => {
    if (!catObj?.id || catObj.nombre === 'Todos') return;
    if (!window.confirm(`¿Eliminar la categoría "${catObj.nombre}" de la demo?`)) return;
    persistir((prev) => ({
      ...prev,
      categorias: (prev.categorias || []).filter((c) => c.id !== catObj.id)
    }));
    if (filtroCat === catObj.nombre) setFiltroCat('Todos');
  };

  const handleGuardarBanner = (e) => {
    e.preventDefault();
    persistir((prev) => ({ ...prev, bannerUrl: bannerUrlInput.trim() }));
    setModalBannerOpen(false);
  };

  const handleBannerArchivo = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const comprimida = await comprimirImagenEnNavegador(file, 900, 0.65);
      setBannerUrlInput(comprimida);
    } catch {
      alert('No se pudo leer la imagen.');
    } finally {
      e.target.value = '';
    }
  };

  const handleAbrirNuevoProducto = () => {
    setProductoEditandoId(null);
    const cat = filtroCat !== 'Todos' ? filtroCat : categoriasEditables[0] || '';
    setNuevoProd(estadoInicialProducto(cat));
    setModalProdOpen(true);
  };

  const handleEditarProducto = (product) => {
    const tallesPrev = Array.isArray(product.talles) ? product.talles : [];
    const precioBase = String(product.precioOferta || '');
    const stockMap = {};
    const precioMap = {};
    for (const t of tallesPrev) {
      stockMap[t] = String(product.stockPorTalle?.[t] ?? '0');
      precioMap[t] = String(product.precioPorTalle?.[t] ?? precioBase);
    }
    setProductoEditandoId(product.id);
    setNuevoProd({
      nombre: product.nombre || '',
      precioOferta: precioBase,
      imagen: product.imagen || '',
      imagenes: Array.isArray(product.imagenes) ? product.imagenes : product.imagen ? [product.imagen] : [],
      categoria: product.categoria || categoriasEditables[0] || '',
      tipoPromo: product.tipoPromo || 'oferta',
      etiqueta: product.etiqueta || 'OFERTA',
      soloContado: Boolean(product.soloContado),
      precioRelampago: product.precioRelampago ? String(product.precioRelampago) : '',
      precioOutlet: product.precioOutlet ? String(product.precioOutlet) : '',
      motivoOutlet: product.motivoOutlet || '',
      disponibilidad: product.disponibilidad || 'normal',
      stock: product.stock !== null && product.stock !== undefined ? String(product.stock) : '',
      stockPorTalle: stockMap,
      precioPorTalle: precioMap,
      demoraPedido: product.demoraPedido || '',
      usaTalles: Boolean(product.usaTalles || tallesPrev.length > 0),
      tallesInput: tallesPrev.join(', '),
      descripcion: product.descripcion || ''
    });
    setModalProdOpen(true);
  };

  const handleImagenesProducto = async (e) => {
    const files = Array.from(e.target.files || []).slice(
      0,
      MAX_IMAGENES_PRODUCTO - (nuevoProd.imagenes?.length || 0)
    );
    if (files.length === 0) return;
    const comprimidas = await Promise.all(files.map((f) => comprimirImagenEnNavegador(f)));
    setNuevoProd((prev) => {
      const lista = [...(prev.imagenes || []), ...comprimidas].slice(0, MAX_IMAGENES_PRODUCTO);
      return { ...prev, imagenes: lista, imagen: lista[0] || '' };
    });
    e.target.value = '';
  };

  const handleGuardarProducto = (e) => {
    e.preventDefault();
    const arrayTalles = nuevoProd.usaTalles ? parsearTallesTexto(nuevoProd.tallesInput) : [];
    const precioBase = Number(nuevoProd.precioOferta) || 0;

    let stockPorTalle = null;
    let stockNum = null;
    if (nuevoProd.disponibilidad === 'con_stock') {
      if (nuevoProd.usaTalles && arrayTalles.length > 0) {
        stockPorTalle = {};
        let total = 0;
        for (const t of arrayTalles) {
          const val = Math.max(0, Math.min(999, Number(nuevoProd.stockPorTalle?.[t]) || 0));
          stockPorTalle[t] = val;
          total += val;
        }
        stockNum = total;
      } else {
        stockNum = Math.max(0, Math.min(999, Number(nuevoProd.stock) || 0));
      }
    }

    let precioPorTalle = null;
    if (nuevoProd.usaTalles && arrayTalles.length > 0) {
      precioPorTalle = {};
      for (const t of arrayTalles) {
        const raw = nuevoProd.precioPorTalle?.[t];
        precioPorTalle[t] = raw !== '' && Number(raw) > 0 ? Number(raw) : precioBase;
      }
    }

    const imgs =
      nuevoProd.imagenes?.length > 0 ? nuevoProd.imagenes : [BANNER_POR_DEFECTO];

    const payload = {
      id: productoEditandoId || generarIdDemo('prod'),
      nombre: nuevoProd.nombre.trim(),
      categoria: nuevoProd.categoria || categoriasEditables[0] || 'General',
      precioAnterior: 0,
      precioOferta: precioBase,
      precioPorTalle,
      imagen: imgs[0],
      imagenes: imgs,
      descripcion: nuevoProd.descripcion.trim(),
      fichaTecnica: [],
      tipoPromo: nuevoProd.tipoPromo || 'oferta',
      enRelampago: nuevoProd.tipoPromo === 'relampago_contado',
      enOutlet: nuevoProd.tipoPromo === 'outlet',
      soloContado: nuevoProd.tipoPromo === 'relampago_contado',
      etiqueta:
        nuevoProd.tipoPromo === 'relampago_contado'
          ? 'RELÁMPAGO · CONTADO'
          : nuevoProd.tipoPromo === 'outlet'
          ? 'OUTLET'
          : 'OFERTA',
      precioRelampago:
        nuevoProd.tipoPromo === 'relampago_contado' ? Number(nuevoProd.precioRelampago) || 0 : null,
      precioOutlet: nuevoProd.tipoPromo === 'outlet' ? Number(nuevoProd.precioOutlet) || 0 : null,
      motivoOutlet: nuevoProd.tipoPromo === 'outlet' ? nuevoProd.motivoOutlet.trim() : '',
      disponibilidad: nuevoProd.disponibilidad,
      stock: stockNum,
      stockPorTalle,
      demoraPedido: nuevoProd.disponibilidad === 'por_pedido' ? nuevoProd.demoraPedido.trim() : '',
      usaTalles: nuevoProd.usaTalles,
      talles: arrayTalles
    };

    persistir((prev) => ({
      ...prev,
      productos: productoEditandoId
        ? prev.productos.map((p) => (p.id === productoEditandoId ? payload : p))
        : [payload, ...(prev.productos || [])]
    }));

    setModalProdOpen(false);
    setProductoEditandoId(null);
  };

  const handleEliminarProducto = (product) => {
    if (!window.confirm(`¿Eliminar "${product.nombre}" de la demo?`)) return;
    persistir((prev) => ({
      ...prev,
      productos: prev.productos.filter((p) => p.id !== product.id)
    }));
  };

  const handleToggleOutlet = (product) => {
    if (esProductoOutlet(product)) {
      persistir((prev) => ({
        ...prev,
        productos: prev.productos.map((p) =>
          p.id === product.id
            ? { ...p, tipoPromo: 'oferta', enOutlet: false, precioOutlet: null, motivoOutlet: '', etiqueta: 'OFERTA' }
            : p
        )
      }));
      return;
    }
    setModalOutletProd(product);
    setPrecioOutletInput(String(product.precioOutlet || product.precioOferta || ''));
    setMotivoOutletInput(product.motivoOutlet || '');
  };

  const handleConfirmarOutlet = (e) => {
    e.preventDefault();
    if (!modalOutletProd) return;
    persistir((prev) => ({
      ...prev,
      productos: prev.productos.map((p) =>
        p.id === modalOutletProd.id
          ? {
              ...p,
              tipoPromo: 'outlet',
              enOutlet: true,
              enRelampago: false,
              soloContado: false,
              precioOutlet: Number(precioOutletInput) || p.precioOferta,
              motivoOutlet: motivoOutletInput.trim(),
              etiqueta: 'OUTLET'
            }
          : p
      )
    }));
    setModalOutletProd(null);
  };

  const handleToggleRelampago = (product) => {
    if (esProductoRelampagoMarcado(product)) {
      persistir((prev) => ({
        ...prev,
        productos: prev.productos.map((p) =>
          p.id === product.id
            ? { ...p, tipoPromo: 'oferta', enRelampago: false, soloContado: false, precioRelampago: null, etiqueta: 'OFERTA' }
            : p
        )
      }));
      return;
    }
    setModalRelampagoProd(product);
    setPrecioRelampagoInput(String(product.precioRelampago || product.precioOferta || ''));
    setDuracionModalHHMM(duracionRelampagoHHMM || '01:00');
  };

  const handleConfirmarRelampago = (e) => {
    e.preventDefault();
    if (!modalRelampagoProd) return;
    const ms = parsearDuracionHHMM(duracionModalHHMM) || 3600000;
    persistir((prev) => ({
      ...prev,
      relampagoExpiraEn: Date.now() + ms,
      productos: prev.productos.map((p) =>
        p.id === modalRelampagoProd.id
          ? {
              ...p,
              tipoPromo: 'relampago_contado',
              enRelampago: true,
              enOutlet: false,
              soloContado: true,
              precioRelampago: Number(precioRelampagoInput) || p.precioOferta,
              etiqueta: 'RELÁMPAGO · CONTADO'
            }
          : p
      )
    }));
    setDuracionRelampagoHHMM(duracionModalHHMM);
    setModalRelampagoProd(null);
  };

  const handleTogglePorPedido = (product) => {
    const siguiente = product.disponibilidad !== 'por_pedido';
    persistir((prev) => ({
      ...prev,
      productos: prev.productos.map((p) =>
        p.id === product.id
          ? { ...p, disponibilidad: siguiente ? 'por_pedido' : 'normal', stock: siguiente ? null : p.stock }
          : p
      )
    }));
  };

  const filtrados = (sesion.productos || []).filter((p) => {
    const okCat =
      filtroCat === 'Todos' || p.categoria?.toLowerCase() === filtroCat.toLowerCase();
    const okBusq =
      !busqueda.trim() || p.nombre?.toLowerCase().includes(busqueda.trim().toLowerCase());
    return okCat && okBusq;
  });

  const productosRelampago = relampagoActivo
    ? filtrados.filter((p) => esProductoRelampagoMarcado(p))
    : [];
  const productosOutlet = filtrados.filter((p) => esProductoOutlet(p));
  const tallesForm = nuevoProd.usaTalles ? parsearTallesTexto(nuevoProd.tallesInput) : [];

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-4 py-4 sm:py-6 space-y-6">
      {/* Barra superior informativa de la Demo */}
      <div className="bg-slate-900 text-white rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-lg">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="bg-amber-400 text-slate-950 font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full text-[10px]">
            Modo Demo
          </span>
          <span className="font-bold">
            Todo lo que hagas es temporal y no se guarda en Firebase.
          </span>
          <span className="font-mono font-black text-amber-300">
            Expira en: {tiempoDemoRestante}
          </span>
        </div>
        <button
          type="button"
          onClick={handleReiniciarDemo}
          className="bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-xl px-3 py-1.5 text-[11px] font-black uppercase tracking-wider cursor-pointer shrink-0"
        >
          Reiniciar demo
        </button>
      </div>

      {avisoStorage && (
        <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-2xl px-4 py-2.5">
          {avisoStorage}
        </p>
      )}

      {/* Banner */}
      <section className="relative w-full h-36 sm:h-52 md:h-60 rounded-3xl overflow-hidden bg-slate-900 border border-slate-200">
        <img
          src={sesion.bannerUrl || BANNER_POR_DEFECTO}
          alt="Banner Demo"
          className="w-full h-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-linear-to-t from-slate-950/70 via-slate-950/20 to-transparent flex items-end justify-between p-4 sm:p-6">
          <div>
            <span className={`text-[10px] font-black uppercase tracking-widest block ${tema.subtituloBanner}`}>
              Tienda de Prueba (1 hora)
            </span>
            <h1 className="text-xl sm:text-3xl font-black text-white">
              {sesion.nombreComercio}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => {
              setBannerUrlInput(sesion.bannerUrl || '');
              setModalBannerOpen(true);
            }}
            className="bg-white text-slate-900 font-black px-3.5 py-2 rounded-2xl text-[11px] uppercase tracking-wider shadow cursor-pointer"
          >
            Cambiar Banner
          </button>
        </div>
      </section>

      {/* Categorías */}
      <CategoryNav
        categorias={categoriasParaNav}
        categoriaSeleccionada={filtroCat}
        onSelectCategoria={setFiltroCat}
        onAddCategory={() => setModalCatOpen(true)}
        onDeleteCategory={handleEliminarCategoria}
        vistaAdmin={true}
        tema={tema}
      />

      {/* Buscador */}
      <div className="bg-white border border-slate-200 rounded-3xl p-3.5 shadow-xs">
        <input
          type="text"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscar producto en la tienda demo..."
          className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs sm:text-sm outline-none ${tema.inputFoco}`}
        />
      </div>

      {/* Panel admin demo */}
      <div className={`bg-white border-2 ${tema.bordeDestacado} rounded-3xl p-4 sm:p-5 space-y-4 shadow-md`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-slate-900">
              Gestión de Catálogo Demo ({filtroCat})
            </h2>
            <p className="text-xs text-slate-500">
              Probá agregar categorías, productos con talles, Outlet y Relámpago.
            </p>
          </div>
          <button
            type="button"
            onClick={handleAbrirNuevoProducto}
            disabled={categoriasEditables.length === 0}
            className={`font-black px-5 py-3 rounded-2xl text-xs uppercase tracking-wider cursor-pointer ${
              categoriasEditables.length === 0
                ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                : tema.botonPrimario
            }`}
          >
            + Agregar Producto
          </button>
        </div>

        {/* Temas */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 mr-1">
            Tema:
          </span>
          {LISTA_TEMAS_COMERCIO.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => persistir((prev) => ({ ...prev, colorTema: t.id }))}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-black border cursor-pointer ${
                tema.id === t.id
                  ? `bg-slate-900 text-white border-slate-900 ring-2 ${t.anilloActivo}`
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              <span className={`w-3 h-3 rounded-full ${t.swatchClass}`}></span>
              {t.nombre}
            </button>
          ))}
        </div>
      </div>

      {/* Oferta Relámpago */}
      {relampagoActivo && productosRelampago.length > 0 && (
        <section className="bg-orange-50/70 border-2 border-orange-300 rounded-3xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="bg-orange-600 text-white text-xs font-black px-3 py-1 rounded-full uppercase">
              🔥 Oferta Relámpago · Solo de Contado
            </span>
            <span className="font-mono text-xs font-black bg-slate-900 text-orange-300 px-3 py-1 rounded-xl">
              Termina en: {tiempoRelampagoRestante}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {productosRelampago.map((product) => (
              <ProductCard
                key={`rel-${product.id}`}
                product={product}
                vistaAdmin={true}
                relampagoActivo={relampagoActivo}
                modoSeccion="relampago"
                tema={tema}
                onEditProduct={handleEditarProducto}
                onDeleteProduct={handleEliminarProducto}
                onToggleOutlet={handleToggleOutlet}
                onToggleRelampago={handleToggleRelampago}
                onTogglePorPedido={handleTogglePorPedido}
              />
            ))}
          </div>
        </section>
      )}

      {/* Outlet */}
      {productosOutlet.length > 0 && (
        <section className="bg-white border-2 border-slate-200 rounded-3xl p-4 sm:p-5 space-y-4">
          <h2 className="text-sm font-black uppercase tracking-wider text-slate-900">
            🏷️ Outlet
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {productosOutlet.map((product) => (
              <ProductCard
                key={`out-${product.id}`}
                product={product}
                vistaAdmin={true}
                relampagoActivo={relampagoActivo}
                modoSeccion="outlet"
                tema={tema}
                onEditProduct={handleEditarProducto}
                onDeleteProduct={handleEliminarProducto}
                onToggleOutlet={handleToggleOutlet}
                onToggleRelampago={handleToggleRelampago}
                onTogglePorPedido={handleTogglePorPedido}
              />
            ))}
          </div>
        </section>
      )}

      {/* Catálogo General */}
      <section className="space-y-4">
        <h2 className="text-sm font-black uppercase tracking-wider text-slate-900">
          {filtroCat === 'Todos' ? 'Todos los Productos' : `Categoría: ${filtroCat}`}
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {filtrados.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              vistaAdmin={true}
              relampagoActivo={relampagoActivo}
              modoSeccion="general"
              tema={tema}
              onEditProduct={handleEditarProducto}
              onDeleteProduct={handleEliminarProducto}
              onToggleOutlet={handleToggleOutlet}
              onToggleRelampago={handleToggleRelampago}
              onTogglePorPedido={handleTogglePorPedido}
            />
          ))}
        </div>
      </section>

      {/* Modal Banner */}
      {modalBannerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl relative space-y-4">
            <button
              type="button"
              onClick={() => setModalBannerOpen(false)}
              className="absolute top-4 right-4 bg-slate-100 w-8 h-8 rounded-full font-bold cursor-pointer"
            >
              ✕
            </button>
            <h3 className="text-lg font-black text-slate-900">Cambiar Banner (Demo)</h3>
            <form onSubmit={handleGuardarBanner} className="space-y-3 text-xs font-bold">
              <input type="file" accept="image/*" onChange={handleBannerArchivo} className="w-full" />
              <input
                type="text"
                value={bannerUrlInput}
                onChange={(e) => setBannerUrlInput(e.target.value)}
                placeholder="O pegá una URL de imagen..."
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm font-normal"
              />
              <button
                type="submit"
                className={`w-full py-3 rounded-2xl font-black uppercase cursor-pointer ${tema.botonPrimario}`}
              >
                Guardar Banner
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Nueva Categoría */}
      {modalCatOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl relative space-y-4">
            <button
              type="button"
              onClick={() => setModalCatOpen(false)}
              className="absolute top-4 right-4 bg-slate-100 w-8 h-8 rounded-full font-bold cursor-pointer"
            >
              ✕
            </button>
            <h3 className="text-lg font-black text-slate-900">Nueva Categoría (Demo)</h3>
            <form onSubmit={handleCrearCategoria} className="space-y-3">
              <input
                type="text"
                required
                value={nuevaCat}
                onChange={(e) => setNuevaCat(e.target.value)}
                placeholder="Ej: Bebidas, Deportes..."
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm"
              />
              <button
                type="submit"
                className={`w-full py-3 rounded-2xl text-xs font-black uppercase cursor-pointer ${tema.botonPrimario}`}
              >
                Agregar Categoría
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Producto */}
      {modalProdOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto space-y-3">
            <button
              type="button"
              onClick={() => setModalProdOpen(false)}
              className="absolute top-4 right-4 bg-slate-100 w-8 h-8 rounded-full font-bold cursor-pointer"
            >
              ✕
            </button>
            <h3 className="text-lg font-black text-slate-900">
              {productoEditandoId ? 'Editar Producto (Demo)' : 'Nuevo Producto (Demo)'}
            </h3>
            <form onSubmit={handleGuardarProducto} className="space-y-3 text-xs font-bold text-slate-600">
              <select
                required
                value={nuevoProd.categoria}
                onChange={(e) => setNuevoProd({ ...nuevoProd, categoria: e.target.value })}
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm font-normal"
              >
                {categoriasEditables.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <input
                type="text"
                required
                value={nuevoProd.nombre}
                onChange={(e) => setNuevoProd({ ...nuevoProd, nombre: e.target.value })}
                placeholder="Nombre del producto"
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm font-normal"
              />
              <input
                type="number"
                required
                value={nuevoProd.precioOferta}
                onChange={(e) => setNuevoProd({ ...nuevoProd, precioOferta: e.target.value })}
                placeholder="Precio base ($)"
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm font-normal"
              />
              <select
                value={nuevoProd.disponibilidad}
                onChange={(e) => setNuevoProd({ ...nuevoProd, disponibilidad: e.target.value })}
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm font-normal"
              >
                <option value="normal">Disponible (sin stock)</option>
                <option value="con_stock">Control de Stock numérico</option>
                <option value="por_pedido">Por Pedido</option>
              </select>
              {nuevoProd.disponibilidad === 'con_stock' && !nuevoProd.usaTalles && (
                <input
                  type="number"
                  min="0"
                  max="999"
                  value={nuevoProd.stock}
                  onChange={(e) => setNuevoProd({ ...nuevoProd, stock: e.target.value })}
                  placeholder="Stock (ej: 10)"
                  className="w-24 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-center font-black"
                />
              )}
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={nuevoProd.usaTalles}
                  onChange={(e) => setNuevoProd({ ...nuevoProd, usaTalles: e.target.checked })}
                />
                <span>¿Vende con talles?</span>
              </label>
              {nuevoProd.usaTalles && (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={nuevoProd.tallesInput}
                    onChange={(e) => setNuevoProd({ ...nuevoProd, tallesInput: e.target.value })}
                    placeholder="S, M, L, XL"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-normal"
                  />
                  {tallesForm.map((t) => (
                    <div key={t} className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
                      <span className="min-w-12 font-black">{t}</span>
                      <input
                        type="number"
                        max="999999"
                        value={nuevoProd.precioPorTalle?.[t] ?? ''}
                        onChange={(e) =>
                          setNuevoProd((prev) => ({
                            ...prev,
                            precioPorTalle: { ...(prev.precioPorTalle || {}), [t]: e.target.value }
                          }))
                        }
                        placeholder="Precio ($)"
                        className="flex-1 min-w-0 bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs"
                      />
                      {nuevoProd.disponibilidad === 'con_stock' && (
                        <input
                          type="number"
                          min="0"
                          max="999"
                          value={nuevoProd.stockPorTalle?.[t] ?? ''}
                          onChange={(e) =>
                            setNuevoProd((prev) => ({
                              ...prev,
                              stockPorTalle: { ...(prev.stockPorTalle || {}), [t]: e.target.value }
                            }))
                          }
                          placeholder="0"
                          className="w-14 shrink-0 bg-white border border-slate-200 rounded-lg px-1 py-1 text-xs text-center"
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
              <input type="file" accept="image/*" multiple onChange={handleImagenesProducto} className="w-full" />
              <button
                type="submit"
                className={`w-full py-3 rounded-2xl text-xs font-black uppercase cursor-pointer ${tema.botonPrimario}`}
              >
                {productoEditandoId ? 'Guardar Cambios' : 'Publicar en Demo'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Rápido Relámpago */}
      {modalRelampagoProd && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border-2 border-orange-300 relative space-y-3">
            <button
              type="button"
              onClick={() => setModalRelampagoProd(null)}
              className="absolute top-4 right-4 bg-slate-100 w-8 h-8 rounded-full font-bold cursor-pointer"
            >
              ✕
            </button>
            <h3 className="text-lg font-black text-slate-900">🔥 {modalRelampagoProd.nombre}</h3>
            <form onSubmit={handleConfirmarRelampago} className="space-y-3 text-xs font-bold">
              <input
                type="number"
                required
                value={precioRelampagoInput}
                onChange={(e) => setPrecioRelampagoInput(e.target.value)}
                placeholder="Precio momentáneo ($)"
                className="w-full bg-orange-50 border border-orange-300 rounded-2xl px-4 py-2.5 text-sm font-black"
              />
              <input
                type="text"
                pattern="^\d{1,2}:\d{2}$"
                required
                value={duracionModalHHMM}
                onChange={(e) => setDuracionModalHHMM(e.target.value)}
                placeholder="01:00"
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 font-mono font-black"
              />
              <button
                type="submit"
                className="w-full bg-orange-600 text-white py-3 rounded-2xl uppercase font-black cursor-pointer"
              >
                Activar Relámpago
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Rápido Outlet */}
      {modalOutletProd && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 relative space-y-3">
            <button
              type="button"
              onClick={() => setModalOutletProd(null)}
              className="absolute top-4 right-4 bg-slate-100 w-8 h-8 rounded-full font-bold cursor-pointer"
            >
              ✕
            </button>
            <h3 className="text-lg font-black text-slate-900">🏷️ {modalOutletProd.nombre}</h3>
            <form onSubmit={handleConfirmarOutlet} className="space-y-3 text-xs font-bold">
              <input
                type="number"
                required
                value={precioOutletInput}
                onChange={(e) => setPrecioOutletInput(e.target.value)}
                placeholder="Precio de rebaja ($)"
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm font-black"
              />
              <textarea
                rows={2}
                required
                value={motivoOutletInput}
                onChange={(e) => setMotivoOutletInput(e.target.value)}
                placeholder="Motivo (caja dañada, último talle, etc.)"
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-normal"
              />
              <button
                type="submit"
                className={`w-full py-3 rounded-2xl uppercase font-black cursor-pointer ${tema.botonPrimario}`}
              >
                Publicar en Outlet
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
