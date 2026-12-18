import React, { useState, useEffect, useRef } from 'react';
import { ProductCard } from '../components/store/ProductCard';
import { CategoryNav } from '../components/store/CategoryNav';
import { db } from '../services/firebase';
import {
  collection,
  getDocs,
  addDoc,
  doc,
  getDoc,
  updateDoc,
  deleteDoc,
  runTransaction,
  serverTimestamp
} from 'firebase/firestore';
import { LISTA_TEMAS_COMERCIO, obtenerTemaComercio } from '../utils/temasComercio';

const BANNER_POR_DEFECTO = '/StoreGladius.png';
const MAX_IMAGENES_PRODUCTO = 3;
const MAX_ANCHO_IMAGEN = 640;
const CALIDAD_JPEG = 0.62;
const LIMITE_BYTES_FIRESTORE_SEGURO = 900000;
const CLAVES_BASE_FICHA = ['marca', 'material', 'medidas'];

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
  disponibilidad: 'normal', // 'normal' | 'con_stock' | 'por_pedido'
  stock: '',
  stockPorTalle: {}, // { L: 2, XL: 1 }
  precioPorTalle: {}, // { L: 85000, XXL: 95000 }
  demoraPedido: '',
  usaTalles: false,
  tallesInput: '',
  descripcion: '',
  fichaMarca: '',
  fichaMaterial: '',
  fichaMedidas: '',
  camposExtra: []
});

const parsearTallesTexto = (texto) =>
  String(texto || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

const normalizarTalle = (valor) => String(valor || '').trim().toLowerCase();

const extraerTalleDesdeTexto = (texto) => {
  const match = String(texto || '').match(/\(talle:\s*([^)]+)\)/i);
  return match ? match[1].trim() : '';
};

const limpiarNombreProducto = (texto) =>
  String(texto || '')
    .replace(/\s*\(talle:\s*[^)]+\)\s*/gi, '')
    .trim()
    .toLowerCase();

const buscarClaveTalleEnMapa = (mapa, talleBuscado) => {
  if (!mapa || typeof mapa !== 'object') return null;
  if (Object.prototype.hasOwnProperty.call(mapa, talleBuscado)) return talleBuscado;
  const target = normalizarTalle(talleBuscado);
  return Object.keys(mapa).find((k) => normalizarTalle(k) === target) || null;
};

const parsearDuracionHHMM = (valor) => {
  const limpio = String(valor || '').trim();
  const partes = limpio.split(':');
  if (partes.length === 2) {
    const horas = Math.max(0, Math.min(99, parseInt(partes[0], 10) || 0));
    const minutos = Math.max(0, Math.min(59, parseInt(partes[1], 10) || 0));
    return (horas * 3600 + minutos * 60) * 1000;
  }
  const horasDecimal = Math.max(0, Number(limpio) || 0);
  return Math.round(horasDecimal * 3600 * 1000);
};

const comprimirImagenEnNavegador = (
  file,
  maxAncho = MAX_ANCHO_IMAGEN,
  calidad = CALIDAD_JPEG
) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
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
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }

        ctx.drawImage(img, 0, 0, ancho, alto);
        const resultadoComprimido = canvas.toDataURL('image/jpeg', calidad);
        resolve(resultadoComprimido);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });

const estimarBytesUtf8 = (valor) => {
  try {
    return new TextEncoder().encode(JSON.stringify(valor)).length;
  } catch {
    return JSON.stringify(valor).length;
  }
};

const comprimirListaSiExcedeLimite = async (imagenesActuales, armarPayloadFn) => {
  let lista = [...imagenesActuales];
  if (estimarBytesUtf8(armarPayloadFn(lista)) <= LIMITE_BYTES_FIRESTORE_SEGURO) {
    return lista;
  }

  const reescalarDataUrl = (dataUrl, maxAncho, calidad) =>
    new Promise((resolve) => {
      const img = new Image();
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
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, ancho, alto);
        resolve(canvas.toDataURL('image/jpeg', calidad));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });

  lista = await Promise.all(lista.map((src) => reescalarDataUrl(src, 520, 0.52)));
  if (estimarBytesUtf8(armarPayloadFn(lista)) <= LIMITE_BYTES_FIRESTORE_SEGURO) {
    return lista;
  }

  lista = await Promise.all(lista.map((src) => reescalarDataUrl(src, 420, 0.45)));
  return lista;
};

const obtenerValorFicha = (fichaTecnica, claveBuscada) => {
  if (!fichaTecnica) return '';
  if (Array.isArray(fichaTecnica)) {
    const encontrada = fichaTecnica.find(
      (item) => item?.clave?.trim().toLowerCase() === claveBuscada.toLowerCase()
    );
    return encontrada?.valor !== undefined && encontrada?.valor !== null
      ? String(encontrada.valor)
      : '';
  }
  if (typeof fichaTecnica === 'object') {
    const entrada = Object.entries(fichaTecnica).find(
      ([clave]) => clave.trim().toLowerCase() === claveBuscada.toLowerCase()
    );
    return entrada && entrada[1] !== undefined && entrada[1] !== null
      ? String(entrada[1])
      : '';
  }
  return '';
};

