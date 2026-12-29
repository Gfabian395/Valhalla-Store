import React, { useState, useEffect, useRef } from 'react';
import { ProductCard } from '../components/store/ProductCard';
import { CategoryNav } from '../components/store/CategoryNav';
import { CategoryModal } from '../components/modals/CategoryModal';
import { ProductModal } from '../components/modals/ProductModal';
import { db } from '../services/firebase';
import {
  collection,
  getDocs,
  doc,
  getDoc,
  updateDoc,
  deleteDoc,
  writeBatch
} from 'firebase/firestore';
import { obtenerTemaComercio } from '../utils/temasComercio';

const BANNER_POR_DEFECTO = '/StoreGladius.png';
const MAX_IMAGENES_PRODUCTO = 3;
const MAX_ANCHO_IMAGEN = 640;
const CALIDAD_JPEG = 0.62;
const LIMITE_BYTES_FIRESTORE_SEGURO = 900000;
const CLAVES_BASE_FICHA = ['marca', 'material', 'medidas'];
const TAMANO_LOTE_FIRESTORE = 450;

const estadoInicialProducto = (categoriaSugerida = '', categoriaIdSugerida = '') => ({
  nombre: '',
  precioOferta: '',
  imagen: '',
  imagenes: [],
  categoria: categoriaSugerida,
  categoriaId: categoriaIdSugerida,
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
  descripcion: '',
  fichaMarca: '',
  fichaMaterial: '',
  fichaMedidas: '',
  camposExtra: []
});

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
        resolve(canvas.toDataURL('image/jpeg', calidad));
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

