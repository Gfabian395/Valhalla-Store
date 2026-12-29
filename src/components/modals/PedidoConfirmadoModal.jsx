import React, { useState, useEffect } from "react";
import { obtenerTemaComercio } from "../../utils/temasComercio";

const leerComercioLocal = () => {
  try {
    return JSON.parse(localStorage.getItem("valhalla_comercio")) || {};
  } catch {
    return {};
  }
};

const leerColorTema = () => leerComercioLocal().colorTema || "emerald";

const formatearPrecio = (valor) =>
  new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(valor || 0);

const normalizarMedioPago = (valor = "") =>
  String(valor).trim().toLowerCase().replace(/\s+/g, "_");

const esPagoTransferenciaOMercadoPago = (medioPago = "") => {
  const m = normalizarMedioPago(medioPago);
  return (
    m.includes("transfer") ||
    m.includes("mercado_pago") ||
    m.includes("mercadopago") ||
    m === "mp" ||
    m.includes("alias")
  );
};

const dibujarTextoEnvuelto = (ctx, texto, x, y, maxWidth, lineHeight) => {
  const palabras = String(texto || "").split(/\s+/).filter(Boolean);
  let linea = "";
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

export default function PedidoConfirmadoModal({
  abierto,
  onClose,
  pedido,
  colorTema,
}) {
  const [copiado, setCopiado] = useState(false);
  const [copiadoAlias, setCopiadoAlias] = useState(false);
  const [descargandoImg, setDescargandoImg] = useState(false);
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

  const comercioLocal = leerComercioLocal();
  const tema = obtenerTemaComercio(temaIdActual);

  const medioPago = pedido.medioPago || pedido.metodoPago || "A coordinar";
  const mostrarAlias = esPagoTransferenciaOMercadoPago(medioPago);
  const aliasComercio = String(
    pedido.aliasComercio ||
      pedido.aliasTransferencia ||
      comercioLocal.aliasTransferencia ||
      comercioLocal.alias ||
      ""
  ).trim();

  const esDomicilio =
    String(pedido.tipoEntrega || "").toLowerCase().includes("domicilio") ||
    String(pedido.tipoEntrega || "").toLowerCase().includes("envio") ||
    String(pedido.tipoEntrega || "").toLowerCase().includes("envío") ||
    Boolean(pedido.direccionEntrega || pedido.direccion);

  const codigoVisible =
    pedido.codigoRetiro || pedido.codigoEnvio || pedido.codigoPedido || "PEDIDO";
  const nombreCliente =
    pedido.nombreFantasia || pedido.clienteNombre || "Cliente";
  const direccionEntrega = String(
    pedido.direccionEntrega || pedido.direccion || ""
  ).trim();

  const lineasComprobante = [
    "¡Pedido confirmado!",
    `Código: ${codigoVisible}`,
    ...(pedido.pin ? [`PIN secreto: ${pedido.pin}`] : []),
    `A nombre de: ${nombreCliente}`,
    ...(esDomicilio && direccionEntrega ? [`Dirección: ${direccionEntrega}`] : []),
    `Total: ${formatearPrecio(pedido.total)}`,
    `Medio de pago: ${medioPago}`,
    ...(mostrarAlias && aliasComercio ? [`Alias del comercio: ${aliasComercio}`] : []),
  ];

  const textoComprobante = lineasComprobante.join("\n");

  const copiarComprobante = async () => {
    try {
      await navigator.clipboard.writeText(textoComprobante);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch (err) {
      console.error("No se pudo copiar el comprobante:", err);
    }
  };

  const copiarAlias = async () => {
    if (!aliasComercio) return;
    try {
      await navigator.clipboard.writeText(aliasComercio);
      setCopiadoAlias(true);
      setTimeout(() => setCopiadoAlias(false), 2000);
    } catch (err) {
      console.error("No se pudo copiar el alias:", err);
    }
  };

  const descargarComprobanteImg = () => {
    setDescargandoImg(true);
    try {
      const ancho = 700;
      const alto = 470 + (esDomicilio ? 70 : 0) + (mostrarAlias ? 90 : 0);
      const canvas = document.createElement("canvas");
      canvas.width = ancho;
      canvas.height = alto;
      const ctx = canvas.getContext("2d");

      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(0, 0, ancho, alto);

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(24, 24, ancho - 48, alto - 48);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 2;
      ctx.strokeRect(24, 24, ancho - 48, alto - 48);

      ctx.fillStyle = "#0f172a";
      ctx.fillRect(24, 24, ancho - 48, 96);

      ctx.fillStyle = "#34d399";
      ctx.font = "bold 13px sans-serif";
      ctx.fillText("PEDIDO CONFIRMADO · COMPROBANTE", 48, 58);

      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 24px sans-serif";
      ctx.fillText(codigoVisible, 48, 94);

      let y = 156;

      if (mostrarAlias) {
        ctx.fillStyle = "#ecfdf5";
        ctx.fillRect(48, y - 20, ancho - 96, 62);
        ctx.strokeStyle = "#10b981";
        ctx.strokeRect(48, y - 20, ancho - 96, 62);
        ctx.fillStyle = "#065f46";
        ctx.font = "bold 12px sans-serif";
        ctx.fillText(`ALIAS DEL COMERCIO (${medioPago.toUpperCase()})`, 64, y);
        ctx.font = "bold 19px monospace";
        ctx.fillText(aliasComercio || "No configurado", 64, y + 28);
        y += 88;
      }

      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 15px sans-serif";
      ctx.fillText(`A nombre de: ${nombreCliente}`, 48, y);
      y += 30;

      if (pedido.pin) {
        ctx.fillText(`PIN secreto: ${pedido.pin}`, 48, y);
        y += 30;
      }

      if (esDomicilio) {
        ctx.fillStyle = "#f0f9ff";
        ctx.fillRect(48, y - 16, ancho - 96, mostrarAlias ? 84 : 62);
        ctx.strokeStyle = "#7dd3fc";
        ctx.strokeRect(48, y - 16, ancho - 96, mostrarAlias ? 84 : 62);
        ctx.fillStyle = "#0369a1";
        ctx.font = "bold 12px sans-serif";
        ctx.fillText("ENVÍO A DOMICILIO", 64, y + 4);
        ctx.fillStyle = "#0f172a";
        ctx.font = "14px sans-serif";
        y = dibujarTextoEnvuelto(
          ctx,
          `Dirección: ${direccionEntrega || "A coordinar"}`,
          64,
          y + 26,
          ancho - 128,
          20
        );
        if (mostrarAlias) {
          ctx.fillStyle = "#0c4a6e";
          ctx.font = "bold 13px sans-serif";
          ctx.fillText(`Alias: ${aliasComercio || "No configurado"}`, 64, y + 4);
          y += 26;
        }
        y += 18;
      }

      ctx.fillStyle = "#334155";
      ctx.font = "15px sans-serif";
      ctx.fillText(`Medio de pago: ${medioPago}`, 48, y);
      y += 42;

      ctx.strokeStyle = "#cbd5e1";
      ctx.beginPath();
      ctx.moveTo(48, y - 14);
      ctx.lineTo(ancho - 48, y - 14);
      ctx.stroke();

      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 22px sans-serif";
      ctx.fillText(`Total: ${formatearPrecio(pedido.total)}`, 48, y + 18);

      const link = document.createElement("a");
      link.download = `comprobante-${codigoVisible}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    } catch (err) {
      console.error("Error al descargar comprobante IMG:", err);
      alert("No se pudo descargar el comprobante en imagen.");
    } finally {
      setDescargandoImg(false);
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
          {esDomicilio ? "Pedido confirmado · Envío a domicilio" : "Retiro discreto · Caja sellada"}
        </span>

        <h2 className="text-2xl font-black tracking-tight text-slate-900 mb-1">
          ¡Pedido confirmado!
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 mb-4">
          {esDomicilio
            ? "Tu pedido ya ingresó a preparación para envío a domicilio."
            : "Tu pedido ya ingresó a preparación. Guardá tu código y PIN para retirar en sucursal."}
        </p>

        {mostrarAlias && (
          <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-black uppercase tracking-wider text-emerald-800">
                Alias del comercio ({medioPago})
              </div>
              <div className="font-mono text-sm font-black text-slate-900 truncate">
                {aliasComercio || "No configurado en Configuración"}
              </div>
            </div>
            {aliasComercio && (
              <button
                type="button"
                onClick={copiarAlias}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black uppercase cursor-pointer shrink-0"
              >
                {copiadoAlias ? "Copiado ✓" : "Copiar"}
              </button>
            )}
          </div>
        )}

        <div className={`grid ${pedido.pin ? "grid-cols-2" : "grid-cols-1"} gap-3 mb-4`}>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center">
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
              {esDomicilio ? "Código de envío" : "Código de retiro"}
            </div>
            <div className="text-xl sm:text-2xl font-black tracking-wider text-slate-900">
              {codigoVisible}
            </div>
          </div>

          {pedido.pin && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center">
              <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                PIN secreto
              </div>
              <div className="text-xl sm:text-2xl font-black tracking-widest font-mono text-slate-900">
                {pedido.pin}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-xs sm:text-sm text-slate-600 mb-5 space-y-1">
          <p>
            A nombre de:{" "}
            <span className="font-bold text-slate-900">{nombreCliente}</span>
          </p>
          {esDomicilio && (
            <p>
              Dirección:{" "}
              <span className="font-bold text-slate-900">
                {direccionEntrega || "A coordinar"}
              </span>
              {mostrarAlias && aliasComercio ? ` · Alias: ${aliasComercio}` : ""}
            </p>
          )}
          <p>
            Total:{" "}
            <span className="font-black text-slate-900">
              {formatearPrecio(pedido.total)}
            </span>
            {` · ${medioPago}`}
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            disabled={descargandoImg}
            onClick={descargarComprobanteImg}
            className={`w-full py-3 rounded-2xl text-xs font-black uppercase tracking-wider shadow-lg transition active:scale-95 cursor-pointer disabled:opacity-60 ${tema.botonPrimario}`}
          >
            {descargandoImg ? "Generando IMG..." : "Descargar comprobante IMG"}
          </button>

          <button
            type="button"
            onClick={copiarComprobante}
            className="w-full py-2.5 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-black uppercase tracking-wider text-slate-800 transition cursor-pointer"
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
