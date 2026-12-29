import React, { useState, useEffect, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import {
  collection,
  query,
  onSnapshot,
  doc,
  updateDoc,
  deleteDoc,
  orderBy,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../services/firebase';
import { obtenerTemaComercio } from '../utils/temasComercio';

const PASOS_DOMICILIO = [
  { key: 'nuevo', label: 'Nuevo' },
  { key: 'en_preparacion', label: 'Armando' },
  { key: 'terminado', label: 'Listo' },
  { key: 'en_camino', label: 'En camino' },
];

const PASOS_SUCURSAL = [
  { key: 'nuevo', label: 'Nuevo' },
  { key: 'en_preparacion', label: 'Armando' },
  { key: 'terminado', label: 'Listo' },
  { key: 'enviado_sucursal', label: 'En mostrador' },
];

const FILTROS_ESTADO = [
  { key: 'activos', label: 'Activos', estados: null },
  { key: 'por_armar', label: 'Por armar', estados: ['nuevo', 'en_preparacion'] },
  { key: 'listos', label: 'Listos', estados: ['terminado', 'enviado_sucursal', 'en_camino'] },
];

const leerColorTema = () => {
  try {
    const comercioGuardado = JSON.parse(localStorage.getItem('valhalla_comercio')) || {};
    return comercioGuardado.colorTema || 'emerald';
  } catch {
    return 'emerald';
  }
};

const formatearPrecio = (valor) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(valor || 0);

const obtenerDireccionPedido = (pedido) =>
  String(
    pedido?.direccionEntrega ||
      pedido?.direccion ||
      pedido?.domicilio ||
      ''
  ).trim();

const resolverTipoEntrega = (pedido) => {
  const crudo = String(
    pedido?.tipoEntrega ||
      pedido?.modalidadEntrega ||
      pedido?.entrega ||
      pedido?.modoEntrega ||
      ''
  )
    .trim()
    .toLowerCase();

  if (
    crudo.includes('domicilio') ||
    crudo.includes('envio') ||
    crudo.includes('envío') ||
    crudo.includes('delivery')
  ) {
    return 'domicilio';
  }

  if (
    crudo.includes('sucursal') ||
    crudo.includes('retiro') ||
    crudo.includes('local') ||
    crudo.includes('pickup')
  ) {
    return 'sucursal';
  }

  const codigo = String(
    pedido?.codigoPedido || pedido?.codigoEnvio || pedido?.codigoRetiro || ''
  )
    .trim()
    .toUpperCase();

  if (codigo.startsWith('ENV-') || codigo.startsWith('DOM-')) return 'domicilio';
  if (codigo.startsWith('RET-') || codigo.startsWith('SUC-')) return 'sucursal';

  return obtenerDireccionPedido(pedido) ? 'domicilio' : 'sucursal';
};

const obtenerCodigoPedido = (pedido, tipoEntrega) => {
  if (tipoEntrega === 'domicilio') {
    return pedido?.codigoEnvio || pedido?.codigoPedido || pedido?.codigoRetiro || 'ENVÍO';
  }
  return pedido?.codigoRetiro || pedido?.codigoPedido || pedido?.codigoEnvio || 'RET';
};

const obtenerMetodoPagoTexto = (pedido) =>
  String(
    pedido?.metodoPago ||
      pedido?.medioPago ||
      pedido?.formaPago ||
      pedido?.pago ||
      ''
  ).trim();

const esPagoTransferenciaOMercadoPago = (pedido) => {
  const texto = obtenerMetodoPagoTexto(pedido).toLowerCase();
  return (
    texto.includes('transfer') ||
    texto.includes('mercado pago') ||
    texto.includes('mercado_pago') ||
    texto.includes('mercadopago') ||
    texto === 'mp' ||
    texto.includes(' mp') ||
    texto.includes('alias')
  );
};

const obtenerAliasComercio = (comercio, pedido) =>
  String(
    pedido?.aliasComercio ||
      pedido?.aliasPago ||
      pedido?.aliasTransferencia ||
      comercio?.aliasTransferencia ||
      comercio?.aliasComercio ||
      comercio?.alias ||
      comercio?.aliasMercadoPago ||
      comercio?.aliasMp ||
      comercio?.datosBancarios?.alias ||
      comercio?.transferencia?.alias ||
      comercio?.mercadoPago?.alias ||
      ''
  ).trim();

const dibujarTextoEnvuelto = (ctx, texto, x, y, maxWidth, lineHeight) => {
  const palabras = String(texto || '').split(/\s+/).filter(Boolean);
  let linea = '';
  let actualY = y;

  for (let i = 0; i < palabras.length; i += 1) {
    const prueba = linea ? `${linea} ${palabras[i]}` : palabras[i];
    if (ctx.measureText(prueba).width > maxWidth && linea) {
      ctx.fillText(linea, x, actualY);
      linea = palabras[i];
      actualY += lineHeight;
    } else {
      linea = prueba;
    }
  }
  if (linea) {
    ctx.fillText(linea, x, actualY);
    actualY += lineHeight;
  }
  return actualY;
};

export default function Armado({ storeId: storeIdProp, colorTema }) {
  const { storeId: storeIdParam, id: idParam } = useParams();
  const storeId =
    storeIdParam ||
    idParam ||
    storeIdProp ||
    localStorage.getItem('valhalla_store_id') ||
    localStorage.getItem('valhallastore_id') ||
    '';

  const [pedidos, setPedidos] = useState([]);
  const [datosComercio, setDatosComercio] = useState({});
  const [cargando, setCargando] = useState(true);
  const [filtroEstado, setFiltroEstado] = useState('activos');
  const [busqueda, setBusqueda] = useState('');
  const [estantesDraft, setEstantesDraft] = useState({});
  const [pinesInput, setPinesInput] = useState({});
  const [erroresPin, setErroresPin] = useState({});
  const [expandidoId, setExpandidoId] = useState(null);
  const [pedidoComprobanteId, setPedidoComprobanteId] = useState(null);
  const [copiadoAlias, setCopiadoAlias] = useState(false);
  const [descargandoImg, setDescargandoImg] = useState(false);
  const [temaIdActual, setTemaIdActual] = useState(() => colorTema || leerColorTema());

  useEffect(() => {
    if (colorTema) setTemaIdActual(colorTema);
  }, [colorTema]);

  useEffect(() => {
    const sincronizarTema = (evento) => {
      setTemaIdActual(evento?.detail?.colorTema || colorTema || leerColorTema());
    };
    window.addEventListener('valhalla:tema-cambiado', sincronizarTema);
    window.addEventListener('valhalla:comercio-actualizado', sincronizarTema);
    window.addEventListener('storage', sincronizarTema);
    return () => {
      window.removeEventListener('valhalla:tema-cambiado', sincronizarTema);
      window.removeEventListener('valhalla:comercio-actualizado', sincronizarTema);
      window.removeEventListener('storage', sincronizarTema);
    };
  }, [colorTema]);

  useEffect(() => {
    if (!storeId) {
      setCargando(false);
      return;
    }

    const comercioRef = doc(db, 'comercios', storeId);
    const unsubComercio = onSnapshot(
      comercioRef,
      (snap) => {
        if (snap.exists()) {
          setDatosComercio({ id: snap.id, ...snap.data() });
        }
      },
      (err) => {
        console.error('Error al escuchar comercio:', err);
      }
    );

    const pedidosRef = collection(db, 'comercios', storeId, 'pedidos');
    const q = query(pedidosRef, orderBy('createdAt', 'desc'));

    const unsubPedidos = onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        setPedidos(docs);
        setCargando(false);
      },
      (err) => {
        console.error('Error al escuchar pedidos:', err);
        setCargando(false);
      }
    );

    return () => {
      unsubComercio();
      unsubPedidos();
    };
  }, [storeId]);

  const tema = obtenerTemaComercio(temaIdActual);

  const pedidosEnriquecidos = useMemo(
    () =>
      pedidos.map((p) => {
        const tipo = resolverTipoEntrega(p);
        return {
          ...p,
          _tipoEntrega: tipo,
          _codigoVisible: obtenerCodigoPedido(p, tipo),
        };
      }),
    [pedidos]
  );

  const pedidoComprobante = useMemo(
    () => pedidosEnriquecidos.find((p) => p.id === pedidoComprobanteId) || null,
    [pedidosEnriquecidos, pedidoComprobanteId]
  );

  const pedidosFiltrados = useMemo(() => {
    const filtroObj = FILTROS_ESTADO.find((f) => f.key === filtroEstado);
    const term = busqueda.trim().toLowerCase();

    return pedidosEnriquecidos.filter((p) => {
      const pasaEstado = !filtroObj?.estados || filtroObj.estados.includes(p.estado || 'nuevo');
      if (!pasaEstado) return false;
      if (!term) return true;
      const cliente = String(p.nombreFantasia || p.clienteNombre || '').toLowerCase();
      const dir = obtenerDireccionPedido(p).toLowerCase();
      return (
        String(p._codigoVisible).toLowerCase().includes(term) ||
        cliente.includes(term) ||
        dir.includes(term)
      );
    });
  }, [pedidosEnriquecidos, filtroEstado, busqueda]);

  const pedidosDomicilio = useMemo(
    () => pedidosFiltrados.filter((p) => p._tipoEntrega === 'domicilio'),
    [pedidosFiltrados]
  );

  const pedidosSucursal = useMemo(
    () => pedidosFiltrados.filter((p) => p._tipoEntrega === 'sucursal'),
    [pedidosFiltrados]
  );

  const eliminarPedido = async (pedidoId) => {
    if (!storeId || !pedidoId) return;
    try {
      await deleteDoc(doc(db, 'comercios', storeId, 'pedidos', pedidoId));
      if (pedidoComprobanteId === pedidoId) setPedidoComprobanteId(null);
    } catch (err) {
      console.error('Error al eliminar pedido:', err);
      alert('No se pudo eliminar el pedido de Firebase.');
    }
  };

  const cambiarEstado = async (pedido, nuevoEstado) => {
    if (!storeId || !pedido?.id) return;
    if (nuevoEstado === 'entregado') {
      await eliminarPedido(pedido.id);
      return;
    }
    try {
      await updateDoc(doc(db, 'comercios', storeId, 'pedidos', pedido.id), {
        estado: nuevoEstado,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error('Error al cambiar estado:', err);
      alert('No se pudo actualizar el estado.');
    }
  };

  const toggleItemEnCaja = async (pedido, idx) => {
    const itemsActualizados = (pedido.items || []).map((item, i) =>
      i === idx ? { ...item, enCaja: !item.enCaja } : item
    );
    const todosEnCaja =
      itemsActualizados.length > 0 && itemsActualizados.every((i) => i.enCaja);

    let estado = pedido.estado || 'nuevo';
    if (estado === 'nuevo' && itemsActualizados.some((i) => i.enCaja)) {
      estado = 'en_preparacion';
    } else if (todosEnCaja && estado === 'en_preparacion') {
      estado = 'terminado';
    }

    await updateDoc(doc(db, 'comercios', storeId, 'pedidos', pedido.id), {
      items: itemsActualizados,
      estado,
      updatedAt: serverTimestamp(),
    });
  };

  const guardarEstante = async (pedido) => {
    if (!storeId || !pedido?.id) return;
    const estante = (estantesDraft[pedido.id] ?? pedido.estante ?? '').trim();
    await updateDoc(doc(db, 'comercios', storeId, 'pedidos', pedido.id), {
      estante,
      estado: 'enviado_sucursal',
      updatedAt: serverTimestamp(),
    });
  };

  const confirmarRetiroSucursal = async (pedido) => {
    const pinEsperado = String(pedido.pin || '').trim();
    const pinIngresado = String(pinesInput[pedido.id] || '').trim();

    if (pinEsperado && pinIngresado !== pinEsperado) {
      setErroresPin((prev) => ({ ...prev, [pedido.id]: 'PIN incorrecto' }));
      return;
    }

    setErroresPin((prev) => ({ ...prev, [pedido.id]: '' }));
    await eliminarPedido(pedido.id);
  };

  const copiarAlias = async (alias) => {
    if (!alias) return;
    try {
      await navigator.clipboard.writeText(alias);
      setCopiadoAlias(true);
      setTimeout(() => setCopiadoAlias(false), 1800);
    } catch {
      alert(`Alias del comercio: ${alias}`);
    }
  };

  const descargarComprobanteImg = (pedido) => {
    if (!pedido) return;
    setDescargandoImg(true);

    try {
      const esDomicilio = pedido._tipoEntrega === 'domicilio';
      const metodoPago = obtenerMetodoPagoTexto(pedido) || 'No especificado';
      const mostrarAlias = esPagoTransferenciaOMercadoPago(pedido);
      const aliasComercio = obtenerAliasComercio(datosComercio, pedido);
      const nombreComercio =
        datosComercio?.nombreFantasia ||
        datosComercio?.name ||
        datosComercio?.nombre ||
        'Valhalla Store';
      const cliente = pedido.nombreFantasia || pedido.clienteNombre || 'Cliente';
      const direccion = obtenerDireccionPedido(pedido);
      const items = pedido.items || [];

      const ancho = 720;
      const altoEstimado =
        520 + items.length * 46 + (esDomicilio ? 120 : 60) + (mostrarAlias ? 110 : 0);
      const canvas = document.createElement('canvas');
      canvas.width = ancho;
      canvas.height = altoEstimado;
      const ctx = canvas.getContext('2d');

      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, ancho, altoEstimado);

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(28, 28, ancho - 56, altoEstimado - 56);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.strokeRect(28, 28, ancho - 56, altoEstimado - 56);

      ctx.fillStyle = '#0f172a';
      ctx.fillRect(28, 28, ancho - 56, 104);

      ctx.fillStyle = '#34d399';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText('PEDIDO CONFIRMADO · COMPROBANTE', 52, 62);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText(`${nombreComercio} — ${pedido._codigoVisible}`, 52, 98);

      let y = 162;

      if (mostrarAlias) {
        ctx.fillStyle = '#ecfdf5';
        ctx.fillRect(52, y - 22, ancho - 104, 62);
        ctx.strokeStyle = '#10b981';
        ctx.strokeRect(52, y - 22, ancho - 104, 62);
        ctx.fillStyle = '#065f46';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText(`ALIAS DEL COMERCIO (${metodoPago.toUpperCase()})`, 68, y);
        ctx.font = 'bold 20px monospace';
        ctx.fillText(aliasComercio || 'No configurado', 68, y + 28);
        y += 84;
      }

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 15px sans-serif';
      ctx.fillText(`Cliente: ${cliente}`, 52, y);
      y += 26;
      ctx.font = '15px sans-serif';
      ctx.fillStyle = '#334155';
      ctx.fillText(
        `Modalidad: ${esDomicilio ? 'Envío a domicilio' : 'Retiro en sucursal'}`,
        52,
        y
      );
      y += 26;
      ctx.fillText(`Medio de pago: ${metodoPago}`, 52, y);
      y += 34;

      if (esDomicilio) {
        ctx.fillStyle = '#f0f9ff';
        ctx.fillRect(52, y - 18, ancho - 104, mostrarAlias ? 112 : 84);
        ctx.strokeStyle = '#7dd3fc';
        ctx.strokeRect(52, y - 18, ancho - 104, mostrarAlias ? 112 : 84);

        ctx.fillStyle = '#0369a1';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText('ENVÍO A DOMICILIO', 68, y + 2);
        y += 24;

        ctx.fillStyle = '#0f172a';
        ctx.font = '14px sans-serif';
        y = dibujarTextoEnvuelto(
          ctx,
          `Dirección: ${direccion || 'Sin dirección'}`,
          68,
          y,
          ancho - 136,
          20
        );

        if (pedido.referenciasEntrega) {
          y = dibujarTextoEnvuelto(
            ctx,
            `Referencia: ${pedido.referenciasEntrega}`,
            68,
            y,
            ancho - 136,
            20
          );
        }

        if (mostrarAlias) {
          ctx.fillStyle = '#0c4a6e';
          ctx.font = 'bold 14px sans-serif';
          ctx.fillText(
            `Alias para transferencia / MP: ${aliasComercio || 'No configurado'}`,
            68,
            y + 4
          );
          y += 28;
        }
        y += 26;
      }

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 15px sans-serif';
      ctx.fillText('Detalle de productos', 52, y);
      y += 26;

      ctx.font = '14px sans-serif';
      items.forEach((item) => {
        const nombre = `${item.cantidad || 1}x ${item.nombre || item.titulo || 'Ítem'}`;
        const subtotal = item.subtotal ?? (item.precio || 0) * (item.cantidad || 1);
        ctx.fillStyle = '#1e293b';
        ctx.fillText(nombre, 52, y);
        ctx.textAlign = 'right';
        ctx.fillText(formatearPrecio(subtotal), ancho - 52, y);
        ctx.textAlign = 'left';
        y += 30;
      });

      y += 12;
      ctx.strokeStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(52, y);
      ctx.lineTo(ancho - 52, y);
      ctx.stroke();
      y += 34;

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText('TOTAL', 52, y);
      ctx.textAlign = 'right';
      ctx.fillText(formatearPrecio(pedido.total), ancho - 52, y);
      ctx.textAlign = 'left';

      const url = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `comprobante-${pedido._codigoVisible || pedido.id}.png`;
      link.href = url;
      link.click();
    } catch (err) {
      console.error('Error al generar comprobante IMG:', err);
      alert('No se pudo descargar el comprobante en imagen.');
    } finally {
      setDescargandoImg(false);
    }
  };

  const renderColumna = (titulo, lista, tipo) => {
    const esDomicilio = tipo === 'domicilio';
    const pasos = esDomicilio ? PASOS_DOMICILIO : PASOS_SUCURSAL;

    return (
      <section
        className={`bg-white border-2 rounded-3xl p-4 shadow-xs space-y-3 ${
          esDomicilio ? 'border-sky-200' : 'border-amber-200'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <h2 className="text-sm font-black uppercase tracking-wider text-slate-900">
            {titulo}
          </h2>
          <span
            className={`text-xs font-black px-2.5 py-0.5 rounded-full ${
              esDomicilio ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'
            }`}
          >
            {lista.length}
          </span>
        </div>

        {lista.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-8">
            Sin pedidos en esta columna.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
                  <th className="py-2 text-left">Pedido</th>
                  {pasos.map((paso) => (
                    <th key={paso.key} className="py-2 px-1 text-center">
                      {paso.label}
                    </th>
                  ))}
                  <th className="py-2 text-right">Cerrar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lista.map((pedido) => {
                  const estadoActual = pedido.estado || 'nuevo';
                  const idxActual = pasos.findIndex((p) => p.key === estadoActual);
                  const cliente = pedido.nombreFantasia || pedido.clienteNombre || '-';
                  const items = pedido.items || [];
                  const estaExpandido = expandidoId === pedido.id;

                  return (
                    <React.Fragment key={pedido.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-2">
                          <div className="flex items-start gap-1.5">
                            <button
                              type="button"
                              onClick={() => setExpandidoId(estaExpandido ? null : pedido.id)}
                              className="text-left cursor-pointer"
                            >
                              <div className="font-black text-slate-900">
                                {pedido._codigoVisible}
                              </div>
                              <div className="text-[10px] text-slate-500 truncate max-w-30">
                                {cliente} · {formatearPrecio(pedido.total)}
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => setPedidoComprobanteId(pedido.id)}
                              title="Ver y descargar comprobante"
                              className="px-1.5 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[9px] font-black uppercase cursor-pointer shrink-0"
                            >
                              IMG
                            </button>
                          </div>
                        </td>

                        {pasos.map((paso, idx) => {
                          const activo = paso.key === estadoActual;
                          const hecho = idxActual !== -1 && idx <= idxActual;

                          return (
                            <td key={paso.key} className="py-2.5 px-1 text-center">
                              <button
                                type="button"
                                onClick={() => cambiarEstado(pedido, paso.key)}
                                title={paso.label}
                                className={`w-6 h-6 rounded-full border text-[10px] font-black transition cursor-pointer ${
                                  activo
                                    ? `${tema.botonPrimario} border-transparent scale-110`
                                    : hecho
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                                      : 'bg-white text-slate-300 border-slate-200'
                                }`}
                              >
                                {hecho ? '✓' : idx + 1}
                              </button>
                            </td>
                          );
                        })}

                        <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                          {esDomicilio ? (
                            <button
                              type="button"
                              onClick={() => eliminarPedido(pedido.id)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black uppercase cursor-pointer"
                            >
                              Entregado
                            </button>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              {pedido.pin && (
                                <input
                                  type="text"
                                  maxLength={4}
                                  inputMode="numeric"
                                  value={pinesInput[pedido.id] || ''}
                                  onChange={(e) =>
                                    setPinesInput((prev) => ({
                                      ...prev,
                                      [pedido.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="PIN"
                                  className="w-14 px-1.5 py-1 rounded-lg border border-slate-200 text-[10px] font-mono text-center"
                                />
                              )}
                              <button
                                type="button"
                                onClick={() => confirmarRetiroSucursal(pedido)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black uppercase cursor-pointer"
                              >
                                Retirado
                              </button>
                            </div>
                          )}
                          {erroresPin[pedido.id] && (
                            <div className="text-[10px] text-rose-600 font-bold mt-0.5">
                              {erroresPin[pedido.id]}
                            </div>
                          )}
                        </td>
                      </tr>

                      {estaExpandido && (
                        <tr className="bg-slate-50/90">
                          <td colSpan={pasos.length + 2} className="p-3 space-y-2.5">
                            {esDomicilio ? (
                              <div className="text-[11px] text-sky-900">
                                <strong>Dirección:</strong>{' '}
                                {obtenerDireccionPedido(pedido) || 'Sin dirección'}
                                {pedido.referenciasEntrega
                                  ? ` · Ref: ${pedido.referenciasEntrega}`
                                  : ''}
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                <span className="font-mono font-bold text-slate-700">
                                  PIN: {pedido.pin || '—'}
                                </span>
                                <input
                                  type="text"
                                  value={
                                    estantesDraft[pedido.id] !== undefined
                                      ? estantesDraft[pedido.id]
                                      : pedido.estante || ''
                                  }
                                  onChange={(e) =>
                                    setEstantesDraft((prev) => ({
                                      ...prev,
                                      [pedido.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Estante (ej: A2)"
                                  className="w-28 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => guardarEstante(pedido)}
                                  className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase cursor-pointer ${tema.botonPrimario}`}
                                >
                                  Pasar a mostrador
                                </button>
                              </div>
                            )}

                            <div className="space-y-1">
                              {items.map((item, idx) => (
                                <label
                                  key={`${item.id || item.nombre}-${idx}`}
                                  className="flex items-center justify-between gap-2 text-[11px] bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 cursor-pointer"
                                >
                                  <span className="flex items-center gap-2">
                                    <input
                                      type="checkbox"
                                      checked={!!item.enCaja}
                                      onChange={() => toggleItemEnCaja(pedido, idx)}
                                    />
                                    <span className="font-semibold text-slate-800">
                                      {item.cantidad}x {item.nombre || item.titulo}
                                    </span>
                                  </span>
                                  <span className="font-bold text-slate-700">
                                    {formatearPrecio(
                                      item.subtotal ?? (item.precio || 0) * (item.cantidad || 1)
                                    )}
                                  </span>
                                </label>
                              ))}
                            </div>

                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setPedidoComprobanteId(pedido.id)}
                                className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-bold cursor-pointer"
                              >
                                Comprobante IMG
                              </button>
                              <button
                                type="button"
                                onClick={() => eliminarPedido(pedido.id)}
                                className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold cursor-pointer"
                              >
                                Cancelar y borrar
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    );
  };

  const mostrarAliasComprobante =
    pedidoComprobante && esPagoTransferenciaOMercadoPago(pedidoComprobante);
  const aliasComprobante = pedidoComprobante
    ? obtenerAliasComercio(datosComercio, pedidoComprobante)
    : '';
  const metodoPagoComprobante = pedidoComprobante
    ? obtenerMetodoPagoTexto(pedidoComprobante) || 'No especificado'
    : '';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 p-4 md:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        <div
          className={`bg-white border-2 ${tema.bordeDestacado} rounded-3xl p-4 sm:p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3`}
        >
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">
              Pedidos (Armado y Mostrador)
            </h1>
            <p className="text-xs text-slate-500">
              Hacé clic en el pedido para ver ítems o en IMG para el comprobante. Al entregar o retirar se borra de Firebase.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {FILTROS_ESTADO.map((f) => (
              <button
                type="button"
                key={f.key}
                onClick={() => setFiltroEstado(f.key)}
                className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase cursor-pointer border ${
                  filtroEstado === f.key
                    ? `${tema.botonPrimario} border-transparent`
                    : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar pedido o cliente..."
              className="w-48 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs outline-none"
            />
          </div>
        </div>

        {!storeId ? (
          <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
            No se detectó el comercio activo.
          </div>
        ) : cargando ? (
          <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
            Cargando pedidos...
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            {renderColumna('🚚 Envíos a domicilio', pedidosDomicilio, 'domicilio')}
            {renderColumna('🏪 Retiros en sucursal', pedidosSucursal, 'sucursal')}
          </div>
        )}
      </div>

      {pedidoComprobante && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPedidoComprobanteId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            {/* Sección: Pedido confirmado */}
            <div className="bg-slate-900 text-white p-5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300">
                  Pedido confirmado
                </span>
                <button
                  type="button"
                  onClick={() => setPedidoComprobanteId(null)}
                  className="text-slate-300 hover:text-white text-sm font-bold cursor-pointer"
                >
                  ✕
                </button>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-lg font-black">
                  {pedidoComprobante._codigoVisible}
                </h3>
                <span className="text-xs text-slate-300">
                  Pago: <strong className="text-white">{metodoPagoComprobante}</strong>
                </span>
              </div>

              {mostrarAliasComprobante && (
                <div className="mt-2 rounded-2xl bg-emerald-950/70 border border-emerald-500/40 p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-emerald-300 font-bold">
                      Alias del comercio ({metodoPagoComprobante})
                    </div>
                    <div className="font-mono text-sm font-black text-white">
                      {aliasComprobante || 'No configurado en el comercio'}
                    </div>
                  </div>
                  {aliasComprobante && (
                    <button
                      type="button"
                      onClick={() => copiarAlias(aliasComprobante)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-black uppercase cursor-pointer"
                    >
                      {copiadoAlias ? 'Copiado' : 'Copiar'}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between text-slate-700">
                <span>
                  Cliente:{' '}
                  <strong className="text-slate-900">
                    {pedidoComprobante.nombreFantasia || pedidoComprobante.clienteNombre || 'Cliente'}
                  </strong>
                </span>
                <span className="font-bold text-slate-900">
                  {pedidoComprobante._tipoEntrega === 'domicilio'
                    ? 'Envío a domicilio'
                    : 'Retiro en sucursal'}
                </span>
              </div>

              {/* Sección: Envío a domicilio */}
              {pedidoComprobante._tipoEntrega === 'domicilio' && (
                <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3.5 space-y-1.5 text-sky-950">
                  <div className="text-[10px] font-black uppercase tracking-wider text-sky-700">
                    Envío a domicilio
                  </div>
                  <div>
                    <strong>Dirección:</strong>{' '}
                    {obtenerDireccionPedido(pedidoComprobante) || 'Sin dirección'}
                  </div>
                  {pedidoComprobante.referenciasEntrega && (
                    <div>
                      <strong>Referencia:</strong> {pedidoComprobante.referenciasEntrega}
                    </div>
                  )}
                  {mostrarAliasComprobante && (
                    <div className="pt-1 border-t border-sky-200/80 flex items-center justify-between gap-2">
                      <span>
                        <strong>Alias del comercio:</strong>{' '}
                        <span className="font-mono font-black">
                          {aliasComprobante || 'No configurado'}
                        </span>
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Detalle de ítems */}
              <div className="border border-slate-200 rounded-2xl divide-y divide-slate-100 max-h-48 overflow-y-auto">
                {(pedidoComprobante.items || []).map((item, idx) => (
                  <div
                    key={`${item.id || item.nombre}-${idx}`}
                    className="px-3.5 py-2 flex items-center justify-between gap-2"
                  >
                    <span className="font-medium text-slate-800">
                      {item.cantidad || 1}x {item.nombre || item.titulo || 'Ítem'}
                    </span>
                    <span className="font-bold text-slate-900">
                      {formatearPrecio(
                        item.subtotal ?? (item.precio || 0) * (item.cantidad || 1)
                      )}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                <span className="text-sm font-black text-slate-900">Total</span>
                <span className="text-lg font-black text-slate-900">
                  {formatearPrecio(pedidoComprobante.total)}
                </span>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPedidoComprobanteId(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-bold cursor-pointer"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  disabled={descargandoImg}
                  onClick={() => descargarComprobanteImg(pedidoComprobante)}
                  className={`px-4 py-2 rounded-xl font-black uppercase cursor-pointer disabled:opacity-60 ${tema.botonPrimario}`}
                >
                  {descargandoImg ? 'Generando IMG...' : 'Descargar comprobante IMG'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
