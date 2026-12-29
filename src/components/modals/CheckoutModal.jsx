import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { db } from '../../services/firebase';
import {
  doc,
  getDoc,
  getDocs,
  collection,
  addDoc,
  runTransaction,
  serverTimestamp
} from 'firebase/firestore';
import { useCart } from '../../context/CartContext';
import { obtenerTemaComercio } from '../../utils/temasComercio';
import PedidoConfirmadoModal from './PedidoConfirmadoModal';

const leerComercioLocal = () => {
  try {
    return JSON.parse(localStorage.getItem('valhalla_comercio')) || {};
  } catch {
    return {};
  }
};

const extraerAliasComercio = (data = {}) =>
  String(
    data?.aliasTransferencia ||
      data?.alias ||
      data?.aliasComercio ||
      data?.datosBancarios?.alias ||
      ''
  ).trim();

const esPagoTransferenciaOMercadoPago = (medioPago = '') => {
  const m = String(medioPago || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');

  return (
    m.includes('transfer') ||
    m.includes('mercado_pago') ||
    m.includes('mercadopago') ||
    m === 'mp' ||
    m.includes('alias')
  );
};

const obtenerEncabezadoVenta = (itemsCarrito, nombreTienda) => {
  const tiendaUpper = String(nombreTienda || 'VALHALLA STORE').toUpperCase();
  const tieneRelampago = itemsCarrito.some((item) => Boolean(item.soloContado));
  const tieneOutlet = itemsCarrito.some((item) => Boolean(item.esOutlet));
  const tieneNormal = itemsCarrito.some((item) => !item.soloContado && !item.esOutlet);

  const tiposActivos = [
    tieneRelampago ? 'RELÁMPAGO DE CONTADO' : null,
    tieneOutlet ? 'OUTLET' : null,
    tieneNormal ? 'NORMAL' : null
  ].filter(Boolean);

  if (tiposActivos.length === 1) {
    if (tieneRelampago) {
      return `⚡ *NUEVA VENTA RELÁMPAGO DE CONTADO - ${tiendaUpper}!*`;
    }
    if (tieneOutlet) {
      return `🏷️ *NUEVA VENTA DE OUTLET - ${tiendaUpper}!*`;
    }
    return `🛒 *NUEVA VENTA NORMAL - ${tiendaUpper}!*`;
  }

  return `🛒 *NUEVO PEDIDO (${tiposActivos.join(' + ')}) - ${tiendaUpper}!*`;
};

const generarCodigoRetiro = () => {
  const numero = Math.floor(1000 + Math.random() * 9000);
  return `RET-${numero}`;
};

const generarCodigoEnvio = () => {
  const numero = Math.floor(1000 + Math.random() * 9000);
  return `ENV-${numero}`;
};

const generarPinSecreto = () => String(Math.floor(1000 + Math.random() * 9000));

const normalizarClave = (valor) => String(valor || '').trim().toLowerCase();

export const CheckoutModal = ({
  isOpen,
  onClose,
  colorTema,
  modoInicial = 'retiro'
}) => {
  const { storeId: storeIdUrl } = useParams();
  const { cart, totalPrice, clearCart } = useCart();

  const [modoEntrega, setModoEntrega] = useState(modoInicial); // 'retiro' | 'envio'
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [direccion, setDireccion] = useState('');
  const [referenciasEntrega, setReferenciasEntrega] = useState('');
  const [medioPago, setMedioPago] = useState('Efectivo al retirar');
  const [notaArmado, setNotaArmado] = useState('');

  const [telefonoComercio, setTelefonoComercio] = useState('');
  const [nombreComercio, setNombreComercio] = useState('VALHALLA STORE');
  const [aliasComercio, setAliasComercio] = useState(() => extraerAliasComercio(leerComercioLocal()));
  const [copiadoAlias, setCopiadoAlias] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [temaIdActual, setTemaIdActual] = useState(() => colorTema || leerColorTema());

  const [pedidoConfirmado, setPedidoConfirmado] = useState(null);

  const storeIdActivo = storeIdUrl || localStorage.getItem('valhalla_store_id') || '';

  useEffect(() => {
    if (isOpen) {
      setModoEntrega(modoInicial);
    }
  }, [isOpen, modoInicial]);

  useEffect(() => {
    if (colorTema) {
      setTemaIdActual(colorTema);
    }
  }, [colorTema]);

  useEffect(() => {
    const sincronizarTemaYComercio = (evento) => {
      const local = leerComercioLocal();
      setTemaIdActual(evento?.detail?.colorTema || colorTema || leerColorTema());
      const aliasEvento = evento?.detail?.aliasTransferencia;
      setAliasComercio(
        String(aliasEvento !== undefined ? aliasEvento : extraerAliasComercio(local)).trim()
      );
    };

    window.addEventListener('valhalla:tema-cambiado', sincronizarTemaYComercio);
    window.addEventListener('valhalla:comercio-actualizado', sincronizarTemaYComercio);
    window.addEventListener('storage', sincronizarTemaYComercio);
    return () => {
      window.removeEventListener('valhalla:tema-cambiado', sincronizarTemaYComercio);
      window.removeEventListener('valhalla:comercio-actualizado', sincronizarTemaYComercio);
      window.removeEventListener('storage', sincronizarTemaYComercio);
    };
  }, [colorTema]);

  useEffect(() => {
    const fetchDatosComercio = async () => {
      const comercioLocal = leerComercioLocal();

      if (!storeIdActivo) {
        setTelefonoComercio(comercioLocal.phone || comercioLocal.whatsapp || '');
        setNombreComercio(comercioLocal.name || comercioLocal.nombreComercio || 'VALHALLA STORE');
        setAliasComercio(extraerAliasComercio(comercioLocal));
        if (!colorTema && comercioLocal.colorTema) {
          setTemaIdActual(comercioLocal.colorTema);
        }
        return;
      }

      try {
        const docRef = doc(db, 'comercios', storeIdActivo);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const data = docSnap.data();
          setTelefonoComercio(data.phone || data.whatsapp || '');
          setNombreComercio(data.name || data.nombreComercio || 'VALHALLA STORE');
          setAliasComercio(extraerAliasComercio(data) || extraerAliasComercio(comercioLocal));
          if (!colorTema && data.colorTema) {
            setTemaIdActual(data.colorTema);
          }
        } else {
          setAliasComercio(extraerAliasComercio(comercioLocal));
        }
      } catch (error) {
        console.error('Error al obtener datos del comercio para el checkout:', error);
        setAliasComercio(extraerAliasComercio(comercioLocal));
      }
    };

    if (isOpen) {
      fetchDatosComercio();
    }
  }, [isOpen, storeIdActivo, colorTema]);

  if (!isOpen && !pedidoConfirmado) return null;

  const tema = obtenerTemaComercio(temaIdActual);
  const mostrarAlias = esPagoTransferenciaOMercadoPago(medioPago);
  const aliasParaPedido = mostrarAlias ? aliasComercio : '';

  const copiarAlias = async () => {
    if (!aliasComercio) return;
    try {
      await navigator.clipboard.writeText(aliasComercio);
      setCopiadoAlias(true);
      setTimeout(() => setCopiadoAlias(false), 1800);
    } catch {
      alert(`Alias del comercio: ${aliasComercio}`);
    }
  };

  const resolverCategoriaIdItem = async (item) => {
    if (item?.categoriaId) return item.categoriaId;
    if (!storeIdActivo || !item?.id) return '';

    const catSnap = await getDocs(
      collection(db, 'comercios', storeIdActivo, 'categorias')
    );

    const porNombre = catSnap.docs.find(
      (d) => normalizarClave(d.data()?.nombre) === normalizarClave(item?.categoria)
    );
    if (porNombre) return porNombre.id;

    for (const catDoc of catSnap.docs) {
      const prodSnap = await getDoc(
        doc(db, 'comercios', storeIdActivo, 'categorias', catDoc.id, 'productos', item.id)
      );
      if (prodSnap.exists()) return catDoc.id;
    }

    return '';
  };

  const descontarStockEnFirestore = async (itemsCarrito) => {
    if (!storeIdActivo) return;

    const operaciones = [];
    for (const item of itemsCarrito) {
      if (item.disponibilidad !== 'con_stock' || !item.id || item.esPorPedido) continue;
      const cantidadRestar = Math.max(0, Number(item.quantity) || 0);
      if (cantidadRestar <= 0) continue;

      const categoriaId = await resolverCategoriaIdItem(item);
      if (!categoriaId) continue;

      operaciones.push({
        categoriaId,
        productId: item.id,
        variante: item.variante || item.talle || '',
        cantidadRestar
      });
    }

    for (const op of operaciones) {
      const prodRef = doc(
        db,
        'comercios',
        storeIdActivo,
        'categorias',
        op.categoriaId,
        'productos',
        op.productId
      );

      await runTransaction(db, async (transaction) => {
        const snap = await transaction.get(prodRef);
        if (!snap.exists()) return;
        const data = snap.data();
        if (data.disponibilidad !== 'con_stock') return;

        const updates = {};

        if (op.variante) {
          const claveVar = normalizarClave(op.variante);
          const stockPorTalle = { ...(data.stockPorTalle || {}) };
          const claveMapa = Object.keys(stockPorTalle).find(
            (k) => normalizarClave(k) === claveVar
          );
          if (claveMapa) {
            stockPorTalle[claveMapa] = Math.max(
              0,
              (Number(stockPorTalle[claveMapa]) || 0) - op.cantidadRestar
            );
            updates.stockPorTalle = stockPorTalle;
          }

          if (Array.isArray(data.variantes)) {
            updates.variantes = data.variantes.map((v) => {
              if (normalizarClave(v?.nombre || v?.talle) !== claveVar) return v;
              if (v.stock === null || v.stock === undefined) return v;
              return {
                ...v,
                stock: Math.max(0, (Number(v.stock) || 0) - op.cantidadRestar)
              };
            });
          }
        }

        if (data.stock !== null && data.stock !== undefined) {
          updates.stock = Math.max(0, (Number(data.stock) || 0) - op.cantidadRestar);
        }

        if (Object.keys(updates).length > 0) {
          transaction.update(prodRef, updates);
        }
      });
    }
  };

  const construirItemsDetallados = () =>
    cart.map((item) => {
      const precioUnitario = Number(item.precioOferta || item.precio || 0);
      const cantidad = Number(item.quantity) || 1;
      const subtotalItem = precioUnitario * cantidad;

      return {
        id: item.id || '',
        categoriaId: item.categoriaId || '',
        codigo: item.codigo || item.sku || item.id || '',
        nombre: item.nombre || '',
        precio: precioUnitario,
        cantidad,
        subtotal: subtotalItem,
        enCaja: false,
        soloContado: Boolean(item.soloContado),
        esOutlet: Boolean(item.esOutlet),
        esPorPedido: Boolean(item.esPorPedido),
        variante: item.variante || item.talle || '',
        talle: item.talle || item.variante || '',
        demoraPedido: item.demoraPedido || ''
      };
    });

  const limpiarFormulario = () => {
    setNombre('');
    setTelefono('');
    setDireccion('');
    setReferenciasEntrega('');
    setNotaArmado('');
  };

  const confirmarRetiroEnSucursal = async (e) => {
    e.preventDefault();
    if (cart.length === 0) return;

    setEnviando(true);
    try {
      await descontarStockEnFirestore(cart);

      const codigoRetiro = generarCodigoRetiro();
      const pin = generarPinSecreto();
      const itemsDetallados = construirItemsDetallados();

      const nuevoPedido = {
        comercioId: storeIdActivo,
        codigoRetiro,
        codigoPedido: codigoRetiro,
        pin,
        tipoEntrega: 'retiro_sucursal',
        modalidad: 'retiro_sucursal',
        nombreFantasia: nombre.trim(),
        clienteNombre: nombre.trim(),
        clienteTelefono: telefono.trim(),
        direccionEntrega: '',
        clienteDireccion: 'Retiro en sucursal (caja sellada)',
        medioPago,
        metodoPago: medioPago,
        aliasComercio: aliasParaPedido,
        aliasTransferencia: aliasParaPedido,
        pagado: false,
        notaArmado: notaArmado.trim(),
        estante: '',
        estado: 'nuevo',
        items: itemsDetallados,
        total: Number(totalPrice) || 0,
        atendido: false,
        createdAt: serverTimestamp(),
        creadoEn: serverTimestamp()
      };

      if (storeIdActivo) {
        await addDoc(collection(db, 'comercios', storeIdActivo, 'pedidos'), nuevoPedido);
      }

      setPedidoConfirmado({
        codigoRetiro,
        pin,
        nombreFantasia: nombre.trim(),
        total: Number(totalPrice) || 0,
        medioPago,
        aliasComercio: aliasParaPedido,
        aliasTransferencia: aliasParaPedido
      });

      clearCart();
      limpiarFormulario();
    } catch (error) {
      console.error('Error al confirmar el pedido para retiro:', error);
      alert('Ocurrió un problema al confirmar tu pedido. Intentá nuevamente.');
    } finally {
      setEnviando(false);
    }
  };

  const enviarWhatsApp = async (e) => {
    e.preventDefault();

    if (!telefonoComercio) {
      alert(
        'Error: Este comercio no tiene configurado un número de WhatsApp para recibir pedidos.'
      );
      return;
    }

    setEnviando(true);
    try {
      await descontarStockEnFirestore(cart);

      const codigoEnvio = generarCodigoEnvio();
      const encabezado = obtenerEncabezadoVenta(cart, nombreComercio);
      const tipoVentaResumen = encabezado.replace(/\*/g, '');

      let mensaje = `${encabezado}\n\n`;
      mensaje += `*Código de envío:* ${codigoEnvio}\n`;
      mensaje += `*Modalidad:* Envío a domicilio\n`;
      mensaje += `*Cliente:* ${nombre}\n`;
      mensaje += `*Teléfono:* ${telefono}\n`;
      mensaje += `*Dirección:* ${direccion}\n`;
      if (referenciasEntrega.trim()) {
        mensaje += `*Referencias:* ${referenciasEntrega.trim()}\n`;
      }
      mensaje += `*Medio de pago:* ${medioPago}\n`;
      if (mostrarAlias && aliasComercio) {
        mensaje += `*Alias del comercio:* ${aliasComercio}\n`;
      }
      mensaje += `\n*DETALLE DEL PEDIDO:*\n`;

      const itemsResumen = construirItemsDetallados().map((item) => {
        const notas = [];
        if (item.soloContado) {
          notas.push('Relámpago · Solo de contado');
        } else if (item.esOutlet) {
          notas.push('Outlet');
        } else {
          notas.push('Venta normal');
        }
        if (item.variante) notas.push(`Variante: ${item.variante}`);
        if (item.esPorPedido) {
          notas.push(item.demoraPedido ? `Por pedido · ${item.demoraPedido}` : 'Por pedido');
        }

        const extraTexto = notas.length > 0 ? ` [${notas.join(' · ')}]` : '';
        mensaje += `- ${item.cantidad}x ${item.nombre}${extraTexto} ($${item.subtotal.toLocaleString(
          'es-AR'
        )})\n`;

        return item;
      });

      mensaje += `\n*TOTAL A PAGAR: $${totalPrice.toLocaleString('es-AR')}*`;

      if (storeIdActivo) {
        try {
          await addDoc(collection(db, 'comercios', storeIdActivo, 'pedidos'), {
            comercioId: storeIdActivo,
            codigoEnvio,
            codigoPedido: codigoEnvio,
            tipoEntrega: 'envio_domicilio',
            modalidad: 'envio_domicilio',
            nombreFantasia: nombre.trim(),
            clienteNombre: nombre.trim(),
            clienteTelefono: telefono.trim(),
            direccionEntrega: direccion.trim(),
            clienteDireccion: direccion.trim(),
            referenciasEntrega: referenciasEntrega.trim(),
            medioPago,
            metodoPago: medioPago,
            aliasComercio: aliasParaPedido,
            aliasTransferencia: aliasParaPedido,
            pagado: false,
            notaArmado: notaArmado.trim(),
            estado: 'nuevo',
            tipoVenta: tipoVentaResumen,
            items: itemsResumen,
            total: Number(totalPrice) || 0,
            atendido: false,
            createdAt: serverTimestamp(),
            creadoEn: serverTimestamp()
          });
        } catch (error) {
          console.warn('No se pudo registrar el pedido en Firestore:', error);
        }
      }

      const cleanNumber = telefonoComercio.replace(/\D/g, '');
      const url = `https://wa.me/${cleanNumber}?text=${encodeURIComponent(mensaje)}`;

      window.open(url, '_blank');
      clearCart();
      limpiarFormulario();
      onClose();
    } catch (error) {
      console.error('Error al procesar el pedido:', error);
      alert('Ocurrió un problema al enviar el pedido. Intentá nuevamente.');
    } finally {
      setEnviando(false);
    }
  };

  if (pedidoConfirmado) {
    return (
      <PedidoConfirmadoModal
        abierto={true}
        pedido={pedidoConfirmado}
        colorTema={temaIdActual}
        onClose={() => {
          setPedidoConfirmado(null);
          onClose();
        }}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 transition-all duration-300">
      <div className="bg-white rounded-3xl max-w-md w-full p-6 md:p-8 shadow-2xl border border-slate-100 relative max-h-[90vh] overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 right-5 text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm transition-colors cursor-pointer"
        >
          ✕
        </button>

        <div className="mb-4">
          <span
            className={`text-[10px] font-black tracking-widest uppercase px-2.5 py-1 rounded-full border ${tema.badgeSuave}`}
          >
            Checkout Digital
          </span>
          <h2 className="text-lg md:text-xl font-black text-slate-900 tracking-tight mt-2 flex items-center gap-2">
            {modoEntrega === 'retiro' ? (
              <>
                <i className={`bx bx-package text-2xl ${tema.loaderTexto}`}></i> Retiro en Sucursal
              </>
            ) : (
              <>
                <i className={`bx bxl-whatsapp text-2xl ${tema.loaderTexto}`}></i> Envío a Domicilio
              </>
            )}
          </h2>
        </div>

        {/* Selector de modalidad */}
        <div className="grid grid-cols-2 gap-2 mb-4 bg-slate-100 p-1 rounded-2xl">
          <button
            type="button"
            onClick={() => setModoEntrega('retiro')}
            className={`py-2 rounded-xl text-xs font-black transition cursor-pointer ${
              modoEntrega === 'retiro'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Retirar en sucursal
          </button>
          <button
            type="button"
            onClick={() => setModoEntrega('envio')}
            className={`py-2 rounded-xl text-xs font-black transition cursor-pointer ${
              modoEntrega === 'envio'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Envío a domicilio
          </button>
        </div>

        <form
          onSubmit={modoEntrega === 'retiro' ? confirmarRetiroEnSucursal : enviarWhatsApp}
          className="space-y-3.5 text-xs font-bold text-slate-600"
        >
          <div>
            <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
              {modoEntrega === 'retiro'
                ? 'Nombre o Nombre Fantasía *'
                : 'Tu Nombre y Apellido *'}
            </label>
            <input
              type="text"
              required
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder={
                modoEntrega === 'retiro'
                  ? 'Ej: Luna, M.G., Norte 14...'
                  : 'Ej: Juan Pérez'
              }
              className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-800 font-normal placeholder-slate-400 focus:bg-white focus:ring-2 outline-none transition-all ${tema.inputFoco}`}
            />
            {modoEntrega === 'retiro' && (
              <p className="text-[10px] font-normal text-slate-400 mt-1">
                Podés usar un nombre fantasía. Quien entrega la caja en sucursal nunca ve el contenido.
              </p>
            )}
          </div>

          <div>
            <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
              {modoEntrega === 'retiro'
                ? 'WhatsApp o Email (opcional)'
                : 'Teléfono / WhatsApp de Contacto *'}
            </label>
            <input
              type={modoEntrega === 'retiro' ? 'text' : 'tel'}
              required={modoEntrega === 'envio'}
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              placeholder={
                modoEntrega === 'retiro'
                  ? 'Para avisarte cuando esté listo'
                  : 'Ej: 11 2345 6789'
              }
              className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-800 font-normal placeholder-slate-400 focus:bg-white focus:ring-2 outline-none transition-all ${tema.inputFoco}`}
            />
          </div>

          {modoEntrega === 'envio' && (
            <>
              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Dirección / Esquina de Entrega *
                </label>
                <input
                  type="text"
                  required
                  value={direccion}
                  onChange={(e) => setDireccion(e.target.value)}
                  placeholder="Ej: Av. Calchaquí 1234"
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-800 font-normal placeholder-slate-400 focus:bg-white focus:ring-2 outline-none transition-all ${tema.inputFoco}`}
                />
              </div>

              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Referencias / Piso / Depto (opcional)
                </label>
                <input
                  type="text"
                  value={referenciasEntrega}
                  onChange={(e) => setReferenciasEntrega(e.target.value)}
                  placeholder="Ej: Portón negro, timbre 2B"
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-800 font-normal placeholder-slate-400 focus:bg-white focus:ring-2 outline-none transition-all ${tema.inputFoco}`}
                />
              </div>
            </>
          )}

          <div>
            <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
              Medio de pago
            </label>
            <select
              value={medioPago}
              onChange={(e) => setMedioPago(e.target.value)}
              className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-800 font-normal focus:bg-white focus:ring-2 outline-none transition-all ${tema.inputFoco}`}
            >
              <option value="Efectivo al retirar">Efectivo al retirar</option>
              <option value="Transferencia">Transferencia</option>
              <option value="Mercado Pago">Mercado Pago</option>
            </select>
          </div>

          {mostrarAlias && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-black uppercase tracking-wider text-emerald-800">
                  Alias / CBU para {medioPago}
                </div>
                <div className="font-mono text-sm font-black text-slate-900 truncate">
                  {aliasComercio || 'No configurado en Configuración'}
                </div>
              </div>
              {aliasComercio && (
                <button
                  type="button"
                  onClick={copiarAlias}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black uppercase cursor-pointer shrink-0"
                >
                  {copiadoAlias ? 'Copiado ✓' : 'Copiar'}
                </button>
              )}
            </div>
          )}

          {modoEntrega === 'retiro' && (
            <div>
              <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                Nota para armado (opcional)
              </label>
              <input
                type="text"
                value={notaArmado}
                onChange={(e) => setNotaArmado(e.target.value)}
                placeholder="Ej: Paso después de las 18 hs"
                className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-800 font-normal placeholder-slate-400 focus:bg-white focus:ring-2 outline-none transition-all ${tema.inputFoco}`}
              />
            </div>
          )}

          {modoEntrega === 'envio' && (
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3 flex items-start gap-2.5 text-rose-800">
              <i className="bx bx-map-pin text-lg text-rose-600 shrink-0 mt-0.5"></i>
              <p className="text-[11px] font-medium leading-relaxed">
                <strong className="font-black block text-rose-900 mb-0.5">
                  💡 ¡Consejo para una entrega más rápida!
                </strong>
                Al abrirse el chat de WhatsApp, te sugerimos{' '}
                <span className="font-bold underline">
                  enviar tu ubicación en tiempo real o por GPS
                </span>{' '}
                para que el repartidor llegue sin demoras.
              </p>
            </div>
          )}

          <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 flex justify-between items-center">
            <span className="text-xs font-bold text-slate-600">Total a abonar:</span>
            <span className="text-base md:text-lg font-black text-slate-900">
              ${totalPrice.toLocaleString('es-AR')}
            </span>
          </div>

          <button
            type="submit"
            disabled={enviando}
            className={`w-full disabled:opacity-60 font-black py-3.5 rounded-2xl shadow-lg uppercase text-xs md:text-sm tracking-wider flex items-center justify-center gap-2 transition-transform active:scale-95 mt-2 cursor-pointer ${tema.botonPrimario}`}
          >
            {enviando
              ? 'Procesando pedido...'
              : modoEntrega === 'retiro'
              ? 'Confirmar pedido para retiro'
              : 'Enviar Pedido por WhatsApp 🚀'}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-600 transition cursor-pointer"
          >
            Volver al carrito
          </button>
        </form>
      </div>
    </div>
  );
};
