// src/utils/demoStore.js

export const CLAVE_DEMO_STORAGE = 'valhalla_demo_sesion_v1';
export const CLAVE_TEMA_DEMO_STORAGE = 'valhalla_demo_tema_v1';
export const DURACION_DEMO_MS = 60 * 60 * 1000; // 1 hora

// Alineado con la paleta de temas del comercio (incluye 'amber' como en la versión final)
export const TEMAS_PERMITIDOS = ['emerald', 'amber', 'fuchsia', 'ocean', 'slate'];
export const MODOS_TEMA = ['light', 'dark'];

export const CATEGORIAS_DEMO_MULTI_RUBRO = [
  { id: 'cat-ferreteria', nombre: 'Ferretería' },
  { id: 'cat-remeras', nombre: 'Remeras' },
  { id: 'cat-pantalones', nombre: 'Pantalones' },
  { id: 'cat-zapatillas', nombre: 'Zapatillas' },
  { id: 'cat-hamburguesas', nombre: 'Hamburguesas' },
  { id: 'cat-accesorios', nombre: 'Accesorios' }
];

export const generarIdDemo = (prefijo = 'demo') =>
  `${prefijo}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export const redondearA100 = (valor) => {
  const num = Number(valor);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num / 100) * 100;
};

export const normalizarTexto = (valor = '') =>
  String(valor)
    .trim()
    .replace(/\s+/g, ' ');

export const normalizarStockPorTalle = (talles = [], stockPorTalle = null, fallbackStock = 0) => {
  if (!Array.isArray(talles) || talles.length === 0) return null;
  const mapa = {};
  for (const talle of talles) {
    const clave = String(talle).trim();
    if (!clave) continue;
    const raw =
      stockPorTalle && Object.prototype.hasOwnProperty.call(stockPorTalle, clave)
        ? Number(stockPorTalle[clave])
        : Number(fallbackStock);
    mapa[clave] = Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 0;
  }
  return Object.keys(mapa).length > 0 ? mapa : null;
};

export const normalizarPrecioPorTalle = (talles = [], precioPorTalle = null, precioBase = 0) => {
  if (!Array.isArray(talles) || talles.length === 0) return null;
  const baseRedondeada = redondearA100(precioBase);
  const mapa = {};
  for (const talle of talles) {
    const clave = String(talle).trim();
    if (!clave) continue;
    const raw =
      precioPorTalle && Object.prototype.hasOwnProperty.call(precioPorTalle, clave)
        ? precioPorTalle[clave]
        : baseRedondeada;
    const redondeado = redondearA100(raw);
    mapa[clave] = redondeado > 0 ? redondeado : baseRedondeada;
  }
  return Object.keys(mapa).length > 0 ? mapa : null;
};

export const calcularStockTotalProducto = (producto) => {
  if (!producto) return 0;
  if (producto.usaTalles && producto.stockPorTalle && typeof producto.stockPorTalle === 'object') {
    return Object.values(producto.stockPorTalle).reduce((acc, cant) => {
      const n = Number(cant);
      return acc + (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
    }, 0);
  }
  const n = Number(producto.stock);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

export const normalizarProductoDemo = (producto = {}) => {
  const talles = Array.isArray(producto.talles)
    ? producto.talles.map((t) => String(t).trim()).filter(Boolean)
    : [];
  const usaTalles = Boolean(producto.usaTalles) && talles.length > 0;
  const precioOferta = redondearA100(producto.precioOferta ?? producto.precio ?? 0);
  const precioAnterior = redondearA100(producto.precioAnterior ?? 0);
  const stockPorTalle = usaTalles
    ? normalizarStockPorTalle(talles, producto.stockPorTalle, producto.stock ?? 0)
    : null;
  const precioPorTalle = usaTalles
    ? normalizarPrecioPorTalle(talles, producto.precioPorTalle, precioOferta)
    : null;

  const imagenes =
    Array.isArray(producto.imagenes) && producto.imagenes.length > 0
      ? producto.imagenes.filter(Boolean)
      : [producto.imagen || '/StoreGladius.png'];

  const enRelampago = Boolean(producto.enRelampago);
  const enOutlet = Boolean(producto.enOutlet);
  const soloContado = Boolean(producto.soloContado);

  const precioRelampago = enRelampago
    ? redondearA100(producto.precioRelampago ?? precioOferta)
    : null;
  const precioOutlet = enOutlet
    ? redondearA100(producto.precioOutlet ?? precioOferta)
    : null;

  const fichaTecnica = Array.isArray(producto.fichaTecnica)
    ? producto.fichaTecnica
        .map((item) => ({
          clave: normalizarTexto(item?.clave || ''),
          valor: normalizarTexto(item?.valor || '')
        }))
        .filter((item) => item.clave && item.valor)
    : [];

  const productoBase = {
    id: producto.id || generarIdDemo('prod'),
    codigo: normalizarTexto(producto.codigo || ''),
    nombre: normalizarTexto(producto.nombre || 'Producto sin nombre'),
    categoria: normalizarTexto(producto.categoria || 'Ferretería'),
    precioAnterior,
    precioOferta,
    imagen: imagenes[0],
    imagenes,
    descripcion: normalizarTexto(producto.descripcion || ''),
    fichaTecnica,
    tipoPromo:
      producto.tipoPromo ||
      (enOutlet ? 'outlet' : enRelampago ? 'relampago_contado' : 'oferta'),
    enRelampago,
    enOutlet,
    etiqueta: normalizarTexto(
      producto.etiqueta ||
        (enOutlet
          ? 'OUTLET'
          : enRelampago && soloContado
            ? 'RELÁMPAGO · CONTADO'
            : enRelampago
              ? 'RELÁMPAGO'
              : 'OFERTA')
    ),
    soloContado,
    precioRelampago,
    precioOutlet,
    motivoOutlet: enOutlet ? normalizarTexto(producto.motivoOutlet || '') : '',
    usaTalles,
    talles,
    variantes: talles,
    stockPorTalle,
    precioPorTalle,
    demoraPedido: normalizarTexto(producto.demoraPedido || ''),
    activo: producto.activo !== false
  };

  const stock = calcularStockTotalProducto({
    ...productoBase,
    stock: producto.stock ?? 0
  });

  const disponibilidad =
    producto.disponibilidad === 'sin_stock' || stock <= 0 ? 'sin_stock' : 'con_stock';

  return {
    ...productoBase,
    stock,
    disponibilidad
  };
};

export const normalizarPedidoDemo = (pedido = {}) => {
  // Flujo unificado en Armado (sin vista ni ruta separada de Sucursal):
  // tipoEntrega: 'envio_domicilio' | 'retiro_comercio'
  const tipoEntrega =
    pedido.tipoEntrega === 'retiro_comercio' || pedido.tipoEntrega === 'sucursal'
      ? 'retiro_comercio'
      : 'envio_domicilio';

  const estado = ['pendiente', 'en_armado', 'listo', 'entregado', 'cancelado'].includes(pedido.estado)
    ? pedido.estado
    : 'pendiente';

  const items = Array.isArray(pedido.items)
    ? pedido.items.map((item) => ({
        id: item.id || generarIdDemo('item'),
        productoId: item.productoId || '',
        nombre: normalizarTexto(item.nombre || 'Producto'),
        talle: item.talle ? String(item.talle) : null,
        cantidad: Math.max(1, Number(item.cantidad) || 1),
        precioUnitario: redondearA100(item.precioUnitario ?? 0),
        soloContado: Boolean(item.soloContado)
      }))
    : [];

  const total = items.reduce((acc, it) => acc + it.cantidad * it.precioUnitario, 0);

  return {
    id: pedido.id || generarIdDemo('ped'),
    codigo: pedido.codigo || `DEMO-${String(Math.floor(1000 + Math.random() * 9000))}`,
    creadoEn: Number(pedido.creadoEn) || Date.now(),
    cliente: {
      nombre: normalizarTexto(pedido.cliente?.nombre || 'Cliente Demo'),
      telefono: normalizarTexto(pedido.cliente?.telefono || ''),
      direccion:
        tipoEntrega === 'envio_domicilio'
          ? normalizarTexto(pedido.cliente?.direccion || '')
          : ''
    },
    tipoEntrega,
    estado,
    metodoPago: normalizarTexto(pedido.metodoPago || 'Efectivo / Transferencia'),
    items,
    total: redondearA100(pedido.total ?? total),
    notas: normalizarTexto(pedido.notas || '')
  };
};

export const crearSesionDemoInicial = () => {
  const ahora = Date.now();
  const colorTema = 'amber';
  const modoTema = 'dark';

  const categorias = CATEGORIAS_DEMO_MULTI_RUBRO.map((c) => ({ ...c }));

  const productos = [
    // 1. Ferretería · Oferta Relámpago (sin talles de ropa)
    normalizarProductoDemo({
      id: 'prod-ferreteria-taladro',
      codigo: 'FER-TAL-20V',
      nombre: 'Taladro Percutor Inalámbrico 20V',
      categoria: 'Ferretería',
      precioAnterior: 195000,
      precioOferta: 165000,
      imagen: '/StoreGladius.png',
      imagenes: ['/StoreGladius.png'],
      descripcion: 'Ideal para obra y hogar, listo para entrega inmediata.',
      fichaTecnica: [
        { clave: 'Rubro', valor: 'Ferretería' },
        { clave: 'Voltaje', valor: '20V Brushless' },
        { clave: 'Mandril', valor: '13 mm metálico' },
        { clave: 'Garantía', valor: '12 meses' }
      ],
      tipoPromo: 'relampago_contado',
      enRelampago: true,
      enOutlet: false,
      etiqueta: 'RELÁMPAGO · CONTADO',
      soloContado: true,
      precioRelampago: 149000,
      precioOutlet: null,
      motivoOutlet: '',
      disponibilidad: 'con_stock',
      usaTalles: false,
      talles: [],
      stock: 7,
      demoraPedido: ''
    }),

    // 2. Ferretería · Outlet
    normalizarProductoDemo({
      id: 'prod-ferreteria-llaves',
      codigo: 'FER-LLV-12',
      nombre: 'Juego Llaves Combinadas x12',
      categoria: 'Ferretería',
      precioAnterior: 68000,
      precioOferta: 54000,
      imagen: '/StoreGladius.png',
      imagenes: ['/StoreGladius.png'],
      descripcion: 'Acero cromo-vanadio con estuche enrollable.',
      fichaTecnica: [
        { clave: 'Rubro', valor: 'Ferretería' },
        { clave: 'Medidas', valor: '8 mm a 24 mm' },
        { clave: 'Material', valor: 'Cr-V templado' }
      ],
      tipoPromo: 'outlet',
      enRelampago: false,
      enOutlet: true,
      etiqueta: 'OUTLET',
      soloContado: false,
      precioRelampago: null,
      precioOutlet: 42000,
      motivoOutlet: 'Caja exterior abollada · producto nuevo',
      disponibilidad: 'con_stock',
      usaTalles: false,
      stock: 6
    }),

    // 3. Remeras · Talles numéricos (38, 40, 42, 44)
    normalizarProductoDemo({
      id: 'prod-remera-oversize',
      codigo: 'REM-OVR-240',
      nombre: 'Remera Oversize Algodón 240g',
      categoria: 'Remeras',
      precioAnterior: 36000,
      precioOferta: 28000,
      imagen: '/StoreGladius.png',
      imagenes: ['/StoreGladius.png'],
      descripcion: 'Corte boxy fit con numeración 38 a 44, precio y stock por talle.',
      fichaTecnica: [
        { clave: 'Rubro', valor: 'Indumentaria' },
        { clave: 'Tela', valor: 'Jersey peinado 24/1' },
        { clave: 'Costura', valor: 'Reforzada hombro a hombro' }
      ],
      tipoPromo: 'oferta',
      enRelampago: false,
      enOutlet: false,
      etiqueta: 'OFERTA',
      soloContado: false,
      disponibilidad: 'con_stock',
      usaTalles: true,
      talles: ['38', '40', '42', '44'],
      stockPorTalle: { '38': 3, '40': 5, '42': 4, '44': 2 },
      precioPorTalle: { '38': 28000, '40': 28000, '42': 30000, '44': 32000 }
    }),

    // 4. Pantalones · Talles en letras (S, M, L, XL)
    normalizarProductoDemo({
      id: 'prod-pantalon-cargo',
      codigo: 'PAN-CRG-RIP',
      nombre: 'Pantalón Cargo Jogger Ripstop',
      categoria: 'Pantalones',
      precioAnterior: 72000,
      precioOferta: 59000,
      imagen: '/StoreGladius.png',
      imagenes: ['/StoreGladius.png'],
      descripcion: 'Bolsillos fuelle, cintura elastizada y talles en letras.',
      fichaTecnica: [
        { clave: 'Rubro', valor: 'Indumentaria' },
        { clave: 'Composición', valor: 'Algodón / Ripstop' },
        { clave: 'Bolsillos', valor: '6 bolsillos utilitarios' }
      ],
      tipoPromo: 'oferta',
      enRelampago: false,
      enOutlet: false,
      etiqueta: 'OFERTA',
      soloContado: false,
      disponibilidad: 'con_stock',
      usaTalles: true,
      talles: ['S', 'M', 'L', 'XL'],
      stockPorTalle: { S: 2, M: 4, L: 3, XL: 2 },
      precioPorTalle: { S: 59000, M: 59000, L: 61000, XL: 63000 }
    }),

    // 5. Zapatillas · Oferta Relámpago + talles numéricos 36, 38, 40
    normalizarProductoDemo({
      id: 'prod-zapa-runner',
      codigo: 'ZAP-RUN-01',
      nombre: 'Zapatillas Urbanas Runner',
      categoria: 'Zapatillas',
      precioAnterior: 110000,
      precioOferta: 85000,
      imagen: '/StoreGladius.png',
      imagenes: ['/StoreGladius.png'],
      descripcion: 'Entresuela EVA de alta amortiguación para uso diario.',
      fichaTecnica: [
        { clave: 'Rubro', valor: 'Calzado' },
        { clave: 'Capellada', valor: 'Mesh respirable' },
        { clave: 'Suela', valor: 'Goma antideslizante' }
      ],
      tipoPromo: 'relampago_contado',
      enRelampago: true,
      enOutlet: false,
      etiqueta: 'RELÁMPAGO · CONTADO',
      soloContado: true,
      precioRelampago: 69900,
      precioOutlet: null,
      disponibilidad: 'con_stock',
      usaTalles: true,
      talles: ['36', '38', '40'],
      stockPorTalle: { '36': 3, '38': 4, '40': 5 },
      precioPorTalle: { '36': 69900, '38': 69900, '40': 71900 }
    }),

    // 6. Hamburguesas · Variantes Simple, Doble, Triple
    normalizarProductoDemo({
      id: 'prod-hamburguesa-smash',
      codigo: 'HAM-SMH-DBL',
      nombre: 'Hamburguesa Smash Cheddar',
      categoria: 'Hamburguesas',
      precioAnterior: 16500,
      precioOferta: 14500,
      imagen: '/StoreGladius.png',
      imagenes: ['/StoreGladius.png'],
      descripcion: 'Medallón smash, cheddar fundido, bacon ahumado y papas.',
      fichaTecnica: [
        { clave: 'Rubro', valor: 'Gastronomía' },
        { clave: 'Carne', valor: 'Blend vacuno' },
        { clave: 'Acompañamiento', valor: 'Papas fritas crocantes' },
        { clave: 'Preparación', valor: '15 min aprox.' }
      ],
      tipoPromo: 'oferta',
      enRelampago: false,
      enOutlet: false,
      etiqueta: 'OFERTA',
      soloContado: false,
      disponibilidad: 'con_stock',
      usaTalles: true,
      talles: ['Simple', 'Doble', 'Triple'],
      stockPorTalle: { Simple: 15, Doble: 20, Triple: 10 },
      precioPorTalle: { Simple: 12000, Doble: 14500, Triple: 17900 },
      demoraPedido: '15 min'
    }),

    // 7. Accesorios · Outlet
    normalizarProductoDemo({
      id: 'prod-gorra-outlet',
      codigo: 'ACC-GOR-03',
      nombre: 'Gorra Classic Bordada',
      categoria: 'Accesorios',
      precioAnterior: 24000,
      precioOferta: 18000,
      imagen: '/StoreGladius.png',
      imagenes: ['/StoreGladius.png'],
      descripcion: 'Visera curva y regulación metálica trasera.',
      fichaTecnica: [
        { clave: 'Rubro', valor: 'Accesorios' },
        { clave: 'Ajuste', valor: 'Hebilla metálica' },
        { clave: 'Estado', valor: 'Últimas unidades' }
      ],
      tipoPromo: 'outlet',
      enRelampago: false,
      enOutlet: true,
      etiqueta: 'OUTLET',
      soloContado: false,
      precioRelampago: null,
      precioOutlet: 12000,
      motivoOutlet: 'Última unidad de exhibición',
      disponibilidad: 'con_stock',
      usaTalles: false,
      stock: 1
    })
  ];

  const pedidos = [
    normalizarPedidoDemo({
      id: 'ped-demo-1001',
      codigo: 'DEMO-1001',
      creadoEn: ahora - 20 * 60 * 1000,
      cliente: {
        nombre: 'Martín Gómez',
        telefono: '1155550101',
        direccion: 'Av. Mitre 1450, Bernal Oeste'
      },
      tipoEntrega: 'envio_domicilio',
      estado: 'pendiente',
      metodoPago: 'Transferencia',
      items: [
        {
          id: 'item-1',
          productoId: 'prod-ferreteria-taladro',
          nombre: 'Taladro Percutor Inalámbrico 20V',
          talle: null,
          cantidad: 1,
          precioUnitario: 149000,
          soloContado: true
        }
      ],
      notas: 'Timbre 2B'
    }),
    normalizarPedidoDemo({
      id: 'ped-demo-1002',
      codigo: 'DEMO-1002',
      creadoEn: ahora - 10 * 60 * 1000,
      cliente: {
        nombre: 'Lucía Fernández',
        telefono: '1155550102',
        direccion: ''
      },
      tipoEntrega: 'retiro_comercio',
      estado: 'en_armado',
      metodoPago: 'Efectivo',
      items: [
        {
          id: 'item-2',
          productoId: 'prod-hamburguesa-smash',
          nombre: 'Hamburguesa Smash Cheddar',
          talle: 'Doble',
          cantidad: 2,
          precioUnitario: 14500,
          soloContado: false
        }
      ],
      notas: 'Sin cebolla · Retira por mostrador'
    })
  ];

  return {
    version: 5,
    expiresAt: ahora + DURACION_DEMO_MS,
    nombreComercio: 'Valhalla Store',
    subtituloComercio: 'STORE DIGITAL · MULTI-RUBRO',
    bannerUrl: '/StoreGladius.png',
    colorTema,
    modoTema,
    permitirCambioTemaCliente: true,
    relampagoExpiraEn: ahora + 45 * 60 * 1000,
    categorias,
    productos,
    pedidos,
    configuracion: {
      mostrarCuotas: true,
      redondearCien: true,
      flujoArmadoUnificado: true
    }
  };
};

const tieneCategoriasObsoletas = (categorias = []) => {
  const nombres = new Set(categorias.map((c) => normalizarTexto(c?.nombre || '').toLowerCase()));
  return (
    nombres.has('art. cocina') ||
    nombres.has('bebés') ||
    nombres.has('blanquería') ||
    nombres.has('camisetas de fútbol')
  );
};

export const normalizarSesionDemo = (data = {}) => {
  const base = crearSesionDemoInicial();
  const ahora = Date.now();
  const expiresAt = Number(data.expiresAt) || ahora + DURACION_DEMO_MS;

  const colorTema = TEMAS_PERMITIDOS.includes(data.colorTema)
    ? data.colorTema
    : base.colorTema;

  const modoTema = MODOS_TEMA.includes(data.modoTema)
    ? data.modoTema
    : base.modoTema;

  const categoriasRaw = Array.isArray(data.categorias) ? data.categorias : [];
  const versionActual = Number(data.version) || 0;
  const migrarCatalogo =
    versionActual < 5 && (versionActual < 4 || tieneCategoriasObsoletas(categoriasRaw));

  const categorias = migrarCatalogo
    ? base.categorias
    : categoriasRaw.length > 0
      ? categoriasRaw.map((cat, idx) => ({
          id: cat?.id || `cat-demo-${idx + 1}`,
          nombre: normalizarTexto(cat?.nombre || `Categoría ${idx + 1}`)
        }))
      : base.categorias;

  const productos = migrarCatalogo
    ? base.productos
    : Array.isArray(data.productos) && data.productos.length > 0
      ? data.productos.map(normalizarProductoDemo)
      : base.productos;

  const pedidos = Array.isArray(data.pedidos)
    ? data.pedidos.map(normalizarPedidoDemo)
    : base.pedidos;

  return {
    version: 5,
    expiresAt,
    nombreComercio: normalizarTexto(data.nombreComercio || base.nombreComercio),
    subtituloComercio: normalizarTexto(data.subtituloComercio || base.subtituloComercio),
    bannerUrl: normalizarTexto(data.bannerUrl || base.bannerUrl),
    colorTema,
    modoTema,
    permitirCambioTemaCliente: data.permitirCambioTemaCliente !== false,
    relampagoExpiraEn: Number(data.relampagoExpiraEn) || ahora + 45 * 60 * 1000,
    categorias,
    productos,
    pedidos,
    configuracion: {
      mostrarCuotas: data.configuracion?.mostrarCuotas !== false,
      redondearCien: data.configuracion?.redondearCien !== false,
      flujoArmadoUnificado: true
    }
  };
};

export const cargarSesionDemo = () => {
  try {
    const raw = localStorage.getItem(CLAVE_DEMO_STORAGE);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !data.expiresAt || Date.now() >= Number(data.expiresAt)) {
      localStorage.removeItem(CLAVE_DEMO_STORAGE);
      return null;
    }
    return normalizarSesionDemo(data);
  } catch {
    localStorage.removeItem(CLAVE_DEMO_STORAGE);
    return null;
  }
};

export const guardarSesionDemo = (sesion) => {
  try {
    const normalizada = normalizarSesionDemo(sesion);
    localStorage.setItem(CLAVE_DEMO_STORAGE, JSON.stringify(normalizada));
    return true;
  } catch (err) {
    console.warn('No se pudo guardar en localStorage (límite de espacio):', err);
    return false;
  }
};

export const limpiarSesionDemo = () => {
  try {
    localStorage.removeItem(CLAVE_DEMO_STORAGE);
    localStorage.removeItem(CLAVE_TEMA_DEMO_STORAGE);
  } catch {
    // ignorar errores de storage
  }
};

export const aplicarModoTemaDemo = (modoTema = 'dark') => {
  const modoValido = MODOS_TEMA.includes(modoTema) ? modoTema : 'dark';
  try {
    localStorage.setItem(CLAVE_TEMA_DEMO_STORAGE, modoValido);
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.classList.toggle('dark', modoValido === 'dark');
      root.setAttribute('data-theme', modoValido);
    }
  } catch {
    // ignorar errores de storage o DOM
  }
  return modoValido;
};

export const importarCatalogoDemoDesdeFilas = (sesionActual, filas = []) => {
  const sesion = normalizarSesionDemo(sesionActual || crearSesionDemoInicial());
  if (!Array.isArray(filas) || filas.length === 0) {
    return {
      sesion,
      resumen: { creados: 0, actualizados: 0, sinCambios: 0, subas: 0, bajas: 0, categoriasNuevas: 0 }
    };
  }

  const categoriasSet = new Map(sesion.categorias.map((c) => [c.nombre.toLowerCase(), c]));
  let categoriasNuevas = 0;

  const productosPorClave = new Map();
  for (const prod of sesion.productos) {
    const clave = (prod.codigo || prod.nombre).toLowerCase();
    productosPorClave.set(clave, { ...prod });
  }

  let creados = 0;
  let actualizados = 0;
  let sinCambios = 0;
  let subas = 0;
  let bajas = 0;

  for (const fila of filas) {
    const nombre = normalizarTexto(fila?.nombre || '');
    if (!nombre) continue;
    const codigo = normalizarTexto(fila?.codigo || '');
    const clave = (codigo || nombre).toLowerCase();

    const nombreCat = normalizarTexto(fila?.categoria || 'Ferretería');
    const claveCat = nombreCat.toLowerCase();
    if (!categoriasSet.has(claveCat)) {
      const nuevaCat = { id: generarIdDemo('cat'), nombre: nombreCat };
      categoriasSet.set(claveCat, nuevaCat);
      categoriasNuevas += 1;
    }

    const nuevoPrecio = redondearA100(fila?.precio ?? fila?.precioOferta ?? 0);
    const stockNum = Math.max(0, Math.floor(Number(fila?.stock ?? 0) || 0));
    const anterior = productosPorClave.get(clave);

    if (!anterior) {
      const creado = normalizarProductoDemo({
        codigo,
        nombre,
        categoria: nombreCat,
        precioOferta: nuevoPrecio,
        stock: stockNum,
        disponibilidad: stockNum > 0 ? 'con_stock' : 'sin_stock'
      });
      productosPorClave.set(clave, creado);
      creados += 1;
    } else {
      const precioAnteriorRef = anterior.precioOferta || 0;
      if (nuevoPrecio > precioAnteriorRef) subas += 1;
      if (nuevoPrecio > 0 && nuevoPrecio < precioAnteriorRef) bajas += 1;

      const cambioPrecio = nuevoPrecio !== precioAnteriorRef;
      const cambioStock = stockNum !== anterior.stock;
      const cambioCat = nombreCat !== anterior.categoria;

      if (!cambioPrecio && !cambioStock && !cambioCat) {
        sinCambios += 1;
      } else {
        const actualizado = normalizarProductoDemo({
          ...anterior,
          categoria: nombreCat,
          precioAnterior: cambioPrecio ? precioAnteriorRef : anterior.precioAnterior,
          precioOferta: nuevoPrecio > 0 ? nuevoPrecio : anterior.precioOferta,
          stock: stockNum,
          disponibilidad: stockNum > 0 ? 'con_stock' : 'sin_stock'
        });
        productosPorClave.set(clave, actualizado);
        actualizados += 1;
      }
    }
  }

  const sesionActualizada = normalizarSesionDemo({
    ...sesion,
    categorias: Array.from(categoriasSet.values()),
    productos: Array.from(productosPorClave.values())
  });

  return {
    sesion: sesionActualizada,
    resumen: { creados, actualizados, sinCambios, subas, bajas, categoriasNuevas }
  };
};
