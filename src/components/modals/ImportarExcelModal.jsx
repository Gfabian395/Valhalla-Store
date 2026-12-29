import React, { useState, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  collection,
  getDocs,
  doc,
  writeBatch,
  serverTimestamp
} from 'firebase/firestore';
import { db } from '../../services/firebase';
import { obtenerTemaComercio } from '../../utils/temasComercio';

const PASO_REDONDEO_PRECIO = 100;

const redondearPrecio = (valor) => {
  const n = Number(valor);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n / PASO_REDONDEO_PRECIO) * PASO_REDONDEO_PRECIO;
};

const normalizarTexto = (valor) =>
  String(valor || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');

const parsearPrecioAR = (valor) => {
  if (typeof valor === 'number') {
    return Number.isFinite(valor) && valor > 0 ? redondearPrecio(valor) : 0;
  }
  const limpio = String(valor || '')
    .replace(/\$/g, '')
    .replace(/ars/gi, '')
    .trim();
  if (!limpio) return 0;

  // Formato argentino con miles "." y decimales "," -> 12.500,50
  if (limpio.includes(',') && limpio.includes('.')) {
    const sinMiles = limpio.replace(/\./g, '').replace(',', '.');
    const n = Number(sinMiles);
    return Number.isFinite(n) && n > 0 ? redondearPrecio(n) : 0;
  }
  // Solo coma decimal -> 12500,50
  if (limpio.includes(',') && !limpio.includes('.')) {
    const n = Number(limpio.replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? redondearPrecio(n) : 0;
  }
  // Punto como separador de miles (ej: 12.500)
  if (/^\d{1,3}(\.\d{3})+$/.test(limpio)) {
    const n = Number(limpio.replace(/\./g, ''));
    return Number.isFinite(n) && n > 0 ? redondearPrecio(n) : 0;
  }

  const n = Number(limpio.replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) && n > 0 ? redondearPrecio(n) : 0;
};

const formatearPrecio = (valor) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0
  }).format(Number(valor) || 0);

const buscarColumna = (filaNormalizada, aliases) => {
  for (const alias of aliases) {
    if (
      filaNormalizada[alias] !== undefined &&
      filaNormalizada[alias] !== null &&
      String(filaNormalizada[alias]).trim() !== ''
    ) {
      return filaNormalizada[alias];
    }
  }
  return '';
};

const ALIAS_NOMBRE = [
  'nombre',
  'producto',
  'productos',
  'descripcion',
  'articulo',
  'item',
  'titulo',
  'detalle',
  'denominacion',
  'name'
];
const ALIAS_PRECIO = [
  'precio',
  'precio venta',
  'precio oferta',
  'precio lista',
  'precio final',
  'p.may.coniva',
  'p.min.coniva',
  'p.dropship.coniva',
  'p.may.siniva',
  'p.min.siniva',
  'importe',
  'valor',
  'monto',
  'price'
];
const ALIAS_CODIGO = [
  'codigo',
  'cod',
  'sku',
  'upc',
  'ean',
  'id',
  'codigo producto'
];
const ALIAS_CATEGORIA = [
  'categoria',
  'rubro',
  'seccion',
  'familia',
  'marca',
  'origen',
  'category'
];
const ALIAS_STOCK = ['stock', 'cantidad', 'existencia', 'unidades', 'disponible'];
const ALIAS_IMAGEN = [
  'ver imagen',
  'imagen',
  'imagenes',
  'foto',
  'url imagen',
  'url',
  'image',
  'img'
];

