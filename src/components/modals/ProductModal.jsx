import React, { useState, useEffect } from 'react';
import {
  collection,
  addDoc,
  doc,
  setDoc,
  getDoc,
  deleteDoc,
  serverTimestamp
} from 'firebase/firestore';
import { db } from '../../services/firebase';

const MAX_IMAGENES_PRODUCTO = 3;
const MAX_ANCHO_IMAGEN = 640;
const CALIDAD_JPEG = 0.62;
const LIMITE_BYTES_FIRESTORE_SEGURO = 900000;

const comprimirImagen = (file, maxAncho = MAX_ANCHO_IMAGEN, calidad = CALIDAD_JPEG) =>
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

const construirVariantesIniciales = (productoInicial) => {
  const talles = Array.isArray(productoInicial?.talles)
    ? productoInicial.talles
    : String(productoInicial?.tallesInput || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

  if (Array.isArray(productoInicial?.variantes) && productoInicial.variantes.length > 0) {
    return productoInicial.variantes.map((v, i) => ({
      id: v.id || `var-${Date.now()}-${i}`,
      nombre: v.nombre || v.talle || '',
      precio: v.precio !== undefined && v.precio !== null ? String(v.precio) : '',
      stock: v.stock !== undefined && v.stock !== null ? String(v.stock) : ''
    }));
  }

  if (talles.length > 0) {
    const preciosMap = productoInicial?.precioPorTalle || {};
    const stocksMap = productoInicial?.stockPorTalle || {};
    return talles.map((talle, i) => ({
      id: `var-${Date.now()}-${i}`,
      nombre: talle,
      precio:
        preciosMap[talle] !== undefined && preciosMap[talle] !== null
          ? String(preciosMap[talle])
          : String(productoInicial?.precioOferta || ''),
      stock:
        stocksMap[talle] !== undefined && stocksMap[talle] !== null
          ? String(stocksMap[talle])
          : ''
    }));
  }

  return [];
};

const tieneFichaInicial = (productoInicial) => {
  if (typeof productoInicial?.usaFichaTecnica === 'boolean') {
    return productoInicial.usaFichaTecnica;
  }
  const hayBase = Boolean(
    productoInicial?.fichaMarca?.trim() ||
      productoInicial?.fichaMaterial?.trim() ||
      productoInicial?.fichaMedidas?.trim()
  );
  const hayExtras = Array.isArray(productoInicial?.camposExtra)
    ? productoInicial.camposExtra.some((c) => c?.clave?.trim() || c?.valor?.trim())
    : false;
  const hayArray = Array.isArray(productoInicial?.fichaTecnica)
    ? productoInicial.fichaTecnica.some((c) => c?.clave?.trim() || c?.valor?.trim())
    : false;
  return hayBase || hayExtras || hayArray;
};

export const ProductModal = ({
  isOpen,
  onClose,
  storeId,
  categoriasDocs = [],
  productoEditandoId = null,
  productoInicial,
  tema,
  onSaved
}) => {
  const [form, setForm] = useState(null);
  const [urlImagenInput, setUrlImagenInput] = useState('');
  const [nuevaVarianteNombre, setNuevaVarianteNombre] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    if (isOpen && productoInicial) {
      const variantesIniciales = construirVariantesIniciales(productoInicial);
      const usaVariantesInicial =
        Boolean(productoInicial.usaVariantes) ||
        Boolean(productoInicial.usaTalles) ||
        variantesIniciales.length > 0;

      setForm({
        ...productoInicial,
        precioOferta:
          productoInicial.precioOferta !== undefined && productoInicial.precioOferta !== null
            ? String(productoInicial.precioOferta)
            : productoInicial.precio !== undefined && productoInicial.precio !== null
              ? String(productoInicial.precio)
              : '',
        disponibilidad: productoInicial.disponibilidad || 'normal',
        stock:
          productoInicial.stock !== undefined && productoInicial.stock !== null
            ? String(productoInicial.stock)
            : '',
        demoraPedido: productoInicial.demoraPedido || '',
        usaVariantes: usaVariantesInicial,
        variantes: variantesIniciales,
        usaFichaTecnica: tieneFichaInicial(productoInicial),
        fichaMarca: productoInicial.fichaMarca || '',
        fichaMaterial: productoInicial.fichaMaterial || '',
        fichaMedidas: productoInicial.fichaMedidas || '',
        camposExtra: Array.isArray(productoInicial.camposExtra)
          ? productoInicial.camposExtra
          : [],
        descripcion: productoInicial.descripcion || '',
        imagenes: Array.isArray(productoInicial.imagenes)
          ? productoInicial.imagenes.slice(0, MAX_IMAGENES_PRODUCTO)
          : productoInicial.imagen
            ? [productoInicial.imagen]
            : []
      });
      setUrlImagenInput('');
      setNuevaVarianteNombre('');
      setAviso('');
    }
  }, [isOpen, productoInicial]);

  if (!isOpen || !form) return null;

  const esPorPedido = form.disponibilidad === 'por_pedido';
  const esRelampago = form.tipoPromo === 'relampago_contado';
  const esOutlet = form.tipoPromo === 'outlet';

  const resolverCategoriaObj = (nombreCat, idCat) => {
    if (idCat) {
      const porId = categoriasDocs.find((c) => c.id === idCat);
      if (porId) return porId;
    }
    const limpio = String(nombreCat || '').trim().toLowerCase();
    return (
      categoriasDocs.find((c) => String(c.nombre || '').trim().toLowerCase() === limpio) ||
      categoriasDocs[0] ||
      null
    );
  };

  const handleArchivosImagen = async (e) => {
    const archivos = Array.from(e.target.files || []);
    if (archivos.length === 0) return;

    const espacioLibre = MAX_IMAGENES_PRODUCTO - (form.imagenes?.length || 0);
    if (espacioLibre <= 0) {
      setAviso(`Máximo ${MAX_IMAGENES_PRODUCTO} imágenes por producto.`);
      e.target.value = '';
      return;
    }

    try {
      setAviso('');
      const seleccion = archivos.slice(0, espacioLibre);
      const comprimidas = await Promise.all(seleccion.map((file) => comprimirImagen(file)));
      const nuevas = [...(form.imagenes || []), ...comprimidas].slice(0, MAX_IMAGENES_PRODUCTO);
      setForm((prev) => ({
        ...prev,
        imagenes: nuevas,
        imagen: nuevas[0] || ''
      }));
    } catch (err) {
      console.error('Error al comprimir imágenes:', err);
      setAviso('No se pudieron procesar las imágenes seleccionadas.');
    } finally {
      e.target.value = '';
    }
  };

  const handleAgregarUrlImagen = () => {
    const limpia = urlImagenInput.trim();
    if (!limpia) return;
    if ((form.imagenes?.length || 0) >= MAX_IMAGENES_PRODUCTO) {
      setAviso(`Máximo ${MAX_IMAGENES_PRODUCTO} imágenes por producto.`);
      return;
    }
    const nuevas = [...(form.imagenes || []), limpia].slice(0, MAX_IMAGENES_PRODUCTO);
    setForm((prev) => ({
      ...prev,
      imagenes: nuevas,
      imagen: nuevas[0] || ''
    }));
    setUrlImagenInput('');
    setAviso('');
  };

  const handleQuitarImagen = (idx) => {
    const nuevas = (form.imagenes || []).filter((_, i) => i !== idx);
    setForm((prev) => ({
      ...prev,
      imagenes: nuevas,
      imagen: nuevas[0] || ''
    }));
  };

  const handleAgregarVariante = () => {
    const nombreLimpio = nuevaVarianteNombre.trim();
    if (!nombreLimpio) return;

    const yaExiste = (form.variantes || []).some(
      (v) => v.nombre.trim().toLowerCase() === nombreLimpio.toLowerCase()
    );
    if (yaExiste) {
      setAviso('Esa variante ya está agregada.');
      return;
    }

    setAviso('');
    setForm((prev) => ({
      ...prev,
      variantes: [
        ...(prev.variantes || []),
        {
          id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          nombre: nombreLimpio,
          precio: prev.precioOferta || '',
          stock: prev.disponibilidad === 'por_pedido' ? '' : prev.stock || ''
        }
      ]
    }));
    setNuevaVarianteNombre('');
  };

  const handleActualizarVariante = (id, campo, valor) => {
    setForm((prev) => ({
      ...prev,
      variantes: (prev.variantes || []).map((v) =>
        v.id === id ? { ...v, [campo]: valor } : v
      )
    }));
  };

  const handleEliminarVariante = (id) => {
    setForm((prev) => ({
      ...prev,
      variantes: (prev.variantes || []).filter((v) => v.id !== id)
    }));
  };

  const handleAgregarCampoExtra = () => {
    setForm((prev) => ({
      ...prev,
      camposExtra: [
        ...(prev.camposExtra || []),
        { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, clave: '', valor: '' }
      ]
    }));
  };

  const handleCambioCampoExtra = (id, campo, valor) => {
    setForm((prev) => ({
      ...prev,
      camposExtra: (prev.camposExtra || []).map((item) =>
        item.id === id ? { ...item, [campo]: valor } : item
      )
    }));
  };

  const handleEliminarCampoExtra = (id) => {
    setForm((prev) => ({
      ...prev,
      camposExtra: (prev.camposExtra || []).filter((item) => item.id !== id)
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setAviso('');

    if (!storeId) {
      setAviso('No se detectó el comercio activo.');
      return;
    }

    const catDestino = resolverCategoriaObj(form.categoria, form.categoriaId);
    if (!catDestino?.id) {
      setAviso('Seleccioná una categoría válida.');
      return;
    }

    const nombreLimpio = String(form.nombre || '').trim();
    if (!nombreLimpio) {
      setAviso('Completá el nombre del producto.');
      return;
    }

    const variantesLimpias = form.usaVariantes
      ? (form.variantes || [])
          .map((v) => ({
            id: v.id,
            nombre: String(v.nombre || '').trim(),
            precio: Number(v.precio) > 0 ? Number(v.precio) : null,
            stock:
              esPorPedido || v.stock === '' || v.stock === null
                ? null
                : Math.max(0, Number(v.stock) || 0)
          }))
          .filter((v) => Boolean(v.nombre))
      : [];

    const preciosVariantesNums = variantesLimpias
      .map((v) => v.precio)
      .filter((p) => typeof p === 'number' && p > 0);

    const precioBaseNum = Number(form.precioOferta);
    const precioFinal =
      preciosVariantesNums.length > 0
        ? Math.min(...preciosVariantesNums)
        : precioBaseNum > 0
          ? precioBaseNum
          : 0;

    if (!precioFinal || precioFinal <= 0) {
      setAviso('Ingresá un precio base o precios válidos en las variantes.');
      return;
    }

    // Si una variante no tiene precio cargado, hereda el precio base
    const variantesConPrecio = variantesLimpias.map((v) => ({
      ...v,
      precio: v.precio !== null ? v.precio : precioFinal
    }));

    const stockPorTalle = {};
    const precioPorTalle = {};
    variantesConPrecio.forEach((v) => {
      if (v.stock !== null) stockPorTalle[v.nombre] = v.stock;
      if (v.precio !== null) precioPorTalle[v.nombre] = v.precio;
    });

    const tienePreciosDistintos =
      variantesConPrecio.length > 1 &&
      new Set(variantesConPrecio.map((v) => v.precio)).size > 1;

    const stockTotalVariantes = variantesConPrecio.reduce(
      (acc, v) => acc + (typeof v.stock === 'number' ? v.stock : 0),
      0
    );

    const fichaTecnica = [];
    if (form.usaFichaTecnica) {
      if (form.fichaMarca?.trim()) {
        fichaTecnica.push({ clave: 'Marca', valor: form.fichaMarca.trim() });
      }
      if (form.fichaMaterial?.trim()) {
        fichaTecnica.push({ clave: 'Material', valor: form.fichaMaterial.trim() });
      }
      if (form.fichaMedidas?.trim()) {
        fichaTecnica.push({ clave: 'Medidas', valor: form.fichaMedidas.trim() });
      }
      (form.camposExtra || []).forEach((item) => {
        if (item.clave?.trim() && item.valor?.trim()) {
          fichaTecnica.push({ clave: item.clave.trim(), valor: item.valor.trim() });
        }
      });
    }

    const imgsFinales = (form.imagenes || []).slice(0, MAX_IMAGENES_PRODUCTO);

    const payload = {
      nombre: nombreLimpio,
      precio: precioFinal,
      precioOferta: precioFinal,
      categoria: catDestino.nombre,
      categoriaId: catDestino.id,
      imagen: imgsFinales[0] || '',
      imagenes: imgsFinales,
      tipoPromo: form.tipoPromo || 'oferta',
      etiqueta: esRelampago
        ? 'RELÁMPAGO · CONTADO'
        : esOutlet
          ? 'OUTLET'
          : (form.etiqueta || 'OFERTA').trim(),
      soloContado: Boolean(esRelampago || form.soloContado),
      enRelampago: Boolean(esRelampago),
      enOutlet: Boolean(esOutlet),
      precioRelampago:
        esRelampago && Number(form.precioRelampago) > 0
          ? Number(form.precioRelampago)
          : null,
      precioOutlet:
        esOutlet && Number(form.precioOutlet) > 0 ? Number(form.precioOutlet) : null,
      motivoOutlet: esOutlet ? String(form.motivoOutlet || '').trim() : '',
      disponibilidad: form.disponibilidad || 'normal',
      stock: esPorPedido
        ? null
        : variantesConPrecio.length > 0 && form.stock === ''
          ? stockTotalVariantes
          : form.stock === ''
            ? null
            : Math.max(0, Number(form.stock) || 0),
      usaTalles: variantesConPrecio.length > 0,
      usaVariantes: variantesConPrecio.length > 0,
      preciosPorVariante: tienePreciosDistintos,
      talles: variantesConPrecio.map((v) => v.nombre),
      variantes: variantesConPrecio,
      stockPorTalle,
      precioPorTalle,
      demoraPedido: esPorPedido ? String(form.demoraPedido || '').trim() : '',
      descripcion: String(form.descripcion || '').trim(),
      usaFichaTecnica: Boolean(form.usaFichaTecnica && fichaTecnica.length > 0),
      fichaTecnica,
      updatedAt: serverTimestamp()
    };

    if (estimarBytesUtf8(payload) > LIMITE_BYTES_FIRESTORE_SEGURO) {
      setAviso('El producto supera el límite de tamaño de Firestore. Quitá o reducí una imagen.');
      return;
    }

    setGuardando(true);

    try {
      const categoriaAnteriorId = productoInicial?.categoriaId || '';
      let docIdFinal = productoEditandoId;

      if (productoEditandoId && categoriaAnteriorId) {
        if (categoriaAnteriorId === catDestino.id) {
          await setDoc(
            doc(
              db,
              'comercios',
              storeId,
              'categorias',
              catDestino.id,
              'productos',
              productoEditandoId
            ),
            payload,
            { merge: true }
          );
        } else {
          const refAnterior = doc(
            db,
            'comercios',
            storeId,
            'categorias',
            categoriaAnteriorId,
            'productos',
            productoEditandoId
          );
          const snapAnterior = await getDoc(refAnterior);
          const createdAtPrevio = snapAnterior.exists()
            ? snapAnterior.data().createdAt
            : serverTimestamp();

          const refNueva = doc(
            collection(db, 'comercios', storeId, 'categorias', catDestino.id, 'productos')
          );
          await setDoc(refNueva, {
            ...payload,
            createdAt: createdAtPrevio || serverTimestamp()
          });
          await deleteDoc(refAnterior);
          docIdFinal = refNueva.id;
        }
      } else {
        const docRef = await addDoc(
          collection(db, 'comercios', storeId, 'categorias', catDestino.id, 'productos'),
          {
            ...payload,
            createdAt: serverTimestamp()
          }
        );
        docIdFinal = docRef.id;
      }

      if (typeof onSaved === 'function') {
        onSaved({
          id: docIdFinal,
          ...payload,
          categoriaAnteriorId:
            productoEditandoId && categoriaAnteriorId !== catDestino.id
              ? categoriaAnteriorId
              : null
        });
      }
      onClose();
    } catch (err) {
      console.error('Error al guardar producto:', err);
      setAviso('No se pudo guardar el producto en Firebase.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl max-w-2xl w-full p-5 sm:p-6 shadow-2xl border border-slate-200 relative my-auto max-h-[90vh] overflow-y-auto"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar modal de producto"
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm cursor-pointer"
        >
          ✕
        </button>

        <span
          className={`text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full border ${
            tema?.badgeSuave || 'bg-emerald-50 text-emerald-700 border-emerald-200'
          }`}
        >
          Subcolección de Catálogo
        </span>
        <h3 className="text-lg font-black text-slate-900 mt-1.5 mb-3">
          {productoEditandoId ? 'Editar Producto' : 'Agregar Producto'}
        </h3>

        {aviso && (
          <p className="text-xs font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-2xl px-3.5 py-2.5 mb-4">
            {aviso}
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs font-bold text-slate-600">
          {/* Nombre y Categoría */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block uppercase tracking-wider mb-1 text-[10px] text-slate-500">
                Nombre del producto
              </label>
              <input
                type="text"
                required
                value={form.nombre}
                onChange={(e) => setForm((p) => ({ ...p, nombre: e.target.value }))}
                placeholder="Ej: Hamburguesa carioca / Zapatillas"
                className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm text-slate-800 font-normal outline-none focus:bg-white focus:ring-2 ${tema?.inputFoco || ''}`}
              />
            </div>

            <div>
              <label className="block uppercase tracking-wider mb-1 text-[10px] text-slate-500">
                Categoría
              </label>
              <select
                value={form.categoriaId || form.categoria}
                onChange={(e) => {
                  const seleccionada = categoriasDocs.find(
                    (c) => c.id === e.target.value || c.nombre === e.target.value
                  );
                  setForm((p) => ({
                    ...p,
                    categoriaId: seleccionada?.id || '',
                    categoria: seleccionada?.nombre || e.target.value
                  }));
                }}
                className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm text-slate-800 outline-none focus:bg-white focus:ring-2 ${tema?.inputFoco || ''}`}
              >
                {categoriasDocs.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.nombre}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Precio base, Promo y Disponibilidad */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block uppercase tracking-wider mb-1 text-[10px] text-slate-500">
                Precio base ($)
              </label>
              <input
                type="number"
                min="1"
                required={!form.usaVariantes || (form.variantes || []).length === 0}
                value={form.precioOferta}
                onChange={(e) => setForm((p) => ({ ...p, precioOferta: e.target.value }))}
                placeholder="Ej: 5000"
                className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm text-slate-800 font-normal outline-none focus:bg-white focus:ring-2 ${tema?.inputFoco || ''}`}
              />
            </div>

            <div>
              <label className="block uppercase tracking-wider mb-1 text-[10px] text-slate-500">
                Tipo de promo
              </label>
              <select
                value={form.tipoPromo || 'oferta'}
                onChange={(e) => setForm((p) => ({ ...p, tipoPromo: e.target.value }))}
                className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm text-slate-800 outline-none focus:bg-white focus:ring-2 ${tema?.inputFoco || ''}`}
              >
                <option value="oferta">Oferta normal</option>
                <option value="outlet">Outlet</option>
                <option value="relampago_contado">Relámpago (Contado)</option>
              </select>
            </div>

            <div>
              <label className="block uppercase tracking-wider mb-1 text-[10px] text-slate-500">
                Disponibilidad
              </label>
              <select
                value={form.disponibilidad || 'normal'}
                onChange={(e) => setForm((p) => ({ ...p, disponibilidad: e.target.value }))}
                className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm text-slate-800 outline-none focus:bg-white focus:ring-2 ${tema?.inputFoco || ''}`}
              >
                <option value="normal">Normal</option>
                <option value="con_stock">Con stock</option>
                <option value="por_pedido">Por pedido / Stock continuo</option>
              </select>
            </div>
          </div>

          {esOutlet && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 bg-amber-50/60 border border-amber-200 rounded-2xl p-3.5">
              <div>
                <label className="block uppercase tracking-wider mb-1 text-[10px] text-amber-800">
                  Precio Outlet ($)
                </label>
                <input
                  type="number"
                  min="1"
                  value={form.precioOutlet}
                  onChange={(e) => setForm((p) => ({ ...p, precioOutlet: e.target.value }))}
                  className="w-full bg-white border border-amber-300 rounded-xl px-3.5 py-2 text-sm text-slate-800 outline-none"
                />
              </div>
              <div>
                <label className="block uppercase tracking-wider mb-1 text-[10px] text-amber-800">
                  Motivo Outlet
                </label>
                <input
                  type="text"
                  value={form.motivoOutlet}
                  onChange={(e) => setForm((p) => ({ ...p, motivoOutlet: e.target.value }))}
                  placeholder="Ej: Último par / Caja dañada"
                  className="w-full bg-white border border-amber-300 rounded-xl px-3.5 py-2 text-sm text-slate-800 font-normal outline-none"
                />
              </div>
            </div>
          )}

          {esRelampago && (
            <div className="bg-orange-50/70 border border-orange-200 rounded-2xl p-3.5">
              <label className="block uppercase tracking-wider mb-1 text-[10px] text-orange-800">
                Precio Relámpago de Contado ($)
              </label>
              <input
                type="number"
                min="1"
                value={form.precioRelampago}
                onChange={(e) => setForm((p) => ({ ...p, precioRelampago: e.target.value }))}
                className="w-full bg-white border border-orange-300 rounded-xl px-3.5 py-2 text-sm text-slate-800 outline-none"
              />
            </div>
          )}

          {/* Stock o Por pedido / Stock continuo */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
            {!esPorPedido ? (
              <div>
                <label className="block uppercase tracking-wider mb-1 text-[10px] text-slate-500">
                  Stock disponible
                </label>
                <input
                  type="number"
                  min="0"
                  value={form.stock}
                  onChange={(e) => setForm((p) => ({ ...p, stock: e.target.value }))}
                  placeholder="Ej: 10"
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm text-slate-800 font-normal outline-none focus:bg-white focus:ring-2 ${tema?.inputFoco || ''}`}
                />
              </div>
            ) : (
              <div>
                <label className="block uppercase tracking-wider mb-1 text-[10px] text-slate-500">
                  Demora / nota de elaboración (opcional)
                </label>
                <input
                  type="text"
                  value={form.demoraPedido}
                  onChange={(e) => setForm((p) => ({ ...p, demoraPedido: e.target.value }))}
                  placeholder="Ej: Stock continuo · 20 min / 48 hs"
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm text-slate-800 font-normal outline-none focus:bg-white focus:ring-2 ${tema?.inputFoco || ''}`}
                />
              </div>
            )}

            <div className="flex flex-wrap gap-4 py-2">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.usaVariantes)}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, usaVariantes: e.target.checked }))
                  }
                  className="rounded border-slate-300"
                />
                <span>Variantes / talles</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.usaFichaTecnica)}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, usaFichaTecnica: e.target.checked }))
                  }
                  className="rounded border-slate-300"
                />
                <span>Ficha técnica</span>
              </label>
            </div>
          </div>

          {/* Variantes con precio y stock SIEMPRE visibles */}
          {form.usaVariantes && (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="uppercase tracking-wider text-[10px] text-slate-600">
                  Variantes / Talles ({(form.variantes || []).length})
                </span>
                <span className="text-[10px] font-semibold text-slate-400">
                  Cada variante puede tener su propio precio y stock
                </span>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={nuevaVarianteNombre}
                  onChange={(e) => setNuevaVarianteNombre(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAgregarVariante();
                    }
                  }}
                  placeholder="Ej: Simple, Doble, Triple, Talle 42..."
                  className="flex-1 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 font-normal outline-none"
                />
                <button
                  type="button"
                  onClick={handleAgregarVariante}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-[11px] font-black uppercase cursor-pointer"
                >
                  + Agregar
                </button>
              </div>

              {(form.variantes || []).length > 0 && (
                <div className="space-y-2">
                  <div className="grid grid-cols-12 gap-2 px-2 text-[9px] uppercase tracking-wider text-slate-400">
                    <span className="col-span-5">Variante</span>
                    <span className="col-span-3">Precio $</span>
                    <span className="col-span-3">Stock</span>
                    <span className="col-span-1"></span>
                  </div>
                  {form.variantes.map((v) => (
                    <div
                      key={v.id}
                      className="grid grid-cols-12 gap-2 items-center bg-white border border-slate-200 rounded-xl p-2"
                    >
                      <input
                        type="text"
                        value={v.nombre}
                        onChange={(e) =>
                          handleActualizarVariante(v.id, 'nombre', e.target.value)
                        }
                        placeholder="Variante"
                        className="col-span-5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 font-normal outline-none"
                      />
                      <input
                        type="number"
                        min="1"
                        value={v.precio}
                        onChange={(e) =>
                          handleActualizarVariante(v.id, 'precio', e.target.value)
                        }
                        placeholder="Precio $"
                        className="col-span-3 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 font-normal outline-none"
                      />
                      <input
                        type="number"
                        min="0"
                        disabled={esPorPedido}
                        value={esPorPedido ? '' : v.stock}
                        onChange={(e) =>
                          handleActualizarVariante(v.id, 'stock', e.target.value)
                        }
                        placeholder={esPorPedido ? 'Continuo' : 'Stock'}
                        className="col-span-3 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 font-normal outline-none disabled:opacity-60"
                      />
                      <button
                        type="button"
                        onClick={() => handleEliminarVariante(v.id)}
                        className="col-span-1 text-rose-600 hover:bg-rose-50 rounded-lg py-1.5 font-black cursor-pointer"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Imágenes (hasta 3) */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="uppercase tracking-wider text-[10px] text-slate-500">
                Imágenes ({(form.imagenes || []).length} / {MAX_IMAGENES_PRODUCTO})
              </span>
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={handleArchivosImagen}
                className="text-[11px] text-slate-600 file:mr-2 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:font-black file:bg-slate-200 file:text-slate-800 cursor-pointer"
              />
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={urlImagenInput}
                onChange={(e) => setUrlImagenInput(e.target.value)}
                placeholder="O pegá una URL de imagen..."
                className="flex-1 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 font-normal outline-none"
              />
              <button
                type="button"
                onClick={handleAgregarUrlImagen}
                className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-[11px] font-black uppercase cursor-pointer"
              >
                Añadir
              </button>
            </div>

            {(form.imagenes || []).length > 0 && (
              <div className="flex flex-wrap gap-2.5">
                {form.imagenes.map((src, idx) => (
                  <div
                    key={`${idx}-${src.slice(0, 18)}`}
                    className="relative w-16 h-16 rounded-xl overflow-hidden border border-slate-300 bg-white"
                  >
                    <img src={src} alt={`Vista ${idx + 1}`} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => handleQuitarImagen(idx)}
                      className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Ficha técnica opcional */}
          {form.usaFichaTecnica && (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={form.fichaMarca}
                  onChange={(e) => setForm((p) => ({ ...p, fichaMarca: e.target.value }))}
                  placeholder="Marca"
                  className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 font-normal outline-none"
                />
                <input
                  type="text"
                  value={form.fichaMaterial}
                  onChange={(e) => setForm((p) => ({ ...p, fichaMaterial: e.target.value }))}
                  placeholder="Material"
                  className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 font-normal outline-none"
                />
                <input
                  type="text"
                  value={form.fichaMedidas}
                  onChange={(e) => setForm((p) => ({ ...p, fichaMedidas: e.target.value }))}
                  placeholder="Medidas"
                  className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 font-normal outline-none"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="uppercase tracking-wider text-[10px] text-slate-500">
                    Campos extra de ficha técnica
                  </span>
                  <button
                    type="button"
                    onClick={handleAgregarCampoExtra}
                    className="text-[11px] font-black text-slate-700 hover:text-slate-950 cursor-pointer"
                  >
                    + Agregar campo
                  </button>
                </div>
                {(form.camposExtra || []).map((campo) => (
                  <div key={campo.id} className="flex gap-2">
                    <input
                      type="text"
                      value={campo.clave}
                      onChange={(e) => handleCambioCampoExtra(campo.id, 'clave', e.target.value)}
                      placeholder="Atributo (ej: Garantía)"
                      className="w-1/2 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 font-normal outline-none"
                    />
                    <input
                      type="text"
                      value={campo.valor}
                      onChange={(e) => handleCambioCampoExtra(campo.id, 'valor', e.target.value)}
                      placeholder="Valor (ej: 6 meses)"
                      className="w-1/2 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 font-normal outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleEliminarCampoExtra(campo.id)}
                      className="px-2.5 rounded-xl bg-rose-50 text-rose-600 font-black cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Descripción general del producto */}
          <div>
            <label className="block uppercase tracking-wider mb-1 text-[10px] text-slate-500">
              Descripción general (aplica a todas las variantes)
            </label>
            <textarea
              rows={3}
              value={form.descripcion}
              onChange={(e) => setForm((p) => ({ ...p, descripcion: e.target.value }))}
              placeholder="Detalles generales del producto..."
              className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs text-slate-800 font-normal outline-none focus:bg-white focus:ring-2 resize-none ${tema?.inputFoco || ''}`}
            />
          </div>

          <button
            type="submit"
            disabled={guardando}
            className={`w-full disabled:opacity-60 font-black py-3.5 rounded-2xl text-xs uppercase tracking-wider shadow-lg cursor-pointer ${
              tema?.botonPrimario || 'bg-emerald-600 hover:bg-emerald-700 text-white'
            }`}
          >
            {guardando
              ? 'Guardando...'
              : productoEditandoId
                ? 'Guardar Cambios'
                : 'Publicar Producto'}
          </button>
        </form>
      </div>
    </div>
  );
};
