// src/pages/Demo.jsx
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ProductCard } from '../components/store/ProductCard';
import { CategoryNav } from '../components/store/CategoryNav';
import { LISTA_TEMAS_COMERCIO, obtenerTemaComercio } from '../utils/temasComercio';
import {
  cargarSesionDemo,
  guardarSesionDemo,
  crearSesionDemoInicial,
  limpiarSesionDemo,
  generarIdDemo,
  normalizarPedidoDemo,
  aplicarModoTemaDemo
} from '../utils/demoStore';

const BANNER_POR_DEFECTO = '/StoreGladius.png';
const CLAVE_MODO_DEMO = 'valhalla_demo_modo_v1';
const MAX_IMAGENES_PRODUCTO = 3;
const MAX_ANCHO_IMAGEN = 640;
const CALIDAD_JPEG = 0.62;

const ESTADOS_PEDIDO = [
  { id: 'pendiente', label: 'Pendiente' },
  { id: 'en_armado', label: 'En armado' },
  { id: 'listo', label: 'Listo' },
  { id: 'entregado', label: 'Entregado' }
];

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

const formatearARS = (valor) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0
  }).format(Number(valor) || 0);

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
  p.tipoPromo === 'outlet' ||
  p.enOutlet === true ||
  String(p.etiqueta || '').toLowerCase() === 'outlet';

const esProductoRelampagoMarcado = (p) =>
  p.tipoPromo === 'relampago_contado' ||
  p.enRelampago === true ||
  p.soloContado === true ||
  String(p.etiqueta || '').toLowerCase().includes('relampago') ||
  String(p.etiqueta || '').toLowerCase().includes('relámpago');

