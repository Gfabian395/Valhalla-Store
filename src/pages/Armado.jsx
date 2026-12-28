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
  const [cargando, setCargando] = useState(true);
  const [filtroEstado, setFiltroEstado] = useState('activos');
  const [busqueda, setBusqueda] = useState('');
  const [estantesDraft, setEstantesDraft] = useState({});
  const [pinesInput, setPinesInput] = useState({});
  const [erroresPin, setErroresPin] = useState({});
  const [expandidoId, setExpandidoId] = useState(null);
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

    const pedidosRef = collection(db, 'comercios', storeId, 'pedidos');
    const q = query(pedidosRef, orderBy('createdAt', 'desc'));

    const unsub = onSnapshot(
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

    return () => unsub();
  }, [storeId]);

  const tema = obtenerTemaComercio(temaIdActual);

  const pedidosFiltrados = useMemo(() => {
    const filtroObj = FILTROS_ESTADO.find((f) => f.key === filtroEstado);
    const term = busqueda.trim().toLowerCase();

    return pedidos
      .map((p) => {
        const tipo = resolverTipoEntrega(p);
        return { ...p, _tipoEntrega: tipo, _codigoVisible: obtenerCodigoPedido(p, tipo) };
      })
      .filter((p) => {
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
  }, [pedidos, filtroEstado, busqueda]);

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
              Hacé clic en el pedido para ver ítems. Al entregar o retirar se borra de Firebase.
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
    </div>
  );
}