export const Home = ({ vistaAdmin, storeId: storeIdProp, colorTema: colorTemaProp }) => {
  const [productos, setProductos] = useState([]);
  const [categoriasDocs, setCategoriasDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filtroCat, setFiltroCat] = useState('Todos');
  const [busqueda, setBusqueda] = useState('');

  const [relampagoExpiraEn, setRelampagoExpiraEn] = useState(null);
  const [ahoraMs, setAhoraMs] = useState(() => Date.now());
  const limpiezaVencidaEnCursoRef = useRef(false);

  const [modalRelampagoProd, setModalRelampagoProd] = useState(null);
  const [precioRelampagoInput, setPrecioRelampagoInput] = useState('');
  const [duracionModalRelampagoHHMM, setDuracionModalRelampagoHHMM] = useState('01:00');
  const [guardandoRapido, setGuardandoRapido] = useState(false);

  const [modalOutletProd, setModalOutletProd] = useState(null);
  const [precioOutletInput, setPrecioOutletInput] = useState('');
  const [motivoOutletInput, setMotivoOutletInput] = useState('');

  const [modalProdOpen, setModalProdOpen] = useState(false);
  const [modalCatOpen, setModalCatOpen] = useState(false);
  const [modalBannerOpen, setModalBannerOpen] = useState(false);
  const [productoEditandoId, setProductoEditandoId] = useState(null);

  const [carruselProducto, setCarruselProducto] = useState(null);
  const [carruselIdx, setCarruselIdx] = useState(0);

  const [bannerUrlInput, setBannerUrlInput] = useState('');
  const [bannerComercio, setBannerComercio] = useState('');
  const [bannerError, setBannerError] = useState(false);
  const [guardandoBanner, setGuardandoBanner] = useState(false);
  const [avisoBanner, setAvisoBanner] = useState('');

  const [nuevoProd, setNuevoProd] = useState(() => estadoInicialProducto());

  const storeId = storeIdProp || localStorage.getItem('valhalla_store_id') || '';
  const comercioGuardado = (() => {
    try {
      return JSON.parse(localStorage.getItem('valhalla_comercio')) || {};
    } catch {
      return {};
    }
  })();

  const [colorTema, setColorTema] = useState(
    () => colorTemaProp || comercioGuardado.colorTema || 'emerald'
  );

  useEffect(() => {
    if (colorTemaProp) {
      setColorTema(colorTemaProp);
    }
  }, [colorTemaProp]);

  useEffect(() => {
    const sincronizarTema = (evento) => {
      const actual = (() => {
        try {
          return JSON.parse(localStorage.getItem('valhalla_comercio')) || {};
        } catch {
          return {};
        }
      })();
      setColorTema(
        evento?.detail?.colorTema || colorTemaProp || actual.colorTema || 'emerald'
      );
    };

    window.addEventListener('valhalla:tema-cambiado', sincronizarTema);
    window.addEventListener('valhalla:comercio-actualizado', sincronizarTema);
    window.addEventListener('storage', sincronizarTema);
    return () => {
      window.removeEventListener('valhalla:tema-cambiado', sincronizarTema);
      window.removeEventListener('valhalla:comercio-actualizado', sincronizarTema);
      window.removeEventListener('storage', sincronizarTema);
    };
  }, [colorTemaProp]);

  const tema = obtenerTemaComercio(colorTema);

  useEffect(() => {
    const timer = setInterval(() => {
      setAhoraMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const resolverCategoriaIdProducto = (product) => {
    const nombreCat = String(product?.categoria || '').trim().toLowerCase();
    const encontradaPorNombre = categoriasDocs.find(
      (c) => String(c.nombre || '').trim().toLowerCase() === nombreCat
    );
    if (encontradaPorNombre?.id) return encontradaPorNombre.id;
    if (product?.categoriaId) return product.categoriaId;
    return '';
  };

  const docProductoRef = (product) => {
    const categoriaId = resolverCategoriaIdProducto(product);
    if (!storeId || !categoriaId || !product?.id) return null;
    return doc(
      db,
      'comercios',
      storeId,
      'categorias',
      categoriaId,
      'productos',
      product.id
    );
  };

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
          afectados.map((p) => {
            const ref = docProductoRef(p);
            if (!ref) return Promise.resolve();
            return updateDoc(ref, payloadLimpio).catch((err) =>
              console.warn('No se pudo limpiar promo vencida:', p.id, err)
            );
          })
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
      setColorTema(colorTemaProp || comercioGuardado.colorTema || 'emerald');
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
        const temaActual =
          colorTemaProp || dataComercio.colorTema || comercioGuardado.colorTema || 'emerald';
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
        setColorTema(colorTemaProp || comercioGuardado.colorTema || 'emerald');
        setRelampagoExpiraEn(expiraActual);
      }

      const catSnapshot = await getDocs(collection(db, 'comercios', storeId, 'categorias'));
      const listaCats = catSnapshot.docs
        .map((item) => ({ id: item.id, nombre: item.data().nombre }))
        .filter((c) => Boolean(c.nombre));

      setCategoriasDocs(listaCats);

      const nombresActuales = listaCats.map((c) => c.nombre);
      if (filtroCat !== 'Todos' && !nombresActuales.includes(filtroCat)) {
        setFiltroCat('Todos');
      }

      const productosPorCategoria = await Promise.all(
        listaCats.map(async (cat) => {
          const prodSnap = await getDocs(
            collection(db, 'comercios', storeId, 'categorias', cat.id, 'productos')
          );
          return prodSnap.docs.map((item) => ({
            id: item.id,
            categoriaId: cat.id,
            categoria: item.data().categoria || cat.nombre,
            ...item.data()
          }));
        })
      );

      let listaProds = productosPorCategoria.flat();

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
            vencidos.map((p) => {
              if (!p.categoriaId) return Promise.resolve();
              return updateDoc(
                doc(
                  db,
                  'comercios',
                  storeId,
                  'categorias',
                  p.categoriaId,
                  'productos',
                  p.id
                ),
                payloadLimpio
              ).catch(() => {});
            })
          );
          listaProds = listaProds.map((p) =>
            esProductoRelampagoMarcado(p) ? { ...p, ...payloadLimpio } : p
          );
        }
        await updateDoc(comercioDocRef, { relampagoExpiraEn: null }).catch(() => {});
        setRelampagoExpiraEn(null);
      }

      setProductos(listaProds);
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
        const ref = docProductoRef(product);
        if (!ref) return;
        await updateDoc(ref, actualizado);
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
      const ref = docProductoRef(modalOutletProd);
      if (!ref) return;
      await updateDoc(ref, actualizado);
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
        const ref = docProductoRef(product);
        if (!ref) return;
        await updateDoc(ref, actualizado);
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
    setDuracionModalRelampagoHHMM(comercioGuardado.duracionRelampagoHHMM || '01:00');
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
      const ref = docProductoRef(modalRelampagoProd);
      if (!ref) return;
      await updateDoc(ref, actualizado);
      setProductos((prev) =>
        prev.map((p) => (p.id === modalRelampagoProd.id ? { ...p, ...actualizado } : p))
      );

      const duracionStr = duracionModalRelampagoHHMM || '01:00';
      const msDuracion = parsearDuracionHHMM(duracionStr);
      const nuevaExpiracion = Date.now() + (msDuracion > 0 ? msDuracion : 60 * 1000);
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
      const ref = docProductoRef(product);
      if (!ref) return;
      await updateDoc(ref, actualizado);
      setProductos((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, ...actualizado } : p))
      );
    } catch (error) {
      console.error('Error al actualizar Por Pedido:', error);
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
        await updateDoc(doc(db, 'comercios', storeId), { bannerUrl: urlLimpia });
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
    setProductoEditandoId(null);
    const categoriaSugerida = filtroCat !== 'Todos' ? filtroCat : categoriasEditables[0] || '';
    const catObj = categoriasDocs.find((c) => c.nombre === categoriaSugerida);
    setNuevoProd(estadoInicialProducto(categoriaSugerida, catObj?.id || ''));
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
        : product.tipoPromo || 'oferta';

    setProductoEditandoId(product.id);
    setNuevoProd({
      ...estadoInicialProducto(
        product.categoria || categoriasEditables[0] || '',
        resolverCategoriaIdProducto(product)
      ),
      nombre: product.nombre || '',
      precioOferta:
        product.precioOferta !== undefined && product.precioOferta !== null
          ? String(product.precioOferta)
          : product.precio !== undefined && product.precio !== null
            ? String(product.precio)
            : '',
      imagen: imgsPrevias[0] || '',
      imagenes: imgsPrevias,
      categoria: product.categoria || categoriasEditables[0] || '',
      tipoPromo: tipoPromoDetectado,
      etiqueta: product.etiqueta || 'OFERTA',
      soloContado: Boolean(product.soloContado || esRelampago),
      precioRelampago:
        product.precioRelampago !== undefined && product.precioRelampago !== null
          ? String(product.precioRelampago)
          : '',
      precioOutlet:
        product.precioOutlet !== undefined && product.precioOutlet !== null
          ? String(product.precioOutlet)
          : '',
      motivoOutlet: product.motivoOutlet || '',
      disponibilidad: product.disponibilidad || 'normal',
      stock:
        product.stock !== undefined && product.stock !== null
          ? String(product.stock)
          : '',
      stockPorTalle: product.stockPorTalle || {},
      precioPorTalle: product.precioPorTalle || {},
      demoraPedido: product.demoraPedido || '',
      usaTalles: Boolean(product.usaTalles),
      tallesInput: Array.isArray(product.talles) ? product.talles.join(', ') : '',
      descripcion: product.descripcion || '',
      fichaMarca: obtenerValorFicha(product.fichaTecnica, 'marca'),
      fichaMaterial: obtenerValorFicha(product.fichaTecnica, 'material'),
      fichaMedidas: obtenerValorFicha(product.fichaTecnica, 'medidas'),
      camposExtra: extraerCamposExtraFicha(product.fichaTecnica)
    });
    setModalProdOpen(true);
  };

  const handleProductoGuardado = (prodGuardado) => {
    if (prodGuardado?.id) {
      setProductos((prev) => {
        const sinAnterior = prev.filter(
          (p) => p.id !== productoEditandoId && p.id !== prodGuardado.id
        );
        return [prodGuardado, ...sinAnterior];
      });
      if (prodGuardado.tipoPromo === 'relampago_contado' && !relampagoActivo) {
        const duracionStr = comercioGuardado.duracionRelampagoHHMM || '01:00';
        const msDuracion = parsearDuracionHHMM(duracionStr);
        actualizarExpiracionRelampago(
          Date.now() + (msDuracion > 0 ? msDuracion : 60 * 1000)
        ).catch(() => {});
      }
    } else {
      fetchDataFromFirebase();
    }
    setProductoEditandoId(null);
  };

  const handleEliminarProducto = async (productOrId) => {
    const product =
      typeof productOrId === 'string'
        ? productos.find((p) => p.id === productOrId)
        : productOrId;
    if (!storeId || !product?.id) return;
    const ref = docProductoRef(product);
    if (!ref) return;
    try {
      await deleteDoc(ref);
      setProductos((prev) => prev.filter((p) => p.id !== product.id));
    } catch (error) {
      console.error('Error al eliminar producto:', error);
    }
  };

  const handleEliminarCategoria = async (categoriaObj) => {
    if (!storeId || !categoriaObj?.id || categoriaObj.id === '__todos__') return;
    try {
      const prodsSnap = await getDocs(
        collection(db, 'comercios', storeId, 'categorias', categoriaObj.id, 'productos')
      );

      const docs = prodsSnap.docs;
      for (let i = 0; i < docs.length; i += TAMANO_LOTE_FIRESTORE) {
        const batch = writeBatch(db);
        docs.slice(i, i + TAMANO_LOTE_FIRESTORE).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }

      await deleteDoc(doc(db, 'comercios', storeId, 'categorias', categoriaObj.id));
      setCategoriasDocs((prev) => prev.filter((c) => c.id !== categoriaObj.id));
      setProductos((prev) =>
        prev.filter(
          (p) =>
            p.categoriaId !== categoriaObj.id &&
            String(p.categoria || '').trim().toLowerCase() !==
              String(categoriaObj.nombre || '').trim().toLowerCase()
        )
      );
      if (filtroCat === categoriaObj.nombre) {
        setFiltroCat('Todos');
      }
    } catch (error) {
      console.error('Error al eliminar categoría y sus productos:', error);
    }
  };

  const nombreComercioMostrar =
    comercioGuardado.name || comercioGuardado.nombreComercio || 'Valhalla Store';

  const bannerSrc = !bannerError && bannerComercio ? bannerComercio : BANNER_POR_DEFECTO;

  const productosFiltradosBase = productos.filter((product) => {
    const coincideCat =
      filtroCat === 'Todos' ||
      String(product.categoria || '').toLowerCase() === filtroCat.toLowerCase();
    return coincideCat && coincideConBusqueda(product, busqueda);
  });

  const productosRelampago = productosFiltradosBase.filter((p) =>
    esProductoRelampagoMarcado(p)
  );
  const productosOutlet = productosFiltradosBase.filter((p) => esProductoOutlet(p));
  const productosCatalogo = productosFiltradosBase;

  const slidesCarrusel = carruselProducto ? obtenerImagenesProducto(carruselProducto) : [];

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

      {/* Barra de Gestión de Catálogo */}
      {vistaAdmin && (
        <div
          className={`bg-white border-2 ${tema.bordeDestacado} rounded-3xl p-4 sm:p-5 shadow-xl shadow-slate-200/50 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-slate-800`}
        >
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
            Creá tu primera categoría para organizar tu inventario privado.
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
                    onDeleteProduct={() => handleEliminarProducto(product)}
                    onToggleOutlet={handleToggleOutlet}
                    onToggleRelampago={handleToggleRelampago}
                    onTogglePorPedido={handleTogglePorPedido}
                    onImageClick={handleAbrirCarrusel}
                  />
                ))}
              </div>
            </section>
          )}

          {productosOutlet.length > 0 && (
            <section className="bg-white border-2 border-slate-200 rounded-3xl p-4 sm:p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm sm:text-base font-black uppercase tracking-wider text-slate-900 flex items-center gap-2">
                  <span>🏷️ Outlet</span>
                </h2>
                <span className="text-[11px] font-bold text-slate-500">
                  {productosOutlet.length}{' '}
                  {productosOutlet.length === 1 ? 'producto' : 'productos'}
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
                    onDeleteProduct={() => handleEliminarProducto(product)}
                    onToggleOutlet={handleToggleOutlet}
                    onToggleRelampago={handleToggleRelampago}
                    onTogglePorPedido={handleTogglePorPedido}
                    onImageClick={handleAbrirCarrusel}
                  />
                ))}
              </div>
            </section>
          )}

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
                    onDeleteProduct={() => handleEliminarProducto(product)}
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

      {/* Modal Categorías */}
      <CategoryModal
        isOpen={modalCatOpen}
        onClose={() => setModalCatOpen(false)}
        storeId={storeId}
        categoriasExistentes={categoriasDocs}
        tema={tema}
        onCategoryCreated={(nuevaCategoria) => {
          setCategoriasDocs((prev) => [...prev, nuevaCategoria]);
          setFiltroCat(nuevaCategoria.nombre);
        }}
      />

      {/* Modal Productos (Alta / Edición) */}
      <ProductModal
        isOpen={modalProdOpen}
        onClose={() => {
          setModalProdOpen(false);
          setProductoEditandoId(null);
        }}
        storeId={storeId}
        categoriasDocs={categoriasDocs}
        productoEditandoId={productoEditandoId}
        productoInicial={nuevoProd}
        tema={tema}
        onSaved={handleProductoGuardado}
      />

      {/* Modal Rápido: Oferta Relámpago */}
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
                  placeholder="01:00"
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

      {/* Modal Rápido: Outlet */}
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
                  Motivo / detalle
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
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 relative">
            <button
              type="button"
              onClick={() => setModalBannerOpen(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm cursor-pointer"
            >
              ✕
            </button>

            <h3 className="text-lg font-black text-slate-900 mb-3">
              Cambiar Banner del Comercio
            </h3>

            {avisoBanner && (
              <p className="text-xs font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-2xl px-3 py-2 mb-3">
                {avisoBanner}
              </p>
            )}

            <form
              onSubmit={handleGuardarBanner}
              className="space-y-3.5 text-xs font-bold text-slate-600"
            >
              <div>
                <label className="block uppercase tracking-wider mb-1 text-[10px] text-slate-500">
                  Subir imagen
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleBannerArchivoChange}
                  className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-black file:bg-slate-100 file:text-slate-800 hover:file:bg-slate-200 cursor-pointer"
                />
              </div>

              <div>
                <label className="block uppercase tracking-wider mb-1 text-[10px] text-slate-500">
                  O URL de imagen
                </label>
                <input
                  type="text"
                  value={bannerUrlInput}
                  onChange={(e) => setBannerUrlInput(e.target.value)}
                  placeholder="https://..."
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm text-slate-800 font-normal outline-none focus:bg-white focus:ring-2 ${tema.inputFoco}`}
                />
              </div>

              <button
                type="submit"
                disabled={guardandoBanner}
                className={`w-full font-black py-3 rounded-2xl text-xs uppercase tracking-wider shadow cursor-pointer ${tema.botonPrimario}`}
              >
                {guardandoBanner ? 'Guardando...' : 'Guardar Banner'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