const extraerFilasYImagenesConEncabezadoAutomatico = (hoja, nombreHoja = '') => {
  const matriz = XLSX.utils.sheet_to_json(hoja, { header: 1, defval: '' });
  if (!Array.isArray(matriz) || matriz.length === 0) return [];

  let indiceEncabezado = 0;
  let mejorPuntaje = 0;

  const limiteFilas = Math.min(matriz.length, 25);
  for (let i = 0; i < limiteFilas; i += 1) {
    const fila = matriz[i] || [];
    const celdasNorm = fila.map((c) => normalizarTexto(c)).filter(Boolean);
    if (celdasNorm.length < 2) continue;

    let puntaje = 0;
    if (celdasNorm.some((c) => ALIAS_NOMBRE.includes(c))) puntaje += 2;
    if (
      celdasNorm.some(
        (c) => ALIAS_PRECIO.includes(c) || c.includes('precio') || c.includes('iva')
      )
    ) {
      puntaje += 2;
    }
    if (celdasNorm.some((c) => ALIAS_CODIGO.includes(c))) puntaje += 1;

    if (puntaje > mejorPuntaje) {
      mejorPuntaje = puntaje;
      indiceEncabezado = i;
    }
  }

  const filaEncabezado = matriz[indiceEncabezado] || [];
  const encabezados = filaEncabezado.map((h, idx) => {
    const limpio = String(h || '').trim();
    return limpio || `Columna_${idx + 1}`;
  });

  // Identificar columnas que puedan contener URL o hipervínculo de imagen
  const columnasImagen = [];
  filaEncabezado.forEach((h, cIdx) => {
    const hNorm = normalizarTexto(h);
    if (
      ALIAS_IMAGEN.includes(hNorm) ||
      hNorm.includes('imagen') ||
      hNorm.includes('foto')
    ) {
      columnasImagen.push(cIdx);
    }
  });

  const rango = hoja['!ref'] ? XLSX.utils.decode_range(hoja['!ref']) : null;
  const colInicio = rango ? rango.s.c : 0;
  const filaInicio = rango ? rango.s.r : 0;

  const filasDatos = matriz.slice(indiceEncabezado + 1);
  return filasDatos.map((fila, offsetIdx) => {
    const obj = {};
    encabezados.forEach((enc, idx) => {
      obj[enc] = fila[idx] !== undefined ? fila[idx] : '';
    });

    // Extraer hipervínculo real de Excel (celda.l.Target) o URL en texto
    let imagenUrl = '';
    const rAbsoluta = filaInicio + indiceEncabezado + 1 + offsetIdx;

    for (const cOffset of columnasImagen) {
      const refCelda = XLSX.utils.encode_cell({
        r: rAbsoluta,
        c: colInicio + cOffset
      });
      const celda = hoja[refCelda];
      const target = celda?.l?.Target ? String(celda.l.Target).trim() : '';
      const valorTexto =
        celda?.v !== undefined && celda?.v !== null ? String(celda.v).trim() : '';

      if (/^https?:\/\//i.test(target)) {
        imagenUrl = target;
        break;
      }
      if (/^https?:\/\//i.test(valorTexto)) {
        imagenUrl = valorTexto;
        break;
      }
    }

    obj.__imagenUrl = imagenUrl;
    obj.__nombreHoja = nombreHoja;
    return obj;
  });
};