const extraerCamposExtraFicha = (fichaTecnica) => {
  if (!fichaTecnica) return [];
  const pares = Array.isArray(fichaTecnica)
    ? fichaTecnica.filter((item) => item && (item.clave || item.valor))
    : typeof fichaTecnica === 'object'
    ? Object.entries(fichaTecnica).map(([clave, valor]) => ({ clave, valor }))
    : [];

  return pares
    .filter(
      ({ clave }) =>
        clave && !CLAVES_BASE_FICHA.includes(String(clave).trim().toLowerCase())
    )
    .map((item, index) => ({
      id: `${Date.now()}-${index}`,
      clave: item.clave ? String(item.clave) : '',
      valor: item.valor !== undefined && item.valor !== null ? String(item.valor) : ''
    }));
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
    product.motivoOutlet,
    product.etiqueta,
    product.tipoPromo,
    product.disponibilidad,
    product.demoraPedido,
    textosFicha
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

export const Home = ({ vistaAdmin }) => {
  const [productos, setProductos] = useState([]);
  const [categoriasDocs, setCategoriasDocs] = useState([]);
  const [pedidosRecientes, setPedidosRecientes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filtroCat, setFiltroCat] = useState('Todos');
  const [busqueda, setBusqueda] = useState('');
  const [procesandoPedidoId, setProcesandoPedidoId] = useState(null);

  // Control de cuenta regresiva en formato HH:MM para Oferta Relámpago (Solo de Contado)
  const [duracionRelampagoHHMM, setDuracionRelampagoHHMM] = useState('03:00');
  const [relampagoExpiraEn, setRelampagoExpiraEn] = useState(null);
  const [ahoraMs, setAhoraMs] = useState(() => Date.now());
  const limpiezaVencidaEnCursoRef = useRef(false);

  // Modales rápidos al pasar un producto a Relámpago o a Outlet
  const [modalRelampagoProd, setModalRelampagoProd] = useState(null);
  const [precioRelampagoInput, setPrecioRelampagoInput] = useState('');
  const [duracionModalRelampagoHHMM, setDuracionModalRelampagoHHMM] = useState('03:00');
  const [guardandoRapido, setGuardandoRapido] = useState(false);

  const [modalOutletProd, setModalOutletProd] = useState(null);
  const [precioOutletInput, setPrecioOutletInput] = useState('');
  const [motivoOutletInput, setMotivoOutletInput] = useState('');

  const [modalProdOpen, setModalProdOpen] = useState(false);
  const [modalCatOpen, setModalCatOpen] = useState(false);
  const [modalBannerOpen, setModalBannerOpen] = useState(false);
  const [productoEditandoId, setProductoEditandoId] = useState(null);
  const [guardandoProd, setGuardandoProd] = useState(false);
  const [avisoProd, setAvisoProd] = useState('');

  const [carruselProducto, setCarruselProducto] = useState(null);
  const [carruselIdx, setCarruselIdx] = useState(0);

  const [bannerUrlInput, setBannerUrlInput] = useState('');
  const [bannerComercio, setBannerComercio] = useState('');
  const [bannerError, setBannerError] = useState(false);
  const [guardandoBanner, setGuardandoBanner] = useState(false);
  const [avisoBanner, setAvisoBanner] = useState('');

  const [nuevoProd, setNuevoProd] = useState(() => estadoInicialProducto());
  const [nuevaCat, setNuevaCat] = useState('');

  const storeId = localStorage.getItem('valhalla_store_id') || '';
  const comercioGuardado = (() => {
    try {
      return JSON.parse(localStorage.getItem('valhalla_comercio')) || {};
    } catch {
      return {};
    }
  })();

  const [colorTema, setColorTema] = useState(() => comercioGuardado.colorTema || 'emerald');
  const [guardandoTema, setGuardandoTema] = useState(false);

  const tema = obtenerTemaComercio(colorTema);

  useEffect(() => {
    const timer = setInterval(() => {
      setAhoraMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const relampagoExpiraNum = relampagoExpiraEn ? Number(relampagoExpiraEn) : 0;
  const relampagoActivo = Boolean(relampagoExpiraNum && relampagoExpiraNum > ahoraMs);
  const tiempoRestanteRelampago = relampagoActivo
    ? formatearRestante(relampagoExpiraNum - ahoraMs)
    : '00:00:00';

  const limpiarProductosRelampagoVencidos = async (listaActual, limpiarExpiracion = true) => {
    if (limpiezaVencidaEnCursoRef.current) return;
    limpiezaVencidaEnCursoRef.current = true;

    try {
      const afectados = (listaActual || []).filter((p) => esProductoRelampagoMarcado(p));
      const payloadLimpio = {
        tipoPromo: 'oferta',
        enRelampago: false,
        soloContado: false,
        precioRelampago: null,
        etiqueta: 'OFERTA'
      };

      if (storeId && afectados.length > 0) {
        await Promise.all(
          afectados.map((p) =>
            updateDoc(doc(db, 'comercios', storeId, 'productos', p.id), payloadLimpio).catch(
              (err) => console.warn('No se pudo limpiar promo vencida:', p.id, err)
            )
          )
        );
      }

      if (afectados.length > 0) {
        setProductos((prev) =>
          prev.map((p) =>
            esProductoRelampagoMarcado(p) ? { ...p, ...payloadLimpio } : p
          )
        );
      }

      if (limpiarExpiracion) {
        setRelampagoExpiraEn(null);
        const comercioActual = (() => {
          try {
            return JSON.parse(localStorage.getItem('valhalla_comercio')) || {};
          } catch {
            return {};
          }
        })();
        localStorage.setItem(
          'valhalla_comercio',
          JSON.stringify({ ...comercioActual, relampagoExpiraEn: null })
        );
        if (storeId) {
          await updateDoc(doc(db, 'comercios', storeId), {
            relampagoExpiraEn: null
          }).catch(() => {});
        }
      }
    } finally {
      limpiezaVencidaEnCursoRef.current = false;
    }
  };

  useEffect(() => {
    if (!relampagoExpiraNum) return;
    if (ahoraMs >= relampagoExpiraNum) {
      limpiarProductosRelampagoVencidos(productos, true);
    }
  }, [ahoraMs, relampagoExpiraNum, productos]);

  const categoriasParaNav = [{ id: '__todos__', nombre: 'Todos' }, ...categoriasDocs];
  const categoriasEditables = categoriasDocs.map((c) => c.nombre).filter(Boolean);

  const fetchDataFromFirebase = async () => {
    if (!storeId) {
      setBannerComercio((comercioGuardado.bannerUrl || comercioGuardado.banner || '').trim());
      setColorTema(comercioGuardado.colorTema || 'emerald');
      setRelampagoExpiraEn(comercioGuardado.relampagoExpiraEn || null);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setBannerError(false);

      let expiraActual = null;
      const comercioDocRef = doc(db, 'comercios', storeId);
      const comercioSnap = await getDoc(comercioDocRef);
      if (comercioSnap.exists()) {
        const dataComercio = comercioSnap.data();
        const urlActual = (
          dataComercio.bannerUrl ||
          dataComercio.banner ||
          comercioGuardado.bannerUrl ||
          ''
        ).trim();
        const temaActual = dataComercio.colorTema || comercioGuardado.colorTema || 'emerald';
        expiraActual = dataComercio.relampagoExpiraEn || null;
        setBannerComercio(urlActual);
        setColorTema(temaActual);
        setRelampagoExpiraEn(expiraActual);
        localStorage.setItem(
          'valhalla_comercio',
          JSON.stringify({
            ...comercioGuardado,
            ...dataComercio,
            bannerUrl: urlActual,
            colorTema: temaActual,
            relampagoExpiraEn: expiraActual
          })
        );
      } else {
        expiraActual = comercioGuardado.relampagoExpiraEn || null;
        setBannerComercio((comercioGuardado.bannerUrl || comercioGuardado.banner || '').trim());
        setColorTema(comercioGuardado.colorTema || 'emerald');
        setRelampagoExpiraEn(expiraActual);
      }

      const prodSnapshot = await getDocs(collection(db, 'comercios', storeId, 'productos'));
      let listaProds = prodSnapshot.docs.map((item) => ({
        id: item.id,
        ...item.data()
      }));

      if (expiraActual && Number(expiraActual) <= Date.now()) {
        const payloadLimpio = {
          tipoPromo: 'oferta',
          enRelampago: false,
          soloContado: false,
          precioRelampago: null,
          etiqueta: 'OFERTA'
        };
        const vencidos = listaProds.filter((p) => esProductoRelampagoMarcado(p));
        if (vencidos.length > 0) {
          await Promise.all(
            vencidos.map((p) =>
              updateDoc(doc(db, 'comercios', storeId, 'productos', p.id), payloadLimpio).catch(
                () => {}
              )
            )
          );
          listaProds = listaProds.map((p) =>
            esProductoRelampagoMarcado(p) ? { ...p, ...payloadLimpio } : p
          );
        }
        await updateDoc(comercioDocRef, { relampagoExpiraEn: null }).catch(() => {});
        setRelampagoExpiraEn(null);
      }

      setProductos(listaProds);

      const catSnapshot = await getDocs(collection(db, 'comercios', storeId, 'categorias'));
      const listaCats = catSnapshot.docs
        .map((item) => ({ id: item.id, nombre: item.data().nombre }))
        .filter((c) => Boolean(c.nombre));

      setCategoriasDocs(listaCats);

      const nombresActuales = listaCats.map((c) => c.nombre);
      if (filtroCat !== 'Todos' && !nombresActuales.includes(filtroCat)) {
        setFiltroCat('Todos');
      }

      try {
        const pedidosSnap = await getDocs(collection(db, 'comercios', storeId, 'pedidos'));
        const listaPedidos = pedidosSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => {
            const ta = a.creadoEn?.seconds || 0;
            const tb = b.creadoEn?.seconds || 0;
            return tb - ta;
          });
        setPedidosRecientes(listaPedidos);
      } catch {
        setPedidosRecientes([]);
      }
    } catch (error) {
      console.error('Aviso al sincronizar con Firebase:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDataFromFirebase();
  }, [storeId]);

  const actualizarExpiracionRelampago = async (nuevaExpiracion) => {
    setRelampagoExpiraEn(nuevaExpiracion);
    setAhoraMs(Date.now());
    const comercioActual = (() => {
      try {
        return JSON.parse(localStorage.getItem('valhalla_comercio')) || {};
      } catch {
        return {};
      }
    })();
    localStorage.setItem(
      'valhalla_comercio',
      JSON.stringify({ ...comercioActual, relampagoExpiraEn: nuevaExpiracion })
    );
    if (storeId) {
      await updateDoc(doc(db, 'comercios', storeId), {
        relampagoExpiraEn: nuevaExpiracion
      });
    }
  };

  const handleIniciarRelampago = async (e) => {
    e.preventDefault();
    const msDuracion = parsearDuracionHHMM(duracionRelampagoHHMM);
    const duracionFinalMs = msDuracion > 0 ? msDuracion : 60 * 1000;
    const nuevaExpiracion = Date.now() + duracionFinalMs;
    try {
      await actualizarExpiracionRelampago(nuevaExpiracion);
    } catch (error) {
      console.error('Error al iniciar cuenta regresiva relámpago:', error);
    }
  };

  const handleFinalizarRelampago = async () => {
    try {
      await limpiarProductosRelampagoVencidos(productos, true);
    } catch (error) {
      console.error('Error al finalizar oferta relámpago:', error);
    }
  };

  const handleToggleOutlet = async (product) => {
    if (!storeId || !product?.id) return;

    if (esProductoOutlet(product)) {
      const actualizado = {
        tipoPromo: 'oferta',
        enOutlet: false,
        precioOutlet: null,
        motivoOutlet: '',
        etiqueta: 'OFERTA'
      };
      try {
        await updateDoc(doc(db, 'comercios', storeId, 'productos', product.id), actualizado);
        setProductos((prev) =>
          prev.map((p) => (p.id === product.id ? { ...p, ...actualizado } : p))
        );
      } catch (error) {
        console.error('Error al quitar de Outlet:', error);
      }
      return;
    }

    setModalOutletProd(product);
    setPrecioOutletInput(
      product.precioOutlet ? String(product.precioOutlet) : String(product.precioOferta || '')
    );
    setMotivoOutletInput(product.motivoOutlet || '');
  };

  const handleConfirmarOutlet = async (e) => {
    e.preventDefault();
    if (!storeId || !modalOutletProd?.id) return;
    const precioRebaja = Number(precioOutletInput);
    if (!precioRebaja || precioRebaja <= 0) return;

    setGuardandoRapido(true);
    const actualizado = {
      tipoPromo: 'outlet',
      enOutlet: true,
      enRelampago: false,
      soloContado: false,
      precioOutlet: precioRebaja,
      motivoOutlet: motivoOutletInput.trim(),
      etiqueta: 'OUTLET'
    };

    try {
      await updateDoc(
        doc(db, 'comercios', storeId, 'productos', modalOutletProd.id),
        actualizado
      );
      setProductos((prev) =>
        prev.map((p) => (p.id === modalOutletProd.id ? { ...p, ...actualizado } : p))
      );
      setModalOutletProd(null);
    } catch (error) {
      console.error('Error al guardar producto en Outlet:', error);
    } finally {
      setGuardandoRapido(false);
    }
  };

  const handleToggleRelampago = async (product) => {
    if (!storeId || !product?.id) return;

    if (esProductoRelampagoMarcado(product)) {
      const actualizado = {
        tipoPromo: 'oferta',
        enRelampago: false,
        soloContado: false,
        precioRelampago: null,
        etiqueta: 'OFERTA'
      };
      try {
        await updateDoc(doc(db, 'comercios', storeId, 'productos', product.id), actualizado);
        setProductos((prev) =>
          prev.map((p) => (p.id === product.id ? { ...p, ...actualizado } : p))
        );
      } catch (error) {
        console.error('Error al quitar de Relámpago:', error);
      }
      return;
    }

    setModalRelampagoProd(product);
    setPrecioRelampagoInput(
      product.precioRelampago
        ? String(product.precioRelampago)
        : String(product.precioOferta || '')
    );
    setDuracionModalRelampagoHHMM(duracionRelampagoHHMM || '03:00');
  };

  const handleConfirmarRelampago = async (e) => {
    e.preventDefault();
    if (!storeId || !modalRelampagoProd?.id) return;
    const precioMomentaneo = Number(precioRelampagoInput);
    if (!precioMomentaneo || precioMomentaneo <= 0) return;

    setGuardandoRapido(true);
    const actualizado = {
      tipoPromo: 'relampago_contado',
      enRelampago: true,
      enOutlet: false,
      soloContado: true,
      precioRelampago: precioMomentaneo,
      etiqueta: 'RELÁMPAGO · CONTADO'
    };

    try {
      await updateDoc(
        doc(db, 'comercios', storeId, 'productos', modalRelampagoProd.id),
        actualizado
      );
      setProductos((prev) =>
        prev.map((p) => (p.id === modalRelampagoProd.id ? { ...p, ...actualizado } : p))
      );

      const duracionStr = duracionModalRelampagoHHMM || duracionRelampagoHHMM || '03:00';
      const msDuracion = parsearDuracionHHMM(duracionStr);
      const nuevaExpiracion = Date.now() + (msDuracion > 0 ? msDuracion : 60 * 1000);
      setDuracionRelampagoHHMM(duracionStr);
      await actualizarExpiracionRelampago(nuevaExpiracion);

      setModalRelampagoProd(null);
    } catch (error) {
      console.error('Error al activar producto en Oferta Relámpago:', error);
    } finally {
      setGuardandoRapido(false);
    }
  };

  const handleTogglePorPedido = async (product) => {
    if (!storeId || !product?.id) return;
    const siguientePorPedido = product.disponibilidad !== 'por_pedido';
    const actualizado = {
      disponibilidad: siguientePorPedido ? 'por_pedido' : 'normal',
      stock: siguientePorPedido ? null : product.stock ?? null
    };
    try {
      await updateDoc(doc(db, 'comercios', storeId, 'productos', product.id), actualizado);
      setProductos((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, ...actualizado } : p))
      );
    } catch (error) {
      console.error('Error al actualizar Por Pedido:', error);
    }
  };

  const resolverIdProducto = (item) => {
    if (item?.id) return item.id;
    const nombreLimpio = limpiarNombreProducto(item?.nombreBase || item?.nombre);
    if (!nombreLimpio) return null;
    const encontrado = productos.find(
      (p) => limpiarNombreProducto(p.nombre) === nombreLimpio
    );
    return encontrado?.id || null;
  };

  const descontarStockPorPedidoVendido = async (pedido) => {
    if (!storeId || !Array.isArray(pedido?.items) || pedido.items.length === 0) return;
    if (pedido.stockDescontado) return;

    const planDescuento = new Map();
    for (const it of pedido.items) {
      const productId = resolverIdProducto(it);
      const cant = Number(it?.cantidad) || 0;
      if (!productId || cant <= 0) continue;

      const talleDetectado = it?.talle || extraerTalleDesdeTexto(it?.nombre);
      const entrada = planDescuento.get(productId) || { total: 0, porTalle: new Map() };
      entrada.total += cant;
      if (talleDetectado) {
        const keyNorm = normalizarTalle(talleDetectado);
        entrada.porTalle.set(keyNorm, (entrada.porTalle.get(keyNorm) || 0) + cant);
      }
      planDescuento.set(productId, entrada);
    }

    for (const [productId, info] of planDescuento.entries()) {
      const prodRef = doc(db, 'comercios', storeId, 'productos', productId);
      await runTransaction(db, async (transaction) => {
        const snap = await transaction.get(prodRef);
        if (!snap.exists()) return;
        const dataProd = snap.data();
        if (dataProd.disponibilidad !== 'con_stock') return;

        if (
          dataProd.stockPorTalle &&
          typeof dataProd.stockPorTalle === 'object' &&
          info.porTalle.size > 0
        ) {
          const actualizadoPorTalle = { ...dataProd.stockPorTalle };
          let sumaTotal = 0;

          for (const [talleNorm, restar] of info.porTalle.entries()) {
            const claveReal = buscarClaveTalleEnMapa(actualizadoPorTalle, talleNorm);
            if (claveReal) {
              actualizadoPorTalle[claveReal] = Math.max(
                0,
                (Number(actualizadoPorTalle[claveReal]) || 0) - restar
              );
            }
          }

          for (const val of Object.values(actualizadoPorTalle)) {
            sumaTotal += Math.max(0, Number(val) || 0);
          }

          transaction.update(prodRef, {
            stockPorTalle: actualizadoPorTalle,
            stock: sumaTotal
          });
        } else if (dataProd.stock !== null && dataProd.stock !== undefined) {
          const stockActual = Math.max(0, Number(dataProd.stock) || 0);
          transaction.update(prodRef, { stock: Math.max(0, stockActual - info.total) });
        }
      });
    }
  };

  const handleResolverPedido = async (pedido, nuevoEstado) => {
    if (!storeId || !pedido?.id || procesandoPedidoId) return;
    setProcesandoPedidoId(pedido.id);

    try {
      const pedidoRef = doc(db, 'comercios', storeId, 'pedidos', pedido.id);

      if (nuevoEstado === 'vendido') {
        await descontarStockPorPedidoVendido(pedido);
        await updateDoc(pedidoRef, {
          estado: 'vendido',
          atendido: true,
          stockDescontado: true,
          vendidoEn: serverTimestamp()
        });
      } else {
        await updateDoc(pedidoRef, {
          estado: 'rechazado',
          atendido: false,
          rechazadoEn: serverTimestamp()
        });
      }

      setPedidosRecientes((prev) =>
        prev.map((p) =>
          p.id === pedido.id
            ? {
                ...p,
                estado: nuevoEstado,
                atendido: nuevoEstado === 'vendido',
                stockDescontado: nuevoEstado === 'vendido' ? true : Boolean(p.stockDescontado)
              }
            : p
        )
      );

      if (nuevoEstado === 'vendido') {
        const prodSnapshot = await getDocs(collection(db, 'comercios', storeId, 'productos'));
        setProductos(prodSnapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
      }
    } catch (error) {
      console.error('Error al resolver pedido:', error);
      alert('No se pudo actualizar el estado del pedido. Intentá nuevamente.');
    } finally {
      setProcesandoPedidoId(null);
    }
  };

  const handleSeleccionarTema = async (nuevoTemaId) => {
    setColorTema(nuevoTemaId);
    setGuardandoTema(true);

    try {
      const comercioActual = (() => {
        try {
          return JSON.parse(localStorage.getItem('valhalla_comercio')) || {};
        } catch {
          return {};
        }
      })();

      localStorage.setItem(
        'valhalla_comercio',
        JSON.stringify({ ...comercioActual, colorTema: nuevoTemaId })
      );
      window.dispatchEvent(
        new CustomEvent('valhalla:tema-cambiado', { detail: { colorTema: nuevoTemaId } })
      );

      if (storeId) {
        const comercioDocRef = doc(db, 'comercios', storeId);
        await updateDoc(comercioDocRef, { colorTema: nuevoTemaId });
      }
    } catch (error) {
      console.error('Error al guardar el tema del comercio:', error);
    } finally {
      setGuardandoTema(false);
    }
  };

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

  const handleAbrirModalBanner = () => {
    setAvisoBanner('');
    setBannerUrlInput(bannerComercio || '');
    setModalBannerOpen(true);
  };

  const handleBannerArchivoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setAvisoBanner('');
      const comprimida = await comprimirImagenEnNavegador(file, 900, 0.65);
      setBannerUrlInput(comprimida);
    } catch (error) {
      console.error('Error al procesar banner:', error);
      setAvisoBanner('No se pudo procesar la imagen del banner.');
    } finally {
      e.target.value = '';
    }
  };

  const handleGuardarBanner = async (e) => {
    e.preventDefault();
    const urlLimpia = bannerUrlInput.trim();
    setGuardandoBanner(true);
    setAvisoBanner('');

    try {
      if (storeId) {
        if (estimarBytesUtf8({ bannerUrl: urlLimpia }) > LIMITE_BYTES_FIRESTORE_SEGURO) {
          setAvisoBanner(
            'La imagen del banner es demasiado pesada para Firestore. Probá con otra más liviana o una URL.'
          );
          setGuardandoBanner(false);
          return;
        }
        const comercioDocRef = doc(db, 'comercios', storeId);
        await updateDoc(comercioDocRef, {
          bannerUrl: urlLimpia
        });
      }

      setBannerComercio(urlLimpia);
      setBannerError(false);
      localStorage.setItem(
        'valhalla_comercio',
        JSON.stringify({ ...comercioGuardado, bannerUrl: urlLimpia, colorTema })
      );
      setModalBannerOpen(false);
    } catch (error) {
      console.error('Error al guardar el banner del comercio:', error);
      setAvisoBanner('No se pudo guardar el banner en Firebase.');
    } finally {
      setGuardandoBanner(false);
    }
  };

  const handleAbrirModalProducto = () => {
    setAvisoProd('');
    setProductoEditandoId(null);
    const categoriaSugerida = filtroCat !== 'Todos' ? filtroCat : categoriasEditables[0] || '';
    setNuevoProd(estadoInicialProducto(categoriaSugerida));
    setModalProdOpen(true);
  };

  const handleEditarProducto = (product) => {
    const imgsPrevias = obtenerImagenesProducto(product);
    const esRelampago = esProductoRelampagoMarcado(product);
    const esOutlet = esProductoOutlet(product);
    const tipoPromoDetectado = esRelampago
      ? 'relampago_contado'
      : esOutlet
      ? 'outlet'
      : 'oferta';

    const tallesPrevios =
      Array.isArray(product.talles) && product.talles.length > 0 ? product.talles : [];
    const mapaStockTalles = {};
    const mapaPrecioTalles = {};
    const precioBase =
      product.precioOferta !== undefined && product.precioOferta !== null
        ? String(product.precioOferta)
        : product.precio
        ? String(product.precio)
        : '';

    for (const t of tallesPrevios) {
      mapaStockTalles[t] =
        product.stockPorTalle && product.stockPorTalle[t] !== undefined
          ? String(product.stockPorTalle[t])
          : '0';
      mapaPrecioTalles[t] =
        product.precioPorTalle && product.precioPorTalle[t] !== undefined
          ? String(product.precioPorTalle[t])
          : precioBase;
    }

    setAvisoProd('');
    setProductoEditandoId(product.id);
    setNuevoProd({
      nombre: product.nombre || '',
      precioOferta: precioBase,
      imagen: imgsPrevias[0] || product.imagen || '',
      imagenes: imgsPrevias,
      categoria:
        product.categoria || (filtroCat !== 'Todos' ? filtroCat : categoriasEditables[0] || ''),
      tipoPromo: tipoPromoDetectado,
      etiqueta:
        tipoPromoDetectado === 'relampago_contado'
          ? 'RELÁMPAGO · CONTADO'
          : tipoPromoDetectado === 'outlet'
          ? 'OUTLET'
          : product.etiqueta || 'OFERTA',
      soloContado: tipoPromoDetectado === 'relampago_contado',
      precioRelampago:
        product.precioRelampago !== undefined && product.precioRelampago !== null
          ? String(product.precioRelampago)
          : '',
      precioOutlet:
        product.precioOutlet !== undefined && product.precioOutlet !== null
          ? String(product.precioOutlet)
          : '',
      motivoOutlet: product.motivoOutlet || '',
      disponibilidad:
        product.disponibilidad === 'con_stock' || product.disponibilidad === 'por_pedido'
          ? product.disponibilidad
          : 'normal',
      stock:
        product.stock !== undefined && product.stock !== null ? String(product.stock) : '',
      stockPorTalle: mapaStockTalles,
      precioPorTalle: mapaPrecioTalles,
      demoraPedido: product.demoraPedido || '',
      usaTalles: Boolean(product.usaTalles || tallesPrevios.length > 0),
      tallesInput: tallesPrevios.length > 0 ? tallesPrevios.join(', ') : '',
      descripcion: product.descripcion || '',
      fichaMarca: obtenerValorFicha(product.fichaTecnica, 'Marca'),
      fichaMaterial: obtenerValorFicha(product.fichaTecnica, 'Material'),
      fichaMedidas: obtenerValorFicha(product.fichaTecnica, 'Medidas'),
      camposExtra: extraerCamposExtraFicha(product.fichaTecnica)
    });
    setModalProdOpen(true);
  };

  const handleEliminarProducto = async (product) => {
    if (!storeId || !product?.id) return;
    const confirmado = window.confirm(
      `¿Eliminar el producto "${product.nombre}"? Esta acción no se puede deshacer.`
    );
    if (!confirmado) return;

    try {
      await deleteDoc(doc(db, 'comercios', storeId, 'productos', product.id));
      setProductos((prev) => prev.filter((item) => item.id !== product.id));
    } catch (error) {
      console.error('Error al eliminar producto en Firebase:', error);
      alert('No se pudo eliminar el producto. Intentá nuevamente.');
    }
  };

  const handleEliminarCategoria = async (categoriaObj) => {
    if (!storeId || !categoriaObj?.id || categoriaObj.nombre === 'Todos') return;
    const confirmado = window.confirm(
      `¿Eliminar la categoría "${categoriaObj.nombre}"? Los productos ya cargados no se borrarán.`
    );
    if (!confirmado) return;

    try {
      await deleteDoc(doc(db, 'comercios', storeId, 'categorias', categoriaObj.id));
      setCategoriasDocs((prev) => prev.filter((c) => c.id !== categoriaObj.id));
      if (filtroCat === categoriaObj.nombre) {
        setFiltroCat('Todos');
      }
    } catch (error) {
      console.error('Error al eliminar categoría en Firebase:', error);
      alert('No se pudo eliminar la categoría. Intentá nuevamente.');
    }
  };

  const handleAgregarCampoExtra = () => {
    setNuevoProd((prev) => ({
      ...prev,
      camposExtra: [
        ...(prev.camposExtra || []),
        { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, clave: '', valor: '' }
      ]
    }));
  };

  const handleCambioCampoExtra = (idCampo, campoPropiedad, nuevoValor) => {
    setNuevoProd((prev) => ({
      ...prev,
      camposExtra: (prev.camposExtra || []).map((item) =>
        item.id === idCampo ? { ...item, [campoPropiedad]: nuevoValor } : item
      )
    }));
  };

  const handleEliminarCampoExtra = (idCampo) => {
    setNuevoProd((prev) => ({
      ...prev,
      camposExtra: (prev.camposExtra || []).filter((item) => item.id !== idCampo)
    }));
  };

  const handleImagenesChange = async (e) => {
    const archivosSeleccionados = Array.from(e.target.files || []);
    if (archivosSeleccionados.length === 0) return;

    const cupoDisponible = MAX_IMAGENES_PRODUCTO - (nuevoProd.imagenes?.length || 0);
    if (cupoDisponible <= 0) {
      setAvisoProd(`Solo se permiten hasta ${MAX_IMAGENES_PRODUCTO} imágenes por producto.`);
      e.target.value = '';
      return;
    }

    const archivosAProcesar = archivosSeleccionados.slice(0, cupoDisponible);

    try {
      setAvisoProd('');
      const imagenesComprimidas = await Promise.all(
        archivosAProcesar.map((file) =>
          comprimirImagenEnNavegador(file, MAX_ANCHO_IMAGEN, CALIDAD_JPEG)
        )
      );

      setNuevoProd((prev) => {
        const actualizadas = [...(prev.imagenes || []), ...imagenesComprimidas].slice(
          0,
          MAX_IMAGENES_PRODUCTO
        );
        return {
          ...prev,
          imagenes: actualizadas,
          imagen: actualizadas[0] || ''
        };
      });
    } catch (error) {
      console.error('Error al comprimir imágenes:', error);
      setAvisoProd('No se pudieron procesar una o más imágenes.');
    } finally {
      e.target.value = '';
    }
  };

  const handleQuitarImagen = (indiceAQuitar) => {
    setAvisoProd('');
    setNuevoProd((prev) => {
      const actualizadas = (prev.imagenes || []).filter((_, idx) => idx !== indiceAQuitar);
      return {
        ...prev,
        imagenes: actualizadas,
        imagen: actualizadas[0] || ''
      };
    });
  };

  const handleGuardarProducto = async (e) => {
    e.preventDefault();
    if (!storeId) return;

    const listaImagenes = (nuevoProd.imagenes || []).slice(0, MAX_IMAGENES_PRODUCTO);

    setGuardandoProd(true);
    setAvisoProd('');
    try {
      const categoriaDestino =
        nuevoProd.categoria ||
        (filtroCat !== 'Todos' ? filtroCat : categoriasEditables[0] || 'General');

      const arrayTalles = nuevoProd.usaTalles ? parsearTallesTexto(nuevoProd.tallesInput) : [];

      const fichaTecnica = [];
      if (nuevoProd.fichaMarca.trim()) {
        fichaTecnica.push({ clave: 'Marca', valor: nuevoProd.fichaMarca.trim() });
      }
      if (nuevoProd.fichaMaterial.trim()) {
        fichaTecnica.push({ clave: 'Material', valor: nuevoProd.fichaMaterial.trim() });
      }
      if (nuevoProd.fichaMedidas.trim()) {
        fichaTecnica.push({ clave: 'Medidas', valor: nuevoProd.fichaMedidas.trim() });
      }
      for (const extra of nuevoProd.camposExtra || []) {
        const claveLimpia = (extra.clave || '').trim();
        const valorLimpio = (extra.valor || '').trim();
        if (claveLimpia && valorLimpio) {
          fichaTecnica.push({ clave: claveLimpia, valor: valorLimpio });
        }
      }

      const tipoPromo = nuevoProd.tipoPromo || 'oferta';
      const soloContado = tipoPromo === 'relampago_contado';
      const etiquetaFinal =
        tipoPromo === 'relampago_contado'
          ? 'RELÁMPAGO · CONTADO'
          : tipoPromo === 'outlet'
          ? 'OUTLET'
          : 'OFERTA';

      const disponibilidad =
        nuevoProd.disponibilidad === 'con_stock' || nuevoProd.disponibilidad === 'por_pedido'
          ? nuevoProd.disponibilidad
          : 'normal';

      let stockPorTalleFinal = null;
      let stockNumerico = null;

      if (disponibilidad === 'con_stock') {
        if (nuevoProd.usaTalles && arrayTalles.length > 0) {
          stockPorTalleFinal = {};
          let sumaTalles = 0;
          for (const t of arrayTalles) {
            const cantT = Math.max(0, Math.min(999, Number(nuevoProd.stockPorTalle?.[t]) || 0));
            stockPorTalleFinal[t] = cantT;
            sumaTalles += cantT;
          }
          stockNumerico = sumaTalles;
        } else {
          stockNumerico = Math.max(0, Math.min(999, Number(nuevoProd.stock) || 0));
        }
      }

      const precioBaseNumerico = Number(nuevoProd.precioOferta) || 0;
      let precioPorTalleFinal = null;
      let precioOfertaFinal = precioBaseNumerico;

      if (nuevoProd.usaTalles && arrayTalles.length > 0) {
        precioPorTalleFinal = {};
        const preciosValidos = [];
        for (const t of arrayTalles) {
          const valorRaw = nuevoProd.precioPorTalle?.[t];
          const precioT =
            valorRaw !== undefined && valorRaw !== '' && Number(valorRaw) > 0
              ? Number(valorRaw)
              : precioBaseNumerico;
          precioPorTalleFinal[t] = precioT;
          if (precioT > 0) preciosValidos.push(precioT);
        }
        if (precioOfertaFinal <= 0 && preciosValidos.length > 0) {
          precioOfertaFinal = Math.min(...preciosValidos);
        }
      }

      const demoraPedido =
        disponibilidad === 'por_pedido' ? (nuevoProd.demoraPedido || '').trim() : '';

      const baseImagenes =
        listaImagenes.length > 0
          ? listaImagenes
          : nuevoProd.imagen
          ? [nuevoProd.imagen]
          : [BANNER_POR_DEFECTO];

      const armarPayload = (imgs) => ({
        nombre: nuevoProd.nombre.trim(),
        categoria: categoriaDestino.trim(),
        precioAnterior: 0,
        precioOferta: precioOfertaFinal,
        precioPorTalle: precioPorTalleFinal,
        imagen: imgs[0] || BANNER_POR_DEFECTO,
        imagenes: imgs,
        descripcion: nuevoProd.descripcion.trim(),
        fichaTecnica,
        tipoPromo,
        enRelampago: tipoPromo === 'relampago_contado',
        enOutlet: tipoPromo === 'outlet',
        etiqueta: etiquetaFinal,
        soloContado,
        precioRelampago:
          tipoPromo === 'relampago_contado' ? Number(nuevoProd.precioRelampago) || 0 : null,
        precioOutlet: tipoPromo === 'outlet' ? Number(nuevoProd.precioOutlet) || 0 : null,
        motivoOutlet: tipoPromo === 'outlet' ? (nuevoProd.motivoOutlet || '').trim() : '',
        disponibilidad,
        stock: stockNumerico,
        stockPorTalle: stockPorTalleFinal,
        demoraPedido,
        usaTalles: nuevoProd.usaTalles,
        talles: arrayTalles
      });

      const imagenesFinales = await comprimirListaSiExcedeLimite(baseImagenes, armarPayload);
      const datosProducto = armarPayload(imagenesFinales);

      const pesoEstimado = estimarBytesUtf8(datosProducto);
      if (pesoEstimado > LIMITE_BYTES_FIRESTORE_SEGURO) {
        setAvisoProd(
          `El producto pesa ${(pesoEstimado / 1024).toFixed(0)} KB y supera el límite seguro de Firestore (1 MB). Quitá una imagen o usá fotos más livianas.`
        );
        setGuardandoProd(false);
        return;
      }

      if (productoEditandoId) {
        await updateDoc(
          doc(db, 'comercios', storeId, 'productos', productoEditandoId),
          datosProducto
        );
      } else {
        await addDoc(collection(db, 'comercios', storeId, 'productos'), datosProducto);
      }

      setModalProdOpen(false);
      setProductoEditandoId(null);
      setNuevoProd(estadoInicialProducto());
      fetchDataFromFirebase();
    } catch (error) {
      console.error('Error al guardar producto:', error);
      setAvisoProd(
        'Firestore rechazó el guardado (probablemente por tamaño de imágenes). Probá con menos fotos o menor resolución.'
      );
    } finally {
      setGuardandoProd(false);
    }
  };

  const handleCrearCategoria = async (e) => {
    e.preventDefault();
    if (!nuevaCat.trim() || !storeId) return;

    try {
      await addDoc(collection(db, 'comercios', storeId, 'categorias'), { nombre: nuevaCat.trim() });
      setNuevaCat('');
      setModalCatOpen(false);
      fetchDataFromFirebase();
    } catch (error) {
      console.error('Error al guardar categoría en Firebase:', error);
    }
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

  const pedidosPendientes = pedidosRecientes.filter(
    (ped) => (ped.estado || (ped.atendido ? 'vendido' : 'pendiente')) === 'pendiente'
  );
  const totalVendidos = pedidosRecientes.filter(
    (ped) => (ped.estado || (ped.atendido ? 'vendido' : 'pendiente')) === 'vendido'
  ).length;
  const totalRechazados = pedidosRecientes.filter((ped) => ped.estado === 'rechazado').length;

  const nombreComercioMostrar =
    comercioGuardado.name || comercioGuardado.nombreComercio || 'Mi Tienda';
  const bannerSrc = !bannerError && bannerComercio ? bannerComercio : BANNER_POR_DEFECTO;
  const cantidadImagenesActuales = nuevoProd.imagenes?.length || 0;

  const imagenesCarruselActual = obtenerImagenesProducto(carruselProducto);
  const slidesCarrusel =
    imagenesCarruselActual.length > 0 ? imagenesCarruselActual : [BANNER_POR_DEFECTO];

  const tallesFormularioActuales = nuevoProd.usaTalles
    ? parsearTallesTexto(nuevoProd.tallesInput)
    : [];

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-4 py-4 sm:py-6 min-w-0 space-y-6">
      {/* Banner del Comercio */}
      <section
        aria-label={`Banner de ${nombreComercioMostrar}`}
        className="relative w-full h-36 sm:h-52 md:h-60 rounded-3xl overflow-hidden bg-slate-900 border border-slate-200 shadow-xs"
      >
        <img
          src={bannerSrc}
          alt={`Banner de ${nombreComercioMostrar}`}
          onError={() => setBannerError(true)}
          className="w-full h-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-linear-to-t from-slate-950/70 via-slate-950/20 to-transparent flex items-end justify-between gap-2 sm:gap-4 p-3.5 sm:p-6 min-w-0">
          <div className="min-w-0">
            <span
              className={`text-[9px] sm:text-[10px] font-black uppercase tracking-widest block truncate ${tema.subtituloBanner}`}
            >
              Espacio del Comercio
            </span>
            <h1 className="text-base sm:text-2xl md:text-3xl font-black text-white leading-tight truncate">
              {nombreComercioMostrar}
            </h1>
          </div>

          {vistaAdmin && (
            <button
              type="button"
              onClick={handleAbrirModalBanner}
              className="bg-white/95 hover:bg-white text-slate-900 font-black px-3 sm:px-4 py-2 sm:py-2.5 rounded-2xl text-[10px] sm:text-xs uppercase tracking-wider shadow cursor-pointer shrink-0 whitespace-nowrap transition-transform active:scale-95"
            >
              Cambiar Banner
            </button>
          )}
        </div>
      </section>

      {/* Navegación de Categorías */}
      <CategoryNav
        categorias={categoriasParaNav}
        categoriaSeleccionada={filtroCat}
        onSelectCategoria={setFiltroCat}
        onAddCategory={() => setModalCatOpen(true)}
        onDeleteCategory={handleEliminarCategoria}
        vistaAdmin={vistaAdmin}
        tema={tema}
      />

      {/* Buscador Aislado por Comercio */}
      <div className="bg-white border border-slate-200 rounded-3xl p-3.5 sm:p-4 shadow-xs min-w-0">
        <div className="relative flex items-center">
          <i
            className={`bx bx-search text-lg absolute left-3.5 pointer-events-none ${tema.loaderTexto}`}
          ></i>
          <input
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder={`Buscar en ${nombreComercioMostrar} (nombre, marca, ficha técnica)...`}
            className={`w-full bg-slate-50 border border-slate-200 rounded-2xl pl-10 pr-9 py-2.5 text-xs sm:text-sm text-slate-800 placeholder-slate-400 focus:bg-white focus:ring-2 outline-none transition-all ${tema.inputFoco}`}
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

      {vistaAdmin && (
        <div
          className={`bg-white border-2 ${tema.bordeDestacado} rounded-3xl p-4 sm:p-5 shadow-xl shadow-slate-200/50 flex flex-col gap-4 text-slate-800`}
        >
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-center gap-3 w-full md:w-auto min-w-0">
              <div
                className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl border flex items-center justify-center shrink-0 shadow-inner ${tema.iconoSuave}`}
              >
                <i className="bx bx-shield-alt-2 text-2xl font-black"></i>
              </div>
              <div className="min-w-0">
                <span
                  className={`text-[10px] font-black uppercase tracking-widest inline-block px-2.5 py-0.5 rounded-full mb-1 border truncate max-w-full ${tema.badgeSuave}`}
                >
                  Panel Exclusivo Multi-Comercio ({nombreComercioMostrar})
                </span>
                <h2 className="text-sm sm:text-base md:text-lg font-black text-slate-900 truncate">
                  Gestión de Catálogo ({filtroCat})
                </h2>
              </div>
            </div>

            <button
              type="button"
              onClick={handleAbrirModalProducto}
              disabled={categoriasEditables.length === 0}
              className={`w-full md:w-auto font-black px-5 py-3 rounded-2xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow transition-all cursor-pointer shrink-0 ${
                categoriasEditables.length === 0
                  ? 'bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200'
                  : `${tema.botonPrimario} active:scale-95`
              }`}
            >
              <i className="bx bx-plus text-lg"></i> Agregar Producto
            </button>
          </div>

          {/* Temporizador Oferta Relámpago (Formato HH:MM) */}
          <form
            onSubmit={handleIniciarRelampago}
            className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-orange-800 bg-orange-50 border border-orange-200 px-2.5 py-1 rounded-xl">
                🔥 Tiempo Oferta Relámpago (HH:MM):
              </span>
              <input
                type="text"
                inputMode="numeric"
                pattern="^\d{1,2}:\d{2}$"
                value={duracionRelampagoHHMM}
                onChange={(e) => setDuracionRelampagoHHMM(e.target.value)}
                placeholder="03:00"
                title="Formato HH:MM (ej: 00:10, 01:00, 10:00)"
                className="w-24 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-mono font-black text-slate-800 outline-none"
              />
              <span className="text-[11px] font-bold text-slate-400">
                ej: 00:10 · 01:00 · 10:00
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="bg-orange-600 hover:bg-orange-700 text-white font-black px-3.5 py-1.5 rounded-xl text-[11px] uppercase tracking-wider cursor-pointer"
              >
                {relampagoActivo ? `Reiniciar (${tiempoRestanteRelampago})` : 'Activar Cuenta'}
              </button>
              {relampagoActivo && (
                <button
                  type="button"
                  onClick={handleFinalizarRelampago}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-black px-3 py-1.5 rounded-xl text-[11px] uppercase tracking-wider cursor-pointer border border-slate-200"
                >
                  Ocultar ya
                </button>
              )}
            </div>
          </form>

          {/* Selector de Tema por Comercio */}
          <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                Tema de color de tu tienda:
              </span>
              {guardandoTema && (
                <span className="text-[10px] font-bold text-slate-400 animate-pulse">
                  Guardando...
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              {LISTA_TEMAS_COMERCIO.map((opcionTema) => {
                const seleccionado = tema.id === opcionTema.id;
                return (
                  <button
                    key={opcionTema.id}
                    type="button"
                    onClick={() => handleSeleccionarTema(opcionTema.id)}
                    aria-pressed={seleccionado}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-black border transition-all cursor-pointer ${
                      seleccionado
                        ? `bg-slate-900 text-white border-slate-900 ring-2 ${opcionTema.anilloActivo}`
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    <span
                      className={`w-3 h-3 rounded-full shrink-0 ${opcionTema.swatchClass}`}
                    ></span>
                    <span>{opcionTema.nombre}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pedidos pendientes por WhatsApp (desaparecen al marcar Vendido o Rechazado) */}
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-600">
                Pedidos enviados por WhatsApp en espera ({pedidosPendientes.length})
              </span>
              <div className="flex items-center gap-2 text-[10px] font-black">
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Vendidos: {totalVendidos}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                  Rechazados: {totalRechazados}
                </span>
              </div>
            </div>

            {pedidosPendientes.length === 0 ? (
              <p className="text-[11px] text-slate-400 bg-slate-50 border border-slate-200/80 rounded-2xl px-3 py-2.5 text-center">
                No hay pedidos pendientes por resolver.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                {pedidosPendientes.map((ped) => {
                  const ocupado = procesandoPedidoId === ped.id;
                  return (
                    <div
                      key={ped.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800"
                    >
                      <div className="min-w-0">
                        <p className="font-black truncate">
                          {ped.clienteNombre || 'Cliente'} ·{' '}
                          <span className="font-bold text-slate-700">
                            ${Number(ped.total || 0).toLocaleString('es-AR')}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {(ped.items || [])
                            .map((it) => `${it.cantidad}x ${it.nombre}`)
                            .join(', ')}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={ocupado}
                          onClick={() => handleResolverPedido(ped, 'vendido')}
                          className="px-2.5 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider cursor-pointer border transition-colors bg-white hover:bg-emerald-600 hover:text-white text-emerald-800 border-emerald-300 disabled:opacity-50"
                        >
                          {ocupado ? 'Guardando...' : 'Vendido'}
                        </button>
                        <button
                          type="button"
                          disabled={ocupado}
                          onClick={() => handleResolverPedido(ped, 'rechazado')}
                          className="px-2.5 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider cursor-pointer border transition-colors bg-white hover:bg-rose-600 hover:text-white text-rose-700 border-rose-300 disabled:opacity-50"
                        >
                          Rechazado
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-center py-20">
          <p
            className={`font-bold text-xs uppercase tracking-widest animate-pulse ${tema.loaderTexto}`}
          >
            Sincronizando con tu Base de Datos Aislada...
          </p>
        </div>
      ) : categoriasEditables.length === 0 && vistaAdmin ? (
        <div className="text-center py-16 bg-white backdrop-blur-md rounded-3xl border border-slate-200 p-8 shadow-sm">
          <div
            className={`w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-sm border ${tema.iconoSuave}`}
          >
            <i className="bx bx-folder-plus text-2xl"></i>
          </div>
          <p className="text-slate-900 font-black text-base">
            Aún no hay categorías creadas para este comercio
          </p>
          <p className="text-xs text-slate-500 mt-1 mb-5">
            Crea tu primera categoría para organizar tu inventario privado.
          </p>
          <button
            type="button"
            onClick={() => setModalCatOpen(true)}
            className={`font-black px-6 py-3 rounded-2xl text-xs uppercase tracking-wider shadow-lg transition-transform active:scale-95 cursor-pointer ${tema.botonPrimario}`}
          >
            + Crear Primera Categoría
          </button>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Sección Fuego: Oferta Relámpago (Solo de Contado) - Desaparece y limpia al vencer */}
          {relampagoActivo && productosRelampago.length > 0 && (
            <section className="bg-orange-50/70 border-2 border-orange-300 rounded-3xl p-4 sm:p-5 space-y-4">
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
                    vistaAdmin={vistaAdmin}
                    relampagoActivo={relampagoActivo}
                    modoSeccion="relampago"
                    tema={tema}
                    onEditProduct={handleEditarProducto}
                    onDeleteProduct={handleEliminarProducto}
                    onToggleOutlet={handleToggleOutlet}
                    onToggleRelampago={handleToggleRelampago}
                    onTogglePorPedido={handleTogglePorPedido}
                    onImageClick={handleAbrirCarrusel}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Sección Outlet en la misma pantalla */}
          {productosOutlet.length > 0 && (
            <section className="bg-white border-2 border-slate-200 rounded-3xl p-4 sm:p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm sm:text-base font-black uppercase tracking-wider text-slate-900 flex items-center gap-2">
                  <span>🏷️ Outlet</span>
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
                    vistaAdmin={vistaAdmin}
                    relampagoActivo={relampagoActivo}
                    modoSeccion="outlet"
                    tema={tema}
                    onEditProduct={handleEditarProducto}
                    onDeleteProduct={handleEliminarProducto}
                    onToggleOutlet={handleToggleOutlet}
                    onToggleRelampago={handleToggleRelampago}
                    onTogglePorPedido={handleTogglePorPedido}
                    onImageClick={handleAbrirCarrusel}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Catálogo General / Filtrado */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-black uppercase tracking-wider text-slate-900">
                {filtroCat === 'Todos' ? 'Todos los Productos' : `Categoría: ${filtroCat}`}
              </h2>
              <span className="text-[11px] font-bold text-slate-500">
                {productosCatalogo.length}{' '}
                {productosCatalogo.length === 1 ? 'resultado' : 'resultados'}
              </span>
            </div>

            {productosCatalogo.length === 0 ? (
              <div className="text-center py-16 bg-white backdrop-blur-md rounded-3xl border border-slate-200 p-6 shadow-sm">
                <p className="text-slate-700 font-bold text-sm">
                  {busqueda.trim()
                    ? `No se encontraron productos para "${busqueda.trim()}" en ${nombreComercioMostrar}.`
                    : `No hay productos cargados en la categoría "${filtroCat}".`}
                </p>
                {vistaAdmin && !busqueda.trim() && (
                  <button
                    type="button"
                    onClick={handleAbrirModalProducto}
                    className={`mt-3 px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider shadow cursor-pointer ${tema.botonPrimario}`}
                  >
                    + Cargar el primer producto aquí
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3 md:gap-4 min-w-0">
                {productosCatalogo.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    vistaAdmin={vistaAdmin}
                    relampagoActivo={relampagoActivo}
                    modoSeccion="general"
                    tema={tema}
                    onEditProduct={handleEditarProducto}
                    onDeleteProduct={handleEliminarProducto}
                    onToggleOutlet={handleToggleOutlet}
                    onToggleRelampago={handleToggleRelampago}
                    onTogglePorPedido={handleTogglePorPedido}
                    onImageClick={handleAbrirCarrusel}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Modal Rápido: Configurar Precio Momentáneo de Oferta Relámpago */}
      {modalRelampagoProd && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border-2 border-orange-300 relative">
            <button
              type="button"
              onClick={() => setModalRelampagoProd(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm cursor-pointer"
            >
              ✕
            </button>

            <span className="text-[10px] font-black tracking-widest uppercase px-2.5 py-1 rounded-full bg-orange-100 text-orange-800 border border-orange-200">
              🔥 Oferta Relámpago · Solo de Contado
            </span>
            <h3 className="text-lg font-black text-slate-900 mt-2">
              {modalRelampagoProd.nombre}
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Precio normal actual:{' '}
              <strong className="text-slate-800">
                $
                {Number(
                  modalRelampagoProd.precioOferta || modalRelampagoProd.precio || 0
                ).toLocaleString('es-AR')}
              </strong>
            </p>

            <form
              onSubmit={handleConfirmarRelampago}
              className="space-y-4 mt-4 text-xs font-bold text-slate-600"
            >
              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  ¿A qué precio momentáneo querés ponerlo? ($)
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  autoFocus
                  value={precioRelampagoInput}
                  onChange={(e) => setPrecioRelampagoInput(e.target.value)}
                  placeholder="Ej: 19900"
                  className="w-full bg-orange-50/50 border border-orange-300 rounded-2xl px-4 py-3 text-base font-black text-slate-900 focus:bg-white focus:ring-2 focus:ring-orange-200 outline-none"
                />
              </div>

              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Duración de la oferta relámpago (HH:MM)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="^\d{1,2}:\d{2}$"
                  required
                  value={duracionModalRelampagoHHMM}
                  onChange={(e) => setDuracionModalRelampagoHHMM(e.target.value)}
                  placeholder="03:00"
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm font-mono font-black text-slate-800 outline-none"
                />
                <span className="text-[10px] text-slate-400 font-medium block mt-1">
                  {relampagoActivo
                    ? `Restante actual: ${tiempoRestanteRelampago} (se actualizará al activar)`
                    : 'Ej: 00:10, 01:00, 03:00, 10:00'}
                </span>
              </div>

              <button
                type="submit"
                disabled={guardandoRapido}
                className="w-full bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white font-black py-3.5 rounded-2xl text-xs uppercase tracking-wider shadow-lg cursor-pointer"
              >
                {guardandoRapido ? 'Activando...' : '🔥 Activar Oferta Relámpago'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Rápido: Configurar Rebaja y Motivo de Outlet */}
      {modalOutletProd && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 relative">
            <button
              type="button"
              onClick={() => setModalOutletProd(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm cursor-pointer"
            >
              ✕
            </button>

            <span className="text-[10px] font-black tracking-widest uppercase px-2.5 py-1 rounded-full bg-slate-900 text-amber-300">
              🏷️ Enviar a Outlet
            </span>
            <h3 className="text-lg font-black text-slate-900 mt-2">{modalOutletProd.nombre}</h3>
            <p className="text-xs text-slate-500 mt-1">
              Precio normal:{' '}
              <strong className="text-slate-800">
                $
                {Number(
                  modalOutletProd.precioOferta || modalOutletProd.precio || 0
                ).toLocaleString('es-AR')}
              </strong>
            </p>

            <form
              onSubmit={handleConfirmarOutlet}
              className="space-y-4 mt-4 text-xs font-bold text-slate-600"
            >
              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Precio de rebaja en Outlet ($)
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  autoFocus
                  value={precioOutletInput}
                  onChange={(e) => setPrecioOutletInput(e.target.value)}
                  placeholder="Ej: 15000"
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-base font-black text-slate-900 focus:bg-white focus:ring-2 outline-none ${tema.inputFoco}`}
                />
              </div>

              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Motivo / detalle (rayado, caja dañada, último talle, etc.)
                </label>
                <textarea
                  rows={2}
                  required
                  value={motivoOutletInput}
                  onChange={(e) => setMotivoOutletInput(e.target.value)}
                  placeholder="Ej: Pequeño detalle estético en el lateral / Caja abierta"
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs text-slate-800 font-normal placeholder-slate-400 focus:bg-white focus:ring-2 outline-none resize-none ${tema.inputFoco}`}
                />
              </div>

              <button
                type="submit"
                disabled={guardandoRapido}
                className={`w-full disabled:opacity-60 font-black py-3.5 rounded-2xl text-xs uppercase tracking-wider shadow-lg cursor-pointer ${tema.botonPrimario}`}
              >
                {guardandoRapido ? 'Guardando...' : '🏷️ Publicar en Outlet'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Carrusel Ampliado */}
      {carruselProducto && (
        <div
          onClick={handleCerrarCarrusel}
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-xl w-full p-5 md:p-6 shadow-2xl border border-slate-200 relative"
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
              <h3 className="text-base md:text-lg font-black text-slate-900 mt-1.5">
                {carruselProducto.nombre}
              </h3>
            </div>

            <div className="relative w-full h-64 sm:h-80 bg-slate-50 rounded-2xl border border-slate-200 overflow-hidden">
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
              <p className="mt-4 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-2xl p-3 leading-relaxed">
                {carruselProducto.descripcion}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Modal Configurar Banner del Comercio */}
      {modalBannerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 transition-all duration-300">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100 relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setModalBannerOpen(false)}
              className="absolute top-5 right-5 text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm transition-colors cursor-pointer"
            >
              ✕
            </button>
            <div className="mb-4">
              <span
                className={`text-[10px] font-black tracking-widest uppercase px-2.5 py-1 rounded-full border ${tema.badgeSuave}`}
              >
                Identidad Visual
              </span>
              <h3 className="text-lg font-black text-slate-900 tracking-tight mt-2">
                Banner de {nombreComercioMostrar}
              </h3>
            </div>

            <div
              className={`border rounded-2xl p-3 mb-4 text-[11px] leading-relaxed ${tema.panelTalles}`}
            >
              <p className="font-black uppercase tracking-wider text-[10px] mb-1">
                💡 Medida recomendada para que quede perfecto:
              </p>
              <p className="font-semibold">
                Usá una imagen <strong>horizontal (apaisada)</strong> de{' '}
                <strong>1200 × 300 px</strong> o <strong>1200 × 400 px</strong> (proporción{' '}
                <strong>4:1</strong> o <strong>3:1</strong>, aprox. <strong>31,7 × 7,9 cm</strong> o{' '}
                <strong>31,7 × 10,6 cm</strong> a 96 ppp) en formato <strong>JPG o PNG</strong>.
              </p>
              <p className="font-normal text-slate-600 mt-1">
                Centrá tu logo o diseño principal en el medio y evitá poner textos chicos en los
                bordes inferiores o en la esquina inferior derecha (donde va el botón{' '}
                <em>Cambiar Banner</em>).
              </p>
            </div>

            <form onSubmit={handleGuardarBanner} className="space-y-4 text-xs font-bold text-slate-600">
              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Subir Imagen desde el Dispositivo
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleBannerArchivoChange}
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm text-slate-800 font-normal file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-black cursor-pointer outline-none transition-all ${tema.fileBtn}`}
                />
              </div>

              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  O Pegar URL de Imagen
                </label>
                <input
                  type="text"
                  value={bannerUrlInput}
                  onChange={(e) => setBannerUrlInput(e.target.value)}
                  placeholder="https://..."
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-800 font-normal placeholder-slate-400 focus:bg-white focus:ring-2 outline-none transition-all ${tema.inputFoco}`}
                />
              </div>

              {avisoBanner && (
                <p className="text-xs font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-2xl p-3">
                  {avisoBanner}
                </p>
              )}

              <button
                type="submit"
                disabled={guardandoBanner}
                className={`w-full disabled:opacity-60 font-black py-3.5 rounded-2xl text-xs uppercase tracking-wider shadow-lg transition-transform active:scale-95 cursor-pointer ${tema.botonPrimario}`}
              >
                {guardandoBanner ? 'Guardando...' : 'Guardar Banner 🚀'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Nueva Categoría */}
      {modalCatOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 transition-all duration-300">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-100 relative">
            <button
              type="button"
              onClick={() => setModalCatOpen(false)}
              className="absolute top-5 right-5 text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm transition-colors cursor-pointer"
            >
              ✕
            </button>
            <div className="mb-4">
              <span
                className={`text-[10px] font-black tracking-widest uppercase px-2.5 py-1 rounded-full border ${tema.badgeSuave}`}
              >
                SaaS Config
              </span>
              <h3 className="text-lg font-black text-slate-900 tracking-tight mt-2">
                Nueva Categoría
              </h3>
            </div>
            <form onSubmit={handleCrearCategoria} className="space-y-4">
              <input
                type="text"
                required
                value={nuevaCat}
                onChange={(e) => setNuevaCat(e.target.value)}
                placeholder="Ej: Bebidas, Almacén..."
                className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-800 placeholder-slate-400 focus:bg-white focus:ring-2 outline-none transition-all ${tema.inputFoco}`}
              />
              <button
                type="submit"
                className={`w-full font-black py-3.5 rounded-2xl text-xs uppercase tracking-wider shadow-lg transition-transform active:scale-95 cursor-pointer ${tema.botonPrimario}`}
              >
                Guardar Categoría 🚀
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Nuevo / Editar Producto */}
      {modalProdOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 transition-all duration-300">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 md:p-8 shadow-2xl border border-slate-100 relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => {
                setModalProdOpen(false);
                setProductoEditandoId(null);
                setAvisoProd('');
              }}
              className="absolute top-5 right-5 text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm transition-colors cursor-pointer"
            >
              ✕
            </button>
            <div className="mb-4">
              <span
                className={`text-[10px] font-black tracking-widest uppercase px-2.5 py-1 rounded-full border ${tema.badgeSuave}`}
              >
                Inventario SaaS
              </span>
              <h3 className="text-lg md:text-xl font-black text-slate-900 tracking-tight mt-2">
                {productoEditandoId ? 'Editar Producto' : 'Nuevo Producto'}
              </h3>
            </div>
            <form
              onSubmit={handleGuardarProducto}
              className="space-y-3.5 text-xs font-bold text-slate-600"
            >
              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Categoría
                </label>
                <select
                  value={nuevoProd.categoria}
                  onChange={(e) => setNuevoProd({ ...nuevoProd, categoria: e.target.value })}
                  required
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-800 font-normal focus:bg-white focus:ring-2 outline-none transition-all ${tema.inputFoco}`}
                >
                  <option value="" disabled>
                    Seleccioná una categoría
                  </option>
                  {categoriasEditables.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Nombre del Producto
                </label>
                <input
                  type="text"
                  required
                  value={nuevoProd.nombre}
                  onChange={(e) => setNuevoProd({ ...nuevoProd, nombre: e.target.value })}
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-800 font-normal placeholder-slate-400 focus:bg-white focus:ring-2 outline-none transition-all ${tema.inputFoco}`}
                  placeholder="Ej: Zapatillas Urbanas / Remera"
                />
              </div>

              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Sección / Tipo de Promoción
                </label>
                <select
                  value={nuevoProd.tipoPromo}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNuevoProd((prev) => ({
                      ...prev,
                      tipoPromo: val,
                      soloContado: val === 'relampago_contado',
                      etiqueta:
                        val === 'relampago_contado'
                          ? 'RELÁMPAGO · CONTADO'
                          : val === 'outlet'
                          ? 'OUTLET'
                          : 'OFERTA'
                    }));
                  }}
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-800 font-normal focus:bg-white focus:ring-2 outline-none transition-all ${tema.inputFoco}`}
                >
                  <option value="oferta">Oferta Estándar</option>
                  <option value="outlet">🏷️ Outlet (con rebaja y motivo)</option>
                  <option value="relampago_contado">
                    🔥 Oferta Relámpago (Solo de Contado)
                  </option>
                </select>
              </div>

              {nuevoProd.tipoPromo === 'relampago_contado' && (
                <div className="bg-orange-50 border border-orange-200 rounded-2xl p-3">
                  <label className="block uppercase tracking-wider mb-1 text-[10px] text-orange-900">
                    Precio momentáneo Relámpago ($)
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={nuevoProd.precioRelampago}
                    onChange={(e) =>
                      setNuevoProd({ ...nuevoProd, precioRelampago: e.target.value })
                    }
                    placeholder="Ej: 19900"
                    className="w-full bg-white border border-orange-300 rounded-xl px-3 py-2 text-xs text-slate-900 font-black outline-none"
                  />
                </div>
              )}

              {nuevoProd.tipoPromo === 'outlet' && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 space-y-2">
                  <div>
                    <label className="block uppercase tracking-wider mb-1 text-[10px] text-amber-900">
                      Precio de rebaja Outlet ($)
                    </label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={nuevoProd.precioOutlet}
                      onChange={(e) =>
                        setNuevoProd({ ...nuevoProd, precioOutlet: e.target.value })
                      }
                      placeholder="Ej: 15000"
                      className="w-full bg-white border border-amber-300 rounded-xl px-3 py-2 text-xs text-slate-900 font-black outline-none"
                    />
                  </div>
                  <div>
                    <label className="block uppercase tracking-wider mb-1 text-[10px] text-amber-900">
                      Motivo de Outlet (rayado, caja dañada, etc.)
                    </label>
                    <input
                      type="text"
                      required
                      value={nuevoProd.motivoOutlet}
                      onChange={(e) =>
                        setNuevoProd({ ...nuevoProd, motivoOutlet: e.target.value })
                      }
                      placeholder="Ej: Pequeña raya en lateral"
                      className="w-full bg-white border border-amber-300 rounded-xl px-3 py-2 text-xs text-slate-800 font-normal outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-2.5">
                <label className="block uppercase tracking-wider text-[10px] text-slate-600">
                  Disponibilidad / Stock (Opcional)
                </label>
                <select
                  value={nuevoProd.disponibilidad}
                  onChange={(e) =>
                    setNuevoProd({ ...nuevoProd, disponibilidad: e.target.value })
                  }
                  className={`w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 font-medium outline-none ${tema.inputFoco}`}
                >
                  <option value="normal">Disponible (sin contador de stock)</option>
                  <option value="con_stock">Control de Stock numérico (descuenta al comprar)</option>
                  <option value="por_pedido">Por Pedido (etiqueta 📦 Por Pedido)</option>
                </select>

                {nuevoProd.disponibilidad === 'con_stock' && !nuevoProd.usaTalles && (
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">
                      Unidades disponibles:
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="999"
                      required
                      value={nuevoProd.stock}
                      onChange={(e) => setNuevoProd({ ...nuevoProd, stock: e.target.value })}
                      placeholder="Ej: 10"
                      className={`w-24 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-center text-slate-800 font-black outline-none ${tema.inputFoco}`}
                    />
                  </div>
                )}

                {nuevoProd.disponibilidad === 'por_pedido' && (
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">
                      Demora estimada (opcional):
                    </label>
                    <input
                      type="text"
                      value={nuevoProd.demoraPedido}
                      onChange={(e) =>
                        setNuevoProd({ ...nuevoProd, demoraPedido: e.target.value })
                      }
                      placeholder="Ej: 48 hs / A coordinar"
                      className={`w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 font-medium outline-none ${tema.inputFoco}`}
                    />
                  </div>
                )}
              </div>

              <div className={`border rounded-2xl p-3 space-y-2.5 ${tema.panelTalles}`}>
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={nuevoProd.usaTalles}
                    onChange={(e) => setNuevoProd({ ...nuevoProd, usaTalles: e.target.checked })}
                    className={`w-4 h-4 rounded border-slate-300 cursor-pointer ${tema.checkBox}`}
                  />
                  <span className="text-xs font-black">
                    ¿Este producto vende con talles? (Remeras, Zapatillas, etc.)
                  </span>
                </label>

                {nuevoProd.usaTalles && (
                  <div className="pt-1 space-y-2.5">
                    <div>
                      <label className="block text-[10px] uppercase font-bold mb-1">
                        Escribí los talles separados por comas:
                      </label>
                      <input
                        type="text"
                        required={nuevoProd.usaTalles}
                        value={nuevoProd.tallesInput}
                        onChange={(e) =>
                          setNuevoProd({ ...nuevoProd, tallesInput: e.target.value })
                        }
                        placeholder="Ej: S, M, L, XL o 39, 40, 41"
                        className={`w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 font-medium placeholder-slate-400 focus:ring-2 outline-none transition-all ${tema.inputFoco}`}
                      />
                    </div>

                    {tallesFormularioActuales.length > 0 && (
                      <div>
                        <label className="block text-[10px] uppercase font-bold mb-1">
                          Precio{nuevoProd.disponibilidad === 'con_stock' ? ' y stock' : ''} por talle:
                        </label>
                        <div className="grid grid-cols-1 gap-2">
                          {tallesFormularioActuales.map((t) => (
                            <div
                              key={t}
                              className="bg-white border border-slate-200 rounded-xl px-3 py-2 flex items-center gap-2.5"
                            >
                              <span className="text-[11px] font-black text-slate-800 min-w-[3.5rem] shrink-0">
                                Talle {t}
                              </span>
                              <div className="flex-1 min-w-0">
                                <span className="text-[9px] uppercase font-bold text-slate-400 block">
                                  Precio ($)
                                </span>
                                <input
                                  type="number"
                                  min="0"
                                  max="999999"
                                  value={nuevoProd.precioPorTalle?.[t] ?? ''}
                                  onChange={(e) =>
                                    setNuevoProd((prev) => ({
                                      ...prev,
                                      precioPorTalle: {
                                        ...(prev.precioPorTalle || {}),
                                        [t]: e.target.value
                                      }
                                    }))
                                  }
                                  placeholder={nuevoProd.precioOferta || '0'}
                                  className="w-full mt-0.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-black text-slate-900 outline-none"
                                />
                              </div>
                              {nuevoProd.disponibilidad === 'con_stock' && (
                                <div className="w-14 shrink-0">
                                  <span className="text-[9px] uppercase font-bold text-slate-400 block text-center">
                                    Stock
                                  </span>
                                  <input
                                    type="number"
                                    min="0"
                                    max="999"
                                    value={nuevoProd.stockPorTalle?.[t] ?? ''}
                                    onChange={(e) =>
                                      setNuevoProd((prev) => ({
                                        ...prev,
                                        stockPorTalle: {
                                          ...(prev.stockPorTalle || {}),
                                          [t]: e.target.value
                                        }
                                      }))
                                    }
                                    placeholder="0"
                                    className="w-full mt-0.5 bg-slate-50 border border-slate-200 rounded-lg px-1.5 py-1 text-xs text-center font-black text-slate-900 outline-none"
                                  />
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                        <p className="text-[10px] font-medium text-slate-500 mt-1">
                          Si dejás el precio de un talle vacío, se usará el precio base ($
                          {nuevoProd.precioOferta || '0'}).
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  {nuevoProd.usaTalles ? 'Precio Base ($) *' : 'Precio Normal / Oferta ($)'}
                </label>
                <input
                  type="number"
                  required
                  value={nuevoProd.precioOferta}
                  onChange={(e) =>
                    setNuevoProd({ ...nuevoProd, precioOferta: e.target.value })
                  }
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-800 font-normal placeholder-slate-400 focus:bg-white focus:ring-2 outline-none transition-all ${tema.inputFoco}`}
                  placeholder="2899"
                />
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="block text-[10px] uppercase font-black tracking-wider text-slate-700">
                    Ficha Técnica Básica (Opcional)
                  </span>
                  <button
                    type="button"
                    onClick={handleAgregarCampoExtra}
                    className={`text-[10px] font-black uppercase tracking-wider border px-2 py-1 rounded-lg cursor-pointer ${tema.badgeSuave}`}
                  >
                    + Campo (Litros, etc.)
                  </button>
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">
                    Descripción breve
                  </label>
                  <textarea
                    rows={2}
                    value={nuevoProd.descripcion}
                    onChange={(e) => setNuevoProd({ ...nuevoProd, descripcion: e.target.value })}
                    placeholder="Ej: Terminación reforzada, uso diario..."
                    className={`w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 font-normal placeholder-slate-400 focus:ring-2 outline-none transition-all resize-none ${tema.inputFoco}`}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">
                      Marca
                    </label>
                    <input
                      type="text"
                      value={nuevoProd.fichaMarca}
                      onChange={(e) => setNuevoProd({ ...nuevoProd, fichaMarca: e.target.value })}
                      placeholder="Ej: Gladius"
                      className={`w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs text-slate-800 font-normal placeholder-slate-400 outline-none ${tema.inputFoco}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">
                      Material
                    </label>
                    <input
                      type="text"
                      value={nuevoProd.fichaMaterial}
                      onChange={(e) => setNuevoProd({ ...nuevoProd, fichaMaterial: e.target.value })}
                      placeholder="Ej: Algodón"
                      className={`w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs text-slate-800 font-normal placeholder-slate-400 outline-none ${tema.inputFoco}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">
                      Medidas
                    </label>
                    <input
                      type="text"
                      value={nuevoProd.fichaMedidas}
                      onChange={(e) => setNuevoProd({ ...nuevoProd, fichaMedidas: e.target.value })}
                      placeholder="Ej: 80cm / Estándar"
                      className={`w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs text-slate-800 font-normal placeholder-slate-400 outline-none ${tema.inputFoco}`}
                    />
                  </div>
                </div>

                {(nuevoProd.camposExtra || []).length > 0 && (
                  <div className="space-y-2 pt-1">
                    {nuevoProd.camposExtra.map((campo) => (
                      <div key={campo.id} className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={campo.clave}
                          onChange={(e) =>
                            handleCambioCampoExtra(campo.id, 'clave', e.target.value)
                          }
                          placeholder="Campo (ej: Litros)"
                          className={`w-2/5 bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 font-normal placeholder-slate-400 outline-none ${tema.inputFoco}`}
                        />
                        <input
                          type="text"
                          value={campo.valor}
                          onChange={(e) =>
                            handleCambioCampoExtra(campo.id, 'valor', e.target.value)
                          }
                          placeholder="Valor (ej: 5L)"
                          className={`w-2/5 bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 font-normal placeholder-slate-400 outline-none ${tema.inputFoco}`}
                        />
                        <button
                          type="button"
                          onClick={() => handleEliminarCampoExtra(campo.id)}
                          aria-label="Eliminar campo técnico"
                          className="w-1/5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-xl py-1.5 text-xs font-black cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Imágenes del Producto (Opcional · {cantidadImagenesActuales}/{MAX_IMAGENES_PRODUCTO} máx.)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={cantidadImagenesActuales >= MAX_IMAGENES_PRODUCTO}
                  onChange={handleImagenesChange}
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm text-slate-800 font-normal file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-black disabled:opacity-60 cursor-pointer outline-none transition-all ${tema.fileBtn}`}
                />

                {cantidadImagenesActuales > 0 && (
                  <div className="flex items-center gap-2 mt-2.5">
                    {nuevoProd.imagenes.map((imgSrc, idx) => (
                      <div
                        key={idx}
                        className="relative w-14 h-14 rounded-xl overflow-hidden border border-slate-200 bg-slate-50 shrink-0"
                      >
                        <img
                          src={imgSrc}
                          alt={`Vista previa ${idx + 1}`}
                          className="w-full h-full object-contain"
                        />
                        <button
                          type="button"
                          onClick={() => handleQuitarImagen(idx)}
                          aria-label={`Quitar imagen ${idx + 1}`}
                          className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {avisoProd && (
                <p className="text-xs font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-2xl p-3">
                  {avisoProd}
                </p>
              )}

              <button
                type="submit"
                disabled={guardandoProd}
                className={`w-full disabled:opacity-60 font-black py-3.5 rounded-2xl uppercase tracking-wider text-xs md:text-sm shadow-lg transition-transform active:scale-95 cursor-pointer mt-2 ${tema.botonPrimario}`}
              >
                {guardandoProd
                  ? 'Guardando...'
                  : productoEditandoId
                  ? 'Guardar Cambios 🚀'
                  : 'Publicar en Mi Tienda 🚀'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
