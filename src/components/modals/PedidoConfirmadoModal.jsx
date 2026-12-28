import React, { useState, useEffect } from "react";
import { obtenerTemaComercio } from "../../utils/temasComercio";

const leerColorTema = () => {
  try {
    const comercioGuardado = JSON.parse(localStorage.getItem("valhalla_comercio")) || {};
    return comercioGuardado.colorTema || "emerald";
  } catch {
    return "emerald";
  }
};

const formatearPrecio = (valor) =>
  new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(valor || 0);

export default function PedidoConfirmadoModal({
  abierto,
  onClose,
  pedido,
  colorTema,
}) {
  const [copiado, setCopiado] = useState(false);
  const [temaIdActual, setTemaIdActual] = useState(() => colorTema || leerColorTema());

  useEffect(() => {
    if (colorTema) {
      setTemaIdActual(colorTema);
    }
  }, [colorTema]);

  useEffect(() => {
    const sincronizarTema = (evento) => {
      setTemaIdActual(evento?.detail?.colorTema || colorTema || leerColorTema());
    };

    window.addEventListener("valhalla:tema-cambiado", sincronizarTema);
    window.addEventListener("valhalla:comercio-actualizado", sincronizarTema);
    window.addEventListener("storage", sincronizarTema);
    return () => {
      window.removeEventListener("valhalla:tema-cambiado", sincronizarTema);
      window.removeEventListener("valhalla:comercio-actualizado", sincronizarTema);
      window.removeEventListener("storage", sincronizarTema);
    };
  }, [colorTema]);

  if (!abierto || !pedido) return null;

  const tema = obtenerTemaComercio(temaIdActual);

  const textoComprobante = [
    "¡Pedido confirmado!",
    `Código de retiro: ${pedido.codigoRetiro}`,
    `PIN secreto: ${pedido.pin}`,
    `A nombre de: ${pedido.nombreFantasia}`,
    `Total: ${formatearPrecio(pedido.total)}`,
    `Medio de pago: ${pedido.medioPago || "A coordinar"}`,
  ].join("\n");

  const copiarComprobante = async () => {
    try {
      await navigator.clipboard.writeText(textoComprobante);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch (err) {
      console.error("No se pudo copiar el comprobante:", err);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-sm p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-3xl border-2 ${tema.bordeDestacado} bg-white p-6 md:p-7 text-slate-900 shadow-2xl relative`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar comprobante"
          className="absolute top-4 right-4 w-8 h-8 rounded-full border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center font-bold text-sm transition cursor-pointer"
        >
          ×
        </button>

        <span
          className={`inline-block text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full border mb-2 ${tema.badgeSuave}`}
        >
          Retiro discreto · Caja sellada
        </span>

        <h2 className="text-2xl font-black tracking-tight text-slate-900 mb-1">
          ¡Pedido confirmado!
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 mb-5">
          Tu pedido ya ingresó a preparación. Guardá tu código y PIN para
          retirar en sucursal.
        </p>

        <div className="grid grid-cols-2 gap-3 mb-4">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center">
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
              Código de retiro
            </div>
            <div className="text-xl sm:text-2xl font-black tracking-wider text-slate-900">
              {pedido.codigoRetiro}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center">
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
              PIN secreto
            </div>
            <div className="text-xl sm:text-2xl font-black tracking-widest font-mono text-slate-900">
              {pedido.pin}
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-xs sm:text-sm text-slate-600 mb-5 space-y-1">
          <p>
            A nombre de:{" "}
            <span className="font-bold text-slate-900">
              {pedido.nombreFantasia}
            </span>
          </p>
          <p>
            Total:{" "}
            <span className="font-black text-slate-900">
              {formatearPrecio(pedido.total)}
            </span>
            {pedido.medioPago ? ` · ${pedido.medioPago}` : ""}
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={copiarComprobante}
            className={`w-full py-3 rounded-2xl text-xs font-black uppercase tracking-wider shadow-lg transition active:scale-95 cursor-pointer ${tema.botonPrimario}`}
          >
            {copiado ? "Comprobante copiado ✓" : "Copiar comprobante"}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