export const ImportarExcelModal = ({
  isOpen,
  onClose,
  storeId: storeIdProp,
  colorTema = 'emerald',
  tema: temaProp,
  productosActuales = null,
  categoriasActuales = null,
  onImportacionCompletada
}) => {
  const storeId =
    storeIdProp ||
    localStorage.getItem('valhalla_store_id') ||
    localStorage.getItem('valhallastore_id') ||
    '';

  const tema = temaProp || obtenerTemaComercio(colorTema);

  const [cargandoCatalogo, setCargandoCatalogo] = useState(false);
  const [productosBase, setProductosBase] = useState([]);
  const [categoriasBase, setCategoriasBase] = useState([]);

  const [nombreArchivo, setNombreArchivo] = useState('');
  const [filasAnalizadas, setFilasAnalizadas] = useState([]);
  const [categoriasACrear, setCategoriasACrear] = useState([]); // [{ norm, nombre }]
  const [migrarTodasLasHojas, setMigrarTodasLasHojas] = useState(true);
  const [filtroVista, setFiltroVista] = useState('todos'); // 'todos' | 'aumento' | 'baja' | 'nuevo' | 'sin_cambio'
  const [categoriaPorDefecto, setCategoriaPorDefecto] = useState('');
  const [errorArchivo, setErrorArchivo] = useState('');
  const [aplicando, setAplicando] = useState(false);
  const [resultadoAplicado, setResultadoAplicado] = useState('');

  useEffect(() => {
    if (!isOpen) return;

    setNombreArchivo('');
    setFilasAnalizadas([]);
    setCategoriasACrear([]);
    setFiltroVista('todos');
    setErrorArchivo('');
    setResultadoAplicado('');

    if (Array.isArray(productosActuales) && Array.isArray(categoriasActuales)) {
      setProductosBase(productosActuales);
      setCategoriasBase(categoriasActuales);
      if (categoriasActuales[0]?.id) {
        setCategoriaPorDefecto(categoriasActuales[0].id);
      }
      return;
    }

    const cargarCatalogoDesdeFirestore = async () => {
      if (!storeId) return;
      setCargandoCatalogo(true);
      try {
        const catSnap = await getDocs(collection(db, 'comercios', storeId, 'categorias'));
        const listaCats = catSnap.docs
          .map((d) => ({ id: d.id, nombre: d.data().nombre }))
          .filter((c) => Boolean(c.nombre));

        setCategoriasBase(listaCats);
        if (listaCats[0]?.id) {
          setCategoriaPorDefecto(listaCats[0].id);
        }

        const prodsPorCat = await Promise.all(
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

        setProductosBase(prodsPorCat.flat());
      } catch (err) {
        console.error('Error al cargar catálogo para importar Excel:', err);
        setErrorArchivo('No se pudo cargar el catálogo actual desde Firebase.');
      } finally {
        setCargandoCatalogo(false);
      }
    };

    cargarCatalogoDesdeFirestore();
  }, [isOpen, storeId, productosActuales, categoriasActuales]);

  const descargarPlantilla = () => {
    const filasEjemplo = [
      {
        codigo: 'REM-001',
        nombre: 'Remera Básica Algodón',
        precio: 14500,
        categoria: categoriasBase[0]?.nombre || 'Remeras',
        stock: 20,
        imagen: 'https://ejemplo.com/foto.webp'
      },
      {
        codigo: 'PAN-002',
        nombre: 'Pantalón Jogger',
        precio: 28900,
        categoria: 'Pantalones',
        stock: 15,
        imagen: ''
      }
    ];

    const hoja = XLSX.utils.json_to_sheet(filasEjemplo);
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hoja, 'Catalogo');
    XLSX.writeFile(libro, 'plantilla-migracion-valhalla.xlsx');
  };

  const procesarArchivoExcel = async (e) => {
    const archivo = e.target.files?.[0];
    if (!archivo) return;

    setErrorArchivo('');
    setResultadoAplicado('');
    setNombreArchivo(archivo.name);
    setCategoriasACrear([]);

    try {
      const buffer = await archivo.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const hojasDisponibles = workbook.SheetNames || [];
      if (hojasDisponibles.length === 0) {
        setErrorArchivo('El archivo Excel no contiene hojas válidas.');
        return;
      }

      const hojasAProcesar = migrarTodasLasHojas
        ? hojasDisponibles
        : [hojasDisponibles[0]];

      const filasCrudas = hojasAProcesar.flatMap((nombreHoja) =>
        extraerFilasYImagenesConEncabezadoAutomatico(
          workbook.Sheets[nombreHoja],
          nombreHoja
        )
      );

      if (!filasCrudas.length) {
        setErrorArchivo('La planilla está vacía.');
        return;
      }

      const mapaPorCodigo = new Map();
      const mapaPorNombre = new Map();
      productosBase.forEach((prod) => {
        const cod = normalizarTexto(prod.codigo || prod.sku);
        const nom = normalizarTexto(prod.nombre);
        if (cod) mapaPorCodigo.set(cod, prod);
        if (nom) mapaPorNombre.set(nom, prod);
      });

      const mapaCategoriasExistentes = new Map();
      categoriasBase.forEach((cat) => {
        mapaCategoriasExistentes.set(normalizarTexto(cat.nombre), cat);
      });

      const mapaNuevasCategorias = new Map();
      const categoriaFallbackId = categoriasBase[0]?.id || '';
      const resultadoMapeo = [];

      filasCrudas.forEach((filaOriginal, idx) => {
        const filaNorm = {};
        Object.entries(filaOriginal).forEach(([k, v]) => {
          filaNorm[normalizarTexto(k)] = v;
        });

        const nombreRaw = String(buscarColumna(filaNorm, ALIAS_NOMBRE)).trim();
        const precioRaw = buscarColumna(filaNorm, ALIAS_PRECIO);
        const codigoRaw = String(buscarColumna(filaNorm, ALIAS_CODIGO)).trim();
        const categoriaColumna = String(buscarColumna(filaNorm, ALIAS_CATEGORIA)).trim();
        const stockRaw = buscarColumna(filaNorm, ALIAS_STOCK);
        const imagenUrl = String(filaOriginal.__imagenUrl || '').trim();

        const precioNuevo = parsearPrecioAR(precioRaw);
        if (!nombreRaw || precioNuevo <= 0) return;

        // Si no hay columna categoría y hay varias hojas, usa el nombre de la hoja
        const nombreHojaLimpio =
          hojasAProcesar.length > 1 ? String(filaOriginal.__nombreHoja || '').trim() : '';
        const categoriaRaw = categoriaColumna || nombreHojaLimpio;
        const catNorm = normalizarTexto(categoriaRaw);

        const codNorm = normalizarTexto(codigoRaw);
        const nomNorm = normalizarTexto(nombreRaw);

        const existente =
          (codNorm && mapaPorCodigo.get(codNorm)) || mapaPorNombre.get(nomNorm) || null;

        if (existente) {
          const precioAnterior = redondearPrecio(
            existente.precioOferta ?? existente.precio ?? 0
          );
          const yaTieneImagen = Boolean(
            existente.imagen ||
              (Array.isArray(existente.imagenes) && existente.imagenes.length > 0)
          );

          let estado = 'sin_cambio';
          let porcentaje = 0;

          if (precioNuevo > precioAnterior) {
            estado = 'aumento';
            porcentaje =
              precioAnterior > 0
                ? Math.round(((precioNuevo - precioAnterior) / precioAnterior) * 100)
                : 100;
          } else if (precioNuevo < precioAnterior) {
            estado = 'baja';
            porcentaje =
              precioAnterior > 0
                ? Math.round(((precioAnterior - precioNuevo) / precioAnterior) * 100)
                : 0;
          }

          resultadoMapeo.push({
            uid: `exist-${existente.id}-${idx}`,
            estado,
            seleccionado: estado === 'aumento' || estado === 'baja',
            productoId: existente.id,
            categoriaId: existente.categoriaId,
            categoriaNombre: existente.categoria || '',
            categoriaNorm: normalizarTexto(existente.categoria || ''),
            esCategoriaNueva: false,
            codigo: codigoRaw || existente.codigo || existente.sku || '',
            nombre: existente.nombre || nombreRaw,
            precioAnterior,
            precioNuevo,
            porcentaje,
            imagenUrl,
            yaTieneImagen,
            stockNuevo:
              stockRaw !== '' && !Number.isNaN(Number(stockRaw))
                ? Math.max(0, Math.round(Number(stockRaw)))
                : null
          });
        } else {
          const catExistente = catNorm ? mapaCategoriasExistentes.get(catNorm) : null;
          let esCategoriaNueva = false;

          if (!catExistente && catNorm) {
            esCategoriaNueva = true;
            if (!mapaNuevasCategorias.has(catNorm)) {
              mapaNuevasCategorias.set(catNorm, {
                norm: catNorm,
                nombre: categoriaRaw
              });
            }
          }

          resultadoMapeo.push({
            uid: `new-${idx}-${nomNorm}`,
            estado: 'nuevo',
            seleccionado: true,
            productoId: null,
            categoriaId: catExistente?.id || (esCategoriaNueva ? '' : categoriaFallbackId),
            categoriaNombre:
              catExistente?.nombre ||
              categoriaRaw ||
              categoriasBase[0]?.nombre ||
              'General',
            categoriaNorm: catNorm || normalizarTexto(categoriasBase[0]?.nombre || 'General'),
            esCategoriaNueva,
            codigo: codigoRaw,
            nombre: nombreRaw,
            precioAnterior: null,
            precioNuevo,
            porcentaje: 0,
            imagenUrl,
            yaTieneImagen: false,
            stockNuevo:
              stockRaw !== '' && !Number.isNaN(Number(stockRaw))
                ? Math.max(0, Math.round(Number(stockRaw)))
                : null
          });
        }
      });

      if (resultadoMapeo.length === 0) {
        setErrorArchivo(
          'No se detectaron filas válidas. Verificá que el archivo tenga columnas de nombre y precio.'
        );
        setFilasAnalizadas([]);
        return;
      }

      setCategoriasACrear(Array.from(mapaNuevasCategorias.values()));
      setFilasAnalizadas(resultadoMapeo);
    } catch (err) {
      console.error('Error al leer Excel:', err);
      setErrorArchivo(
        'No se pudo leer el archivo. Asegurate de subir un .xlsx, .xls o .csv válido.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const resumen = useMemo(() => {
    let aumentos = 0;
    let bajas = 0;
    let nuevos = 0;
    let sinCambio = 0;
    let seleccionados = 0;
    const catsNuevasSeleccionadas = new Set();

    filasAnalizadas.forEach((f) => {
      if (f.estado === 'aumento') aumentos += 1;
      else if (f.estado === 'baja') bajas += 1;
      else if (f.estado === 'nuevo') nuevos += 1;
      else sinCambio += 1;

      if (f.seleccionado && f.estado !== 'sin_cambio') {
        seleccionados += 1;
        if (f.estado === 'nuevo' && f.esCategoriaNueva && f.categoriaNorm) {
          catsNuevasSeleccionadas.add(f.categoriaNorm);
        }
      }
    });

    return {
      aumentos,
      bajas,
      nuevos,
      sinCambio,
      seleccionados,
      catsNuevasCount: catsNuevasSeleccionadas.size
    };
  }, [filasAnalizadas]);

  const filasVisibles = useMemo(() => {
    if (filtroVista === 'todos') return filasAnalizadas;
    return filasAnalizadas.filter((f) => f.estado === filtroVista);
  }, [filasAnalizadas, filtroVista]);

  const toggleSeleccionFila = (uid) => {
    setFilasAnalizadas((prev) =>
      prev.map((f) => (f.uid === uid ? { ...f, seleccionado: !f.seleccionado } : f))
    );
  };

  const seleccionarGrupo = (estadoObjetivo, valor) => {
    setFilasAnalizadas((prev) =>
      prev.map((f) =>
        estadoObjetivo === 'todos' || f.estado === estadoObjetivo
          ? { ...f, seleccionado: f.estado === 'sin_cambio' ? false : valor }
          : f
      )
    );
  };

  const cambiarCategoriaFilaNueva = (uid, nuevaCatId) => {
    const catObj = categoriasBase.find((c) => c.id === nuevaCatId);
    setFilasAnalizadas((prev) =>
      prev.map((f) =>
        f.uid === uid
          ? {
              ...f,
              categoriaId: nuevaCatId,
              categoriaNombre: catObj?.nombre || f.categoriaNombre,
              categoriaNorm: normalizarTexto(catObj?.nombre || f.categoriaNombre),
              esCategoriaNueva: false
            }
          : f
      )
    );
  };

  const aplicarCambiosEnFirestore = async () => {
    if (!storeId) {
      setErrorArchivo('No se detectó el comercio activo.');
      return;
    }

    const aProcesar = filasAnalizadas.filter(
      (f) => f.seleccionado && f.estado !== 'sin_cambio'
    );

    if (aProcesar.length === 0) {
      setErrorArchivo('No hay cambios seleccionados para publicar.');
      return;
    }

    setAplicando(true);
    setErrorArchivo('');

    try {
      const TAMANO_LOTE = 400;
      let actualizadosCount = 0;
      let creadosCount = 0;
      let categoriasCreadasCount = 0;

      // 1) Crear categorías faltantes en Firestore y mapear sus IDs
      const mapaCatsIdPorNorm = new Map();
      categoriasBase.forEach((c) => {
        mapaCatsIdPorNorm.set(normalizarTexto(c.nombre), {
          id: c.id,
          nombre: c.nombre
        });
      });

      const categoriasPendientes = [];
      const yaEnLista = new Set();

      aProcesar.forEach((fila) => {
        if (fila.estado !== 'nuevo') return;
        const norm = fila.categoriaNorm || normalizarTexto(fila.categoriaNombre || 'General');
        if (!mapaCatsIdPorNorm.has(norm) && !yaEnLista.has(norm)) {
          yaEnLista.add(norm);
          categoriasPendientes.push({
            norm,
            nombre: fila.categoriaNombre || 'General'
          });
        }
      });

      if (categoriasPendientes.length > 0) {
        const batchCats = writeBatch(db);
        categoriasPendientes.forEach((catInfo) => {
          const nuevaCatRef = doc(collection(db, 'comercios', storeId, 'categorias'));
          batchCats.set(nuevaCatRef, {
            nombre: catInfo.nombre,
            creadoEn: serverTimestamp()
          });
          mapaCatsIdPorNorm.set(catInfo.norm, {
            id: nuevaCatRef.id,
            nombre: catInfo.nombre
          });
          categoriasCreadasCount += 1;
        });
        await batchCats.commit();

        setCategoriasBase((prev) => [
          ...prev,
          ...categoriasPendientes.map((c) => mapaCatsIdPorNorm.get(c.norm))
        ]);
      }

      // 2) Actualizar precios y crear productos en sus categorías
      for (let i = 0; i < aProcesar.length; i += TAMANO_LOTE) {
        const lote = aProcesar.slice(i, i + TAMANO_LOTE);
        const batch = writeBatch(db);

        lote.forEach((fila) => {
          if (fila.estado === 'aumento' || fila.estado === 'baja') {
            if (!fila.categoriaId || !fila.productoId) return;
            const prodRef = doc(
              db,
              'comercios',
              storeId,
              'categorias',
              fila.categoriaId,
              'productos',
              fila.productoId
            );
            const updates = {
              precioOferta: fila.precioNuevo,
              precio: fila.precioNuevo,
              actualizadoEn: serverTimestamp()
            };
            if (fila.stockNuevo !== null) {
              updates.stock = fila.stockNuevo;
            }
            if (fila.imagenUrl && !fila.yaTieneImagen) {
              updates.imagen = fila.imagenUrl;
              updates.imagenes = [fila.imagenUrl];
            }
            batch.update(prodRef, updates);
            actualizadosCount += 1;
          } else if (fila.estado === 'nuevo') {
            const norm = fila.categoriaNorm || normalizarTexto(fila.categoriaNombre || 'General');
            const infoCat =
              mapaCatsIdPorNorm.get(norm) ||
              (fila.categoriaId
                ? { id: fila.categoriaId, nombre: fila.categoriaNombre || 'General' }
                : null) ||
              (categoriaPorDefecto
                ? categoriasBase.find((c) => c.id === categoriaPorDefecto)
                : null);

            if (!infoCat?.id) return;

            const nuevoDocRef = doc(
              collection(db, 'comercios', storeId, 'categorias', infoCat.id, 'productos')
            );
            batch.set(nuevoDocRef, {
              nombre: fila.nombre,
              codigo: fila.codigo || '',
              sku: fila.codigo || '',
              precioOferta: fila.precioNuevo,
              precio: fila.precioNuevo,
              categoria: infoCat.nombre || fila.categoriaNombre || 'General',
              categoriaId: infoCat.id,
              tipoPromo: 'oferta',
              etiqueta: 'OFERTA',
              disponibilidad: fila.stockNuevo !== null ? 'con_stock' : 'normal',
              stock: fila.stockNuevo,
              imagen: fila.imagenUrl || '',
              imagenes: fila.imagenUrl ? [fila.imagenUrl] : [],
              descripcion: '',
              creadoEn: serverTimestamp()
            });
            creadosCount += 1;
          }
        });

        await batch.commit();
      }

      setResultadoAplicado(
        `Migración/actualización lista: ${categoriasCreadasCount} categorías nuevas, ${creadosCount} productos nuevos y ${actualizadosCount} precios actualizados.`
      );
      setFilasAnalizadas([]);
      setCategoriasACrear([]);

      if (typeof onImportacionCompletada === 'function') {
        onImportacionCompletada({
          categoriasCreadasCount,
          actualizadosCount,
          creadosCount
        });
      }
    } catch (err) {
      console.error('Error al aplicar cambios desde Excel:', err);
      setErrorArchivo('Ocurrió un error al guardar los cambios en Firebase.');
    } finally {
      setAplicando(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl border border-slate-200 max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Encabezado */}
        <div className="p-5 sm:p-6 border-b border-slate-200 flex items-start justify-between gap-3">
          <div>
            <span
              className={`inline-block text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full border mb-1.5 ${tema.badgeSuave}`}
            >
              Migración & Actualización · Excel / CSV
            </span>
            <h2 className="text-lg sm:text-xl font-black text-slate-900">
              Importar Categorías, Productos y Precios
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Crea automáticamente las categorías que no existan (por columna{' '}
              <strong>categoria</strong> o por nombre de hoja) y redondea precios a múltiplos de $100.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-sm flex items-center justify-center cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>

        {/* Cuerpo */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {/* Zona de carga y plantilla */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-4">
            <div className="space-y-1.5">
              <div className="text-xs font-black text-slate-800">
                {cargandoCatalogo
                  ? 'Cargando catálogo actual...'
                  : `Catálogo actual: ${productosBase.length} productos en ${categoriasBase.length} categorías`}
              </div>
              <div className="text-[11px] text-slate-500">
                Detecta encabezados automáticamente, hipervínculos de{' '}
                <code className="font-mono">Ver imagen</code> y columnas{' '}
                <code className="font-mono">nombre</code>,{' '}
                <code className="font-mono">precio</code>,{' '}
                <code className="font-mono">categoria</code>,{' '}
                <code className="font-mono">codigo</code> y{' '}
                <code className="font-mono">stock</code>.
              </div>
              <label className="inline-flex items-center gap-2 text-[11px] font-bold text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={migrarTodasLasHojas}
                  onChange={(e) => setMigrarTodasLasHojas(e.target.checked)}
                  className="w-3.5 h-3.5 rounded cursor-pointer"
                />
                Importar todas las hojas del Excel (si no hay columna categoría, usa el nombre de la hoja)
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={descargarPlantilla}
                className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-black text-slate-700 cursor-pointer"
              >
                Descargar plantilla .xlsx
              </button>

              <label
                className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider shadow cursor-pointer ${tema.botonPrimario}`}
              >
                {nombreArchivo ? 'Cambiar archivo' : 'Subir Excel / CSV'}
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  disabled={cargandoCatalogo}
                  onChange={procesarArchivoExcel}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {nombreArchivo && (
            <div className="text-xs font-bold text-slate-600">
              Archivo analizado: <span className="text-slate-900">{nombreArchivo}</span>
            </div>
          )}

          {errorArchivo && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
              {errorArchivo}
            </div>
          )}

          {resultadoAplicado && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800">
              {resultadoAplicado}
            </div>
          )}

          {categoriasACrear.length > 0 && filasAnalizadas.length > 0 && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900">
              <div className="font-black">
                Se crearán {resumen.catsNuevasCount}{' '}
                {resumen.catsNuevasCount === 1 ? 'categoría nueva' : 'categorías nuevas'} al publicar:
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {categoriasACrear.map((c) => (
                  <span
                    key={c.norm}
                    className="px-2.5 py-0.5 rounded-full bg-white border border-emerald-200 text-[11px] font-bold text-emerald-800"
                  >
                    + {c.nombre}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Resumen y tabla de revisión previa */}
          {filasAnalizadas.length > 0 && (
            <div className="space-y-4">
              {/* Tarjetas resumen */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <button
                  type="button"
                  onClick={() => setFiltroVista('aumento')}
                  className={`rounded-2xl border p-3 text-left cursor-pointer transition ${
                    filtroVista === 'aumento'
                      ? 'border-amber-500 bg-amber-50'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="text-[10px] font-black uppercase text-amber-700">
                    Subieron de precio
                  </div>
                  <div className="text-xl font-black text-slate-900 mt-0.5">
                    {resumen.aumentos}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setFiltroVista('baja')}
                  className={`rounded-2xl border p-3 text-left cursor-pointer transition ${
                    filtroVista === 'baja'
                      ? 'border-sky-500 bg-sky-50'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="text-[10px] font-black uppercase text-sky-700">
                    Bajaron de precio
                  </div>
                  <div className="text-xl font-black text-slate-900 mt-0.5">
                    {resumen.bajas}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setFiltroVista('nuevo')}
                  className={`rounded-2xl border p-3 text-left cursor-pointer transition ${
                    filtroVista === 'nuevo'
                      ? 'border-emerald-500 bg-emerald-50'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="text-[10px] font-black uppercase text-emerald-700">
                    Productos nuevos
                  </div>
                  <div className="text-xl font-black text-slate-900 mt-0.5">
                    {resumen.nuevos}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setFiltroVista('todos')}
                  className={`rounded-2xl border p-3 text-left cursor-pointer transition ${
                    filtroVista === 'todos'
                      ? 'border-slate-900 bg-slate-100'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="text-[10px] font-black uppercase text-slate-500">
                    Sin cambios / Total
                  </div>
                  <div className="text-xl font-black text-slate-900 mt-0.5">
                    {resumen.sinCambio} / {filasAnalizadas.length}
                  </div>
                </button>
              </div>

              {/* Acciones rápidas de selección */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => seleccionarGrupo('todos', true)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 cursor-pointer"
                  >
                    Marcar todos los cambios
                  </button>
                  <button
                    type="button"
                    onClick={() => seleccionarGrupo('todos', false)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 cursor-pointer"
                  >
                    Desmarcar todos
                  </button>
                </div>

                {resumen.nuevos > 0 && categoriasBase.length > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-slate-500">
                      Forzar categoría (si no tiene):
                    </span>
                    <select
                      value={categoriaPorDefecto}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCategoriaPorDefecto(val);
                      }}
                      className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-800"
                    >
                      {categoriasBase.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Tabla de revisión */}
              <div className="border border-slate-200 rounded-2xl overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-2.5 px-3 text-center w-10">Aplicar</th>
                      <th className="py-2.5 px-3 text-left">Estado</th>
                      <th className="py-2.5 px-3 text-left">Producto</th>
                      <th className="py-2.5 px-3 text-right">Precio Actual</th>
                      <th className="py-2.5 px-3 text-right">Precio Nuevo</th>
                      <th className="py-2.5 px-3 text-left">Categoría</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filasVisibles.map((fila) => {
                      const esSinCambio = fila.estado === 'sin_cambio';
                      return (
                        <tr
                          key={fila.uid}
                          className={
                            esSinCambio ? 'opacity-55 bg-slate-50/40' : 'hover:bg-slate-50'
                          }
                        >
                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="checkbox"
                              disabled={esSinCambio}
                              checked={fila.seleccionado}
                              onChange={() => toggleSeleccionFila(fila.uid)}
                              className="w-4 h-4 rounded cursor-pointer"
                            />
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {fila.estado === 'aumento' && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800">
                                ↑ Subió +{fila.porcentaje}%
                              </span>
                            )}
                            {fila.estado === 'baja' && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-sky-100 text-sky-800">
                                ↓ Bajó -{fila.porcentaje}%
                              </span>
                            )}
                            {fila.estado === 'nuevo' && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                                + Nuevo
                              </span>
                            )}
                            {esSinCambio && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500">
                                Sin cambio
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2.5">
                              {fila.imagenUrl && (
                                <img
                                  src={fila.imagenUrl}
                                  alt={fila.nombre}
                                  loading="lazy"
                                  onError={(ev) => {
                                    ev.currentTarget.style.display = 'none';
                                  }}
                                  className="w-9 h-9 rounded-lg object-cover border border-slate-200 bg-slate-50 shrink-0"
                                />
                              )}
                              <div>
                                <div className="font-bold text-slate-900">{fila.nombre}</div>
                                {fila.codigo && (
                                  <div className="text-[10px] font-mono text-slate-400">
                                    {fila.codigo}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold text-slate-500 whitespace-nowrap">
                            {fila.precioAnterior !== null
                              ? formatearPrecio(fila.precioAnterior)
                              : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-black text-slate-900 whitespace-nowrap">
                            {formatearPrecio(fila.precioNuevo)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {fila.estado === 'nuevo' ? (
                              fila.esCategoriaNueva ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  + {fila.categoriaNombre}
                                </span>
                              ) : categoriasBase.length > 0 ? (
                                <select
                                  value={fila.categoriaId || categoriaPorDefecto}
                                  onChange={(e) =>
                                    cambiarCategoriaFilaNueva(fila.uid, e.target.value)
                                  }
                                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-800"
                                >
                                  {categoriasBase.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.nombre}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-slate-600">
                                  {fila.categoriaNombre || 'General'}
                                </span>
                              )
                            ) : (
                              <span className="text-slate-600">
                                {fila.categoriaNombre || '—'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Pie del modal */}
        <div className="p-4 sm:p-5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-bold text-slate-600">
            {resumen.seleccionados}{' '}
            {resumen.seleccionados === 1 ? 'cambio seleccionado' : 'cambios seleccionados'}
            {resumen.catsNuevasCount > 0 &&
              ` · ${resumen.catsNuevasCount} ${
                resumen.catsNuevasCount === 1 ? 'categoría nueva' : 'categorías nuevas'
              }`}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-2xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
            >
              Cerrar
            </button>
            <button
              type="button"
              disabled={aplicando || resumen.seleccionados === 0}
              onClick={aplicarCambiosEnFirestore}
              className={`px-5 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider shadow cursor-pointer disabled:opacity-50 ${tema.botonPrimario}`}
            >
              {aplicando
                ? 'Publicando cambios...'
                : `Confirmar y publicar (${resumen.seleccionados})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ImportarExcelModal;
