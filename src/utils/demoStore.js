export const CLAVE_DEMO_STORAGE = 'valhalla_demo_sesion_v1';
export const DURACION_DEMO_MS = 60 * 60 * 1000; // 1 hora

export const generarIdDemo = (prefijo = 'demo') =>
  `${prefijo}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export const crearSesionDemoInicial = () => {
  const ahora = Date.now();
  return {
    expiresAt: ahora + DURACION_DEMO_MS,
    nombreComercio: 'Valhalla Demo Store',
    bannerUrl: '/StoreGladius.png',
    colorTema: 'emerald',
    relampagoExpiraEn: ahora + 45 * 60 * 1000, // 45 min iniciales de prueba
    categorias: [
      { id: 'cat-indumentaria', nombre: 'Indumentaria' },
      { id: 'cat-calzado', nombre: 'Calzado' },
      { id: 'cat-accesorios', nombre: 'Accesorios' }
    ],
    productos: [
      {
        id: 'prod-camiseta-demo',
        nombre: 'Remera Deportiva Premium',
        categoria: 'Indumentaria',
        precioAnterior: 0,
        precioOferta: 28000,
        imagen: '/StoreGladius.png',
        imagenes: ['/StoreGladius.png'],
        descripcion: 'Producto de ejemplo con precio y stock independiente por talle.',
        fichaTecnica: [
          { clave: 'Marca', valor: 'Gladius' },
          { clave: 'Material', valor: 'Poliéster respirable' }
        ],
        tipoPromo: 'oferta',
        enRelampago: false,
        enOutlet: false,
        etiqueta: 'OFERTA',
        soloContado: false,
        precioRelampago: null,
        precioOutlet: null,
        motivoOutlet: '',
        disponibilidad: 'con_stock',
        usaTalles: true,
        talles: ['L', 'XL', 'XXL'],
        stockPorTalle: { L: 4, XL: 2, XXL: 1 },
        precioPorTalle: { L: 28000, XL: 31000, XXL: 35000 },
        stock: 7,
        demoraPedido: ''
      },
      {
        id: 'prod-zapa-demo',
        nombre: 'Zapatillas Urbanas Runner',
        categoria: 'Calzado',
        precioAnterior: 0,
        precioOferta: 85000,
        imagen: '/StoreGladius.png',
        imagenes: ['/StoreGladius.png'],
        descripcion: 'Ejemplo en Oferta Relámpago con cuenta regresiva activa.',
        fichaTecnica: [{ clave: 'Marca', valor: 'Valhalla' }],
        tipoPromo: 'relampago_contado',
        enRelampago: true,
        enOutlet: false,
        etiqueta: 'RELÁMPAGO · CONTADO',
        soloContado: true,
        precioRelampago: 69900,
        precioOutlet: null,
        motivoOutlet: '',
        disponibilidad: 'con_stock',
        usaTalles: false,
        talles: [],
        stockPorTalle: null,
        precioPorTalle: null,
        stock: 5,
        demoraPedido: ''
      },
      {
        id: 'prod-gorra-outlet',
        nombre: 'Gorra Classic (Outlet)',
        categoria: 'Accesorios',
        precioAnterior: 0,
        precioOferta: 18000,
        imagen: '/StoreGladius.png',
        imagenes: ['/StoreGladius.png'],
        descripcion: 'Ejemplo en sección Outlet con rebaja y motivo visible.',
        fichaTecnica: [],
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
        talles: [],
        stockPorTalle: null,
        precioPorTalle: null,
        stock: 1,
        demoraPedido: ''
      }
    ]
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
    return data;
  } catch {
    localStorage.removeItem(CLAVE_DEMO_STORAGE);
    return null;
  }
};

export const guardarSesionDemo = (sesion) => {
  try {
    localStorage.setItem(CLAVE_DEMO_STORAGE, JSON.stringify(sesion));
    return true;
  } catch (err) {
    console.warn('No se pudo guardar en localStorage (límite de espacio):', err);
    return false;
  }
};

export const limpiarSesionDemo = () => {
  try {
    localStorage.removeItem(CLAVE_DEMO_STORAGE);
  } catch {
    // ignorar errores de storage
  }
};