const leerModoInicial = (sesion) => {
  if (sesion?.modoTema === 'dark' || sesion?.modoTema === 'light') return sesion.modoTema;
  try {
    const guardado = localStorage.getItem(CLAVE_MODO_DEMO);
    return guardado === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
};

export const Demo = () => {
  const navigate = useNavigate();

  const [sesion, setSesion] = useState(() => {
    const existente = cargarSesionDemo();
    if (existente) return existente;
    const nueva = crearSesionDemoInicial();
    guardarSesionDemo(nueva);
    return nueva;
  });

  const [modoTema, setModoTema] = useState(() => leerModoInicial(sesion));
  const [pestana, setPestana] = useState('panel'); // 'panel' | 'catalogo' | 'pedidos' | 'configuracion'
  const [demoExpirada, setDemoExpirada] = useState(false);
  const [ahoraMs, setAhoraMs] = useState(() => Date.now());
  const [filtroCat, setFiltroCat] = useState('Todos');
  const [busqueda, setBusqueda] = useState('');
  const [duracionRelampagoHHMM, setDuracionRelampagoHHMM] = useState('01:00');
  const [avisoStorage, setAvisoStorage] = useState('');
  const [toast, setToast] = useState('');

  // Carrito demo (para probar la vista Catálogo -> Pedidos / Armado)
  const [carritoDemo, setCarritoDemo] = useState([]);

  // Modales
  const [modalBannerOpen, setModalBannerOpen] = useState(false);
  const [bannerUrlInput, setBannerUrlInput] = useState('');
  const [modalCatOpen, setModalCatOpen] = useState(false);
  const [nuevaCat, setNuevaCat] = useState('');
  const [modalProdOpen, setModalProdOpen] = useState(false);
  const [productoEditandoId, setProductoEditandoId] = useState(null);
  const [nuevoProd, setNuevoProd] = useState(() => estadoInicialProducto('Ferretería'));

  const [modalRelampagoProd, setModalRelampagoProd] = useState(null);
  const [precioRelampagoInput, setPrecioRelampagoInput] = useState('');
  const [duracionModalHHMM, setDuracionModalHHMM] = useState('01:00');

  const [modalOutletProd, setModalOutletProd] = useState(null);
  const [precioOutletInput, setPrecioOutletInput] = useState('');
  const [motivoOutletInput, setMotivoOutletInput] = useState('');

  const limpiezaRef = useRef(false);
  const tema = obtenerTemaComercio(sesion?.colorTema || 'emerald');
  const esOscuro = modoTema === 'dark';

  const mostrarToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2400);
  };

  // Sincronizar clase .dark y data-theme con la versión final
  useEffect(() => {
    try {
      localStorage.setItem(CLAVE_MODO_DEMO, modoTema);
      aplicarModoTemaDemo(modoTema);
    } catch {
      // ignorar errores de DOM/storage
    }
  }, [modoTema]);

  // Si el filtro activo ya no existe tras migrar categorías de la demo, volver a 'Todos'
  useEffect(() => {
    if (filtroCat === 'Todos') return;
    const existe = (sesion?.categorias || []).some(
      (c) => c.nombre.toLowerCase() === filtroCat.toLowerCase()
    );
    if (!existe) setFiltroCat('Todos');
  }, [filtroCat, sesion?.categorias]);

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
    setModoTema(nueva.modoTema === 'light' ? 'light' : 'dark');
    setCarritoDemo([]);
    setDemoExpirada(false);
    setFiltroCat('Todos');
    setBusqueda('');
    setAvisoStorage('');
    mostrarToast('Demo reiniciada');
  };

  const handleCompartir = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      mostrarToast('Enlace del demo copiado');
    } catch {
      mostrarToast('Copiá el enlace desde la barra del navegador');
    }
  };

  if (demoExpirada) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center px-4">
        <div className="max-w-xl w-full bg-slate-900 border-2 border-slate-800 rounded-3xl p-8 shadow-xl text-center space-y-4">
          <span className="inline-block text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full bg-amber-400 text-slate-950">
            Sesión Demo Finalizada
          </span>
          <h1 className="text-2xl font-black">Se cumplió la hora de prueba</h1>
          <p className="text-sm text-slate-300">
            Todos los cambios temporales de esta demo fueron eliminados automáticamente. No se
            guardó nada en la base de datos oficial.
          </p>
          <button
            type="button"
            onClick={handleReiniciarDemo}
            className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-black py-3.5 rounded-2xl text-xs uppercase tracking-wider shadow-lg cursor-pointer"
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

  const pedidos = Array.isArray(sesion.pedidos) ? sesion.pedidos : [];
  const pedidosDomicilio = pedidos.filter((p) => p.tipoEntrega === 'envio_domicilio');
  const pedidosRetiro = pedidos.filter((p) => p.tipoEntrega === 'retiro_comercio');

  const handleCrearCategoria = (e) => {
    e.preventDefault();
    if (!nuevaCat.trim()) return;
    persistir((prev) => ({
      ...prev,
      categorias: [...(prev.categorias || []), { id: generarIdDemo('cat'), nombre: nuevaCat.trim() }]
    }));
    setNuevaCat('');
    setModalCatOpen(false);
    mostrarToast('Categoría creada');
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
    persistir((prev) => ({ ...prev, bannerUrl: bannerUrlInput.trim() || BANNER_POR_DEFECTO }));
    setModalBannerOpen(false);
    mostrarToast('Banner actualizado');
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
    const cat = filtroCat !== 'Todos' ? filtroCat : categoriasEditables[0] || 'Ferretería';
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
      imagenes: Array.isArray(product.imagenes)
        ? product.imagenes
        : product.imagen
          ? [product.imagen]
          : [],
      categoria: product.categoria || categoriasEditables[0] || 'Ferretería',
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

    const imgs = nuevoProd.imagenes?.length > 0 ? nuevoProd.imagenes : [BANNER_POR_DEFECTO];

    const payload = {
      id: productoEditandoId || generarIdDemo('prod'),
      nombre: nuevoProd.nombre.trim(),
      categoria: nuevoProd.categoria || categoriasEditables[0] || 'Ferretería',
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
    mostrarToast(productoEditandoId ? 'Producto actualizado' : 'Producto agregado');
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
            ? {
                ...p,
                tipoPromo: 'oferta',
                enOutlet: false,
                precioOutlet: null,
                motivoOutlet: '',
                etiqueta: 'OFERTA'
              }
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
          ? {
              ...p,
              disponibilidad: siguiente ? 'por_pedido' : 'normal',
              stock: siguiente ? null : p.stock
            }
          : p
      )
    }));
  };

  const handleAgregarCarritoDemo = (product) => {
    const precio =
      relampagoActivo && esProductoRelampagoMarcado(product) && product.precioRelampago
        ? product.precioRelampago
        : esProductoOutlet(product) && product.precioOutlet
          ? product.precioOutlet
          : product.precioOferta || 0;

    setCarritoDemo((prev) => {
      const idx = prev.findIndex((i) => i.productoId === product.id);
      if (idx >= 0) {
        const copia = [...prev];
        copia[idx] = { ...copia[idx], cantidad: copia[idx].cantidad + 1 };
        return copia;
      }
      return [
        ...prev,
        {
          id: generarIdDemo('item'),
          productoId: product.id,
          nombre: product.nombre,
          talle: product.talles?.[0] || null,
          cantidad: 1,
          precioUnitario: Number(precio) || 0,
          soloContado: Boolean(product.soloContado)
        }
      ];
    });
    mostrarToast(`Agregado: ${product.nombre}`);
  };

  const handleCrearPedidoDemo = (tipoEntrega) => {
    if (carritoDemo.length === 0) return;
    const nuevo = normalizarPedidoDemo({
      codigo: `DEMO-${Math.floor(1000 + Math.random() * 9000)}`,
      cliente: {
        nombre: 'Cliente Demo',
        telefono: '1155550199',
        direccion: tipoEntrega === 'envio_domicilio' ? 'Av. Mitre 1450, Bernal Oeste' : ''
      },
      tipoEntrega,
      estado: 'pendiente',
      metodoPago: 'Efectivo / Transferencia',
      items: carritoDemo,
      notas: 'Generado desde Catálogo Demo'
    });
    persistir((prev) => ({
      ...prev,
      pedidos: [nuevo, ...(prev.pedidos || [])]
    }));
    setCarritoDemo([]);
    setPestana('pedidos');
    mostrarToast(`Pedido ${nuevo.codigo} enviado a Armado`);
  };

  const handleCambiarEstadoPedido = (pedidoId, estado) => {
    persistir((prev) => ({
      ...prev,
      pedidos: (prev.pedidos || []).map((p) => (p.id === pedidoId ? { ...p, estado } : p))
    }));
  };

  const filtrados = (sesion.productos || []).filter((p) => {
    const okCat =
      filtroCat === 'Todos' || p.categoria?.toLowerCase() === filtroCat.toLowerCase();
    const okBusq =
      !busqueda.trim() ||
      p.nombre?.toLowerCase().includes(busqueda.trim().toLowerCase()) ||
      (p.codigo || '').toLowerCase().includes(busqueda.trim().toLowerCase());
    return okCat && okBusq;
  });

  const productosRelampago = relampagoActivo
    ? filtrados.filter((p) => esProductoRelampagoMarcado(p))
    : [];
  const productosOutlet = filtrados.filter((p) => esProductoOutlet(p));
  const tallesForm = nuevoProd.usaTalles ? parsearTallesTexto(nuevoProd.tallesInput) : [];

  const shellClass = esOscuro
    ? 'min-h-screen bg-slate-950 text-slate-100 transition-colors'
    : 'min-h-screen bg-slate-50 text-slate-900 transition-colors';

  const headerClass = esOscuro
    ? 'sticky top-0 z-40 bg-slate-900/95 border-b border-slate-800 backdrop-blur'
    : 'sticky top-0 z-40 bg-white/95 border-b border-slate-200 backdrop-blur';

  const cardClass = esOscuro
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';

  const inputClass = esOscuro
    ? 'w-full bg-slate-950 border border-slate-700 text-slate-100 rounded-2xl px-4 py-2.5 text-sm outline-none'
    : 'w-full bg-slate-50 border border-slate-200 text-slate-900 rounded-2xl px-4 py-2.5 text-sm outline-none';

  return (
    <div className={shellClass}>
      <header className={headerClass}>
        <div className="max-w-7xl mx-auto px-3 sm:px-4 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={sesion.bannerUrl || BANNER_POR_DEFECTO}
              alt="Valhalla Store"
              className="w-9 h-9 rounded-full object-cover border border-slate-700 shrink-0"
            />
            <div className="leading-tight truncate">
              <div className={`text-sm font-black truncate ${tema.textoDestacado || 'text-amber-400'}`}>
                {sesion.nombreComercio || 'Valhalla Store'}
              </div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                DEMO · {tiempoDemoRestante}
              </div>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-1.5">
            {[
              { id: 'panel', label: 'PANEL' },
              { id: 'catalogo', label: 'CATÁLOGO' },
              { id: 'pedidos', label: `PEDIDOS (${pedidos.length})` },
              { id: 'configuracion', label: 'CONFIGURACIÓN' }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPestana(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase cursor-pointer transition ${
                  pestana === tab.id
                    ? tema.botonPrimario
                    : esOscuro
                      ? 'text-slate-300 hover:bg-slate-800'
                      : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const sig = esOscuro ? 'light' : 'dark';
                setModoTema(sig);
                persistir((prev) => ({ ...prev, modoTema: sig }));
              }}
              className={`px-3 py-1.5 rounded-xl border text-xs font-black cursor-pointer ${
                esOscuro
                  ? 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700'
                  : 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
              }`}
            >
              {esOscuro ? 'CLARO' : 'OSCURO'}
            </button>
            <button
              type="button"
              onClick={handleCompartir}
              className="hidden sm:inline-flex px-3 py-1.5 rounded-xl bg-slate-200 hover:bg-white text-slate-900 text-xs font-black cursor-pointer"
            >
              COMPARTIR
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="px-3 py-1.5 rounded-xl bg-rose-600/20 border border-rose-500/40 text-rose-400 hover:bg-rose-600/30 text-xs font-black cursor-pointer"
            >
              SALIR
            </button>
          </div>
        </div>

        <div className="md:hidden flex items-center justify-around border-t border-slate-800/50 px-2 py-2 gap-1">
          {[
            { id: 'panel', label: 'Panel' },
            { id: 'catalogo', label: 'Catálogo' },
            { id: 'pedidos', label: `Pedidos (${pedidos.length})` },
            { id: 'configuracion', label: 'Config.' }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPestana(tab.id)}
              className={`flex-1 py-1.5 rounded-lg text-[11px] font-black cursor-pointer ${
                pestana === tab.id ? tema.botonPrimario : 'text-slate-400'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 border border-slate-700 text-white text-xs font-black px-4 py-2.5 rounded-xl shadow-xl">
          {toast}
        </div>
      )}

      <div className="max-w-7xl mx-auto px-3 sm:px-4 py-4 sm:py-6 space-y-6">
        <div className="bg-slate-900 text-white rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-lg border border-slate-800">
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

        {(pestana === 'panel' || pestana === 'catalogo') && (
          <>
            <section className="relative w-full h-36 sm:h-52 md:h-60 rounded-3xl overflow-hidden bg-slate-900 border border-slate-800">
              <img
                src={sesion.bannerUrl || BANNER_POR_DEFECTO}
                alt="Banner Demo"
                className="w-full h-full object-cover object-center"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/25 to-transparent flex items-end justify-between p-4 sm:p-6">
                <div>
                  <span className={`text-[10px] font-black uppercase tracking-widest block ${tema.subtituloBanner}`}>
                    {pestana === 'catalogo' ? 'Vista Cliente (QR)' : 'Tienda de Prueba (1 hora)'}
                  </span>
                  <h1 className="text-xl sm:text-3xl font-black text-white">
                    {sesion.nombreComercio}
                  </h1>
                </div>
                {pestana === 'panel' && (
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
                )}
              </div>
            </section>

            <CategoryNav
              categorias={categoriasParaNav}
              categoriaSeleccionada={filtroCat}
              onSelectCategoria={setFiltroCat}
              onAddCategory={() => setModalCatOpen(true)}
              onDeleteCategory={handleEliminarCategoria}
              vistaAdmin={pestana === 'panel'}
              tema={tema}
            />

            <div className={`border rounded-3xl p-3.5 shadow-xs ${cardClass}`}>
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar producto en la tienda demo (nombre, rubro o código)..."
                className={inputClass}
              />
            </div>

            {pestana === 'panel' && (
              <div className={`border-2 ${tema.bordeDestacado} rounded-3xl p-4 sm:p-5 space-y-4 shadow-md ${cardClass}`}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-black">
                      Gestión de Catálogo Demo ({filtroCat})
                    </h2>
                    <p className="text-xs text-slate-400">
                      Probá agregar categorías, productos con variantes, Outlet y Relámpago.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAbrirNuevoProducto}
                    disabled={categoriasEditables.length === 0}
                    className={`font-black px-5 py-3 rounded-2xl text-xs uppercase tracking-wider cursor-pointer ${
                      categoriasEditables.length === 0
                        ? 'bg-slate-700 text-slate-400 cursor-not-allowed'
                        : tema.botonPrimario
                    }`}
                  >
                    + Agregar Producto
                  </button>
                </div>
              </div>
            )}

            {pestana === 'catalogo' && carritoDemo.length > 0 && (
              <div className={`border-2 ${tema.bordeDestacado} rounded-3xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${cardClass}`}>
                <div className="text-sm font-bold">
                  Carrito demo: {carritoDemo.reduce((a, i) => a + i.cantidad, 0)} ítems ·{' '}
                  <span className={tema.textoDestacado || 'text-amber-400'}>
                    {formatearARS(carritoDemo.reduce((a, i) => a + i.cantidad * i.precioUnitario, 0))}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleCrearPedidoDemo('envio_domicilio')}
                    className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${tema.botonPrimario}`}
                  >
                    Enviar a Armado (Domicilio)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCrearPedidoDemo('retiro_comercio')}
                    className="px-4 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-xs font-black cursor-pointer"
                  >
                    Enviar a Armado (Retiro)
                  </button>
                </div>
              </div>
            )}

            {relampagoActivo && productosRelampago.length > 0 && (
              <section className="bg-orange-950/30 border-2 border-orange-500/50 rounded-3xl p-4 sm:p-5 space-y-4">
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
                      vistaAdmin={pestana === 'panel'}
                      relampagoActivo={relampagoActivo}
                      modoSeccion="relampago"
                      tema={tema}
                      onEditProduct={handleEditarProducto}
                      onDeleteProduct={handleEliminarProducto}
                      onToggleOutlet={handleToggleOutlet}
                      onToggleRelampago={handleToggleRelampago}
                      onTogglePorPedido={handleTogglePorPedido}
                      onAddToCart={handleAgregarCarritoDemo}
                    />
                  ))}
                </div>
              </section>
            )}

            {productosOutlet.length > 0 && (
              <section className={`border-2 rounded-3xl p-4 sm:p-5 space-y-4 ${cardClass}`}>
                <h2 className="text-sm font-black uppercase tracking-wider">🏷️ Outlet</h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  {productosOutlet.map((product) => (
                    <ProductCard
                      key={`out-${product.id}`}
                      product={product}
                      vistaAdmin={pestana === 'panel'}
                      relampagoActivo={relampagoActivo}
                      modoSeccion="outlet"
                      tema={tema}
                      onEditProduct={handleEditarProducto}
                      onDeleteProduct={handleEliminarProducto}
                      onToggleOutlet={handleToggleOutlet}
                      onToggleRelampago={handleToggleRelampago}
                      onTogglePorPedido={handleTogglePorPedido}
                      onAddToCart={handleAgregarCarritoDemo}
                    />
                  ))}
                </div>
              </section>
            )}

            <section className="space-y-4">
              <h2 className="text-sm font-black uppercase tracking-wider">
                {filtroCat === 'Todos' ? 'Todos los Productos' : `Categoría: ${filtroCat}`}
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {filtrados.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    vistaAdmin={pestana === 'panel'}
                    relampagoActivo={relampagoActivo}
                    modoSeccion="general"
                    tema={tema}
                    onEditProduct={handleEditarProducto}
                    onDeleteProduct={handleEliminarProducto}
                    onToggleOutlet={handleToggleOutlet}
                    onToggleRelampago={handleToggleRelampago}
                    onTogglePorPedido={handleTogglePorPedido}
                    onAddToCart={handleAgregarCarritoDemo}
                  />
                ))}
              </div>
            </section>
          </>
        )}

        {pestana === 'pedidos' && (
          <section className="space-y-4">
            <h2 className="text-xl font-black">Armado de pedidos (vista unificada)</h2>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-3">
                <div className={`border rounded-2xl p-3 font-black text-sm ${cardClass}`}>
                  Envíos a domicilio ({pedidosDomicilio.length})
                </div>
                {pedidosDomicilio.map((ped) => (
                  <article key={ped.id} className={`border rounded-2xl p-4 space-y-3 ${cardClass}`}>
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-black text-sm">{ped.codigo}</div>
                        <div className="text-xs font-bold">{ped.cliente?.nombre}</div>
                        <div className="text-[11px] text-slate-400">{ped.cliente?.direccion}</div>
                      </div>
                      <div className="font-black text-sm">{formatearARS(ped.total)}</div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {ESTADOS_PEDIDO.map((est) => (
                        <button
                          key={est.id}
                          type="button"
                          onClick={() => handleCambiarEstadoPedido(ped.id, est.id)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                            ped.estado === est.id
                              ? tema.botonPrimario
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {est.label}
                        </button>
                      ))}
                    </div>
                  </article>
                ))}
              </div>

              <div className="space-y-3">
                <div className={`border rounded-2xl p-3 font-black text-sm ${cardClass}`}>
                  Retiros en comercio ({pedidosRetiro.length})
                </div>
                {pedidosRetiro.map((ped) => (
                  <article key={ped.id} className={`border rounded-2xl p-4 space-y-3 ${cardClass}`}>
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-black text-sm">{ped.codigo}</div>
                        <div className="text-xs font-bold">{ped.cliente?.nombre}</div>
                        <div className="text-[11px] text-slate-400">Retira por mostrador</div>
                      </div>
                      <div className="font-black text-sm">{formatearARS(ped.total)}</div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {ESTADOS_PEDIDO.map((est) => (
                        <button
                          key={est.id}
                          type="button"
                          onClick={() => handleCambiarEstadoPedido(ped.id, est.id)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                            ped.estado === est.id
                              ? tema.botonPrimario
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {est.label}
                        </button>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

        {pestana === 'configuracion' && (
          <section className={`max-w-3xl border rounded-3xl p-6 space-y-5 ${cardClass}`}>
            <h2 className="text-xl font-black">Configuración del comercio (Demo)</h2>
            <div>
              <label className="block text-xs font-bold text-slate-400 mb-1">
                Nombre del comercio
              </label>
              <input
                type="text"
                value={sesion.nombreComercio || ''}
                onChange={(e) =>
                  persistir((prev) => ({ ...prev, nombreComercio: e.target.value }))
                }
                className={inputClass}
              />
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-400">Color de tema</div>
              <div className="flex flex-wrap gap-2">
                {LISTA_TEMAS_COMERCIO.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => persistir((prev) => ({ ...prev, colorTema: t.id }))}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black border cursor-pointer ${
                      tema.id === t.id
                        ? `bg-slate-900 text-white border-slate-700 ring-2 ${t.anilloActivo}`
                        : 'bg-slate-800/60 text-slate-300 border-slate-700'
                    }`}
                  >
                    <span className={`w-3 h-3 rounded-full ${t.swatchClass}`} />
                    {t.nombre}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-4 border-t border-slate-800">
              <div>
                <div className="text-sm font-bold">Modo claro / oscuro</div>
                <div className="text-xs text-slate-400">
                  Aplica en toda la tienda demo y se guarda localmente.
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const sig = esOscuro ? 'light' : 'dark';
                  setModoTema(sig);
                  persistir((prev) => ({ ...prev, modoTema: sig }));
                }}
                className={`px-4 py-2 rounded-xl text-xs font-black uppercase cursor-pointer ${tema.botonPrimario}`}
              >
                {esOscuro ? 'Cambiar a Claro' : 'Cambiar a Oscuro'}
              </button>
            </div>
          </section>
        )}
      </div>

      {modalBannerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`rounded-3xl max-w-md w-full p-6 shadow-2xl relative space-y-4 border ${cardClass}`}>
            <button
              type="button"
              onClick={() => setModalBannerOpen(false)}
              className="absolute top-4 right-4 bg-slate-800 text-white w-8 h-8 rounded-full font-bold cursor-pointer"
            >
              ✕
            </button>
            <h3 className="text-lg font-black">Cambiar Banner (Demo)</h3>
            <form onSubmit={handleGuardarBanner} className="space-y-3 text-xs font-bold">
              <input type="file" accept="image/*" onChange={handleBannerArchivo} className="w-full" />
              <input
                type="text"
                value={bannerUrlInput}
                onChange={(e) => setBannerUrlInput(e.target.value)}
                placeholder="O pegá una URL de imagen..."
                className={inputClass}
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

      {modalCatOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`rounded-3xl max-w-sm w-full p-6 shadow-2xl relative space-y-4 border ${cardClass}`}>
            <button
              type="button"
              onClick={() => setModalCatOpen(false)}
              className="absolute top-4 right-4 bg-slate-800 text-white w-8 h-8 rounded-full font-bold cursor-pointer"
            >
              ✕
            </button>
            <h3 className="text-lg font-black">Nueva Categoría (Demo)</h3>
            <form onSubmit={handleCrearCategoria} className="space-y-3">
              <input
                type="text"
                required
                value={nuevaCat}
                onChange={(e) => setNuevaCat(e.target.value)}
                placeholder="Ej: Bebidas, Deportes..."
                className={inputClass}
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

      {modalProdOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`rounded-3xl max-w-md w-full p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto space-y-3 border ${cardClass}`}>
            <button
              type="button"
              onClick={() => setModalProdOpen(false)}
              className="absolute top-4 right-4 bg-slate-800 text-white w-8 h-8 rounded-full font-bold cursor-pointer"
            >
              ✕
            </button>
            <h3 className="text-lg font-black">
              {productoEditandoId ? 'Editar Producto (Demo)' : 'Nuevo Producto (Demo)'}
            </h3>
            <form onSubmit={handleGuardarProducto} className="space-y-3 text-xs font-bold">
              <select
                required
                value={nuevoProd.categoria}
                onChange={(e) => setNuevoProd({ ...nuevoProd, categoria: e.target.value })}
                className={inputClass}
              >
                {categoriasEditables.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <input
                type="text"
                required
                value={nuevoProd.nombre}
                onChange={(e) => setNuevoProd({ ...nuevoProd, nombre: e.target.value })}
                placeholder="Nombre del producto"
                className={inputClass}
              />

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  required
                  min="0"
                  value={nuevoProd.precioOferta}
                  onChange={(e) => setNuevoProd({ ...nuevoProd, precioOferta: e.target.value })}
                  placeholder="Precio oferta (ARS)"
                  className={inputClass}
                />
                <select
                  value={nuevoProd.disponibilidad}
                  onChange={(e) => setNuevoProd({ ...nuevoProd, disponibilidad: e.target.value })}
                  className={inputClass}
                >
                  <option value="normal">Normal</option>
                  <option value="con_stock">Con stock</option>
                  <option value="por_pedido">Por pedido</option>
                </select>
              </div>

              {nuevoProd.disponibilidad === 'con_stock' && !nuevoProd.usaTalles && (
                <input
                  type="number"
                  min="0"
                  value={nuevoProd.stock}
                  onChange={(e) => setNuevoProd({ ...nuevoProd, stock: e.target.value })}
                  placeholder="Stock disponible"
                  className={inputClass}
                />
              )}

              {nuevoProd.disponibilidad === 'por_pedido' && (
                <input
                  type="text"
                  value={nuevoProd.demoraPedido}
                  onChange={(e) => setNuevoProd({ ...nuevoProd, demoraPedido: e.target.value })}
                  placeholder="Demora estimada (ej: 48 hs)"
                  className={inputClass}
                />
              )}

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={nuevoProd.usaTalles}
                  onChange={(e) => setNuevoProd({ ...nuevoProd, usaTalles: e.target.checked })}
                />
                <span>Usar talles / variantes con stock y precio propio</span>
              </label>

              {nuevoProd.usaTalles && (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={nuevoProd.tallesInput}
                    onChange={(e) => setNuevoProd({ ...nuevoProd, tallesInput: e.target.value })}
                    placeholder="Variantes separadas por coma (ej: 38, 40, 42 o Simple, Doble)"
                    className={inputClass}
                  />
                  {tallesForm.length > 0 && (
                    <div className="grid grid-cols-2 gap-2">
                      {tallesForm.map((t) => (
                        <div key={t} className="bg-slate-800/60 p-2 rounded-xl space-y-1">
                          <div className="text-[10px] uppercase">{t}</div>
                          <input
                            type="number"
                            min="0"
                            value={nuevoProd.stockPorTalle?.[t] ?? ''}
                            onChange={(e) =>
                              setNuevoProd((prev) => ({
                                ...prev,
                                stockPorTalle: { ...(prev.stockPorTalle || {}), [t]: e.target.value }
                              }))
                            }
                            placeholder="Stock"
                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <select
                value={nuevoProd.tipoPromo}
                onChange={(e) => setNuevoProd({ ...nuevoProd, tipoPromo: e.target.value })}
                className={inputClass}
              >
                <option value="oferta">Oferta normal</option>
                <option value="outlet">Outlet</option>
                <option value="relampago_contado">Relámpago · Contado</option>
              </select>

              {nuevoProd.tipoPromo === 'outlet' && (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min="0"
                    value={nuevoProd.precioOutlet}
                    onChange={(e) => setNuevoProd({ ...nuevoProd, precioOutlet: e.target.value })}
                    placeholder="Precio Outlet"
                    className={inputClass}
                  />
                  <input
                    type="text"
                    value={nuevoProd.motivoOutlet}
                    onChange={(e) => setNuevoProd({ ...nuevoProd, motivoOutlet: e.target.value })}
                    placeholder="Motivo Outlet"
                    className={inputClass}
                  />
                </div>
              )}

              {nuevoProd.tipoPromo === 'relampago_contado' && (
                <input
                  type="number"
                  min="0"
                  value={nuevoProd.precioRelampago}
                  onChange={(e) => setNuevoProd({ ...nuevoProd, precioRelampago: e.target.value })}
                  placeholder="Precio Relámpago"
                  className={inputClass}
                />
              )}

              <input
                type="file"
                accept="image/*"
                multiple
                onChange={handleImagenesProducto}
                className="w-full"
              />

              <textarea
                rows={2}
                value={nuevoProd.descripcion}
                onChange={(e) => setNuevoProd({ ...nuevoProd, descripcion: e.target.value })}
                placeholder="Descripción breve"
                className={inputClass}
              />

              <button
                type="submit"
                className={`w-full py-3 rounded-2xl font-black uppercase cursor-pointer ${tema.botonPrimario}`}
              >
                {productoEditandoId ? 'Guardar Cambios' : 'Crear Producto'}
              </button>
            </form>
          </div>
        </div>
      )}

      {modalOutletProd && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`rounded-3xl max-w-sm w-full p-6 shadow-2xl relative space-y-4 border ${cardClass}`}>
            <button
              type="button"
              onClick={() => setModalOutletProd(null)}
              className="absolute top-4 right-4 bg-slate-800 text-white w-8 h-8 rounded-full font-bold cursor-pointer"
            >
              ✕
            </button>
            <h3 className="text-lg font-black">Configurar Outlet</h3>
            <form onSubmit={handleConfirmarOutlet} className="space-y-3 text-xs font-bold">
              <input
                type="number"
                required
                min="0"
                value={precioOutletInput}
                onChange={(e) => setPrecioOutletInput(e.target.value)}
                placeholder="Precio Outlet"
                className={inputClass}
              />
              <input
                type="text"
                value={motivoOutletInput}
                onChange={(e) => setMotivoOutletInput(e.target.value)}
                placeholder="Motivo (ej: Última unidad)"
                className={inputClass}
              />
              <button
                type="submit"
                className={`w-full py-3 rounded-2xl font-black uppercase cursor-pointer ${tema.botonPrimario}`}
              >
                Aplicar Outlet
              </button>
            </form>
          </div>
        </div>
      )}

      {modalRelampagoProd && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`rounded-3xl max-w-sm w-full p-6 shadow-2xl relative space-y-4 border ${cardClass}`}>
            <button
              type="button"
              onClick={() => setModalRelampagoProd(null)}
              className="absolute top-4 right-4 bg-slate-800 text-white w-8 h-8 rounded-full font-bold cursor-pointer"
            >
              ✕
            </button>
            <h3 className="text-lg font-black">Activar Oferta Relámpago</h3>
            <form onSubmit={handleConfirmarRelampago} className="space-y-3 text-xs font-bold">
              <input
                type="number"
                required
                min="0"
                value={precioRelampagoInput}
                onChange={(e) => setPrecioRelampagoInput(e.target.value)}
                placeholder="Precio contado relámpago"
                className={inputClass}
              />
              <input
                type="text"
                value={duracionModalHHMM}
                onChange={(e) => setDuracionModalHHMM(e.target.value)}
                placeholder="Duración HH:MM (ej: 01:00)"
                className={inputClass}
              />
              <button
                type="submit"
                className={`w-full py-3 rounded-2xl font-black uppercase cursor-pointer ${tema.botonPrimario}`}
              >
                Activar Relámpago
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Demo;
