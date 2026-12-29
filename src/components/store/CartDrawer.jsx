import React, { useState, useEffect } from 'react';
import { useCart } from '../../context/CartContext';
import { obtenerTemaComercio } from '../../utils/temasComercio';

const leerColorTema = () => {
  try {
    const comercioLocal = JSON.parse(localStorage.getItem('valhalla_comercio')) || {};
    return comercioLocal.colorTema || 'emerald';
  } catch {
    return 'emerald';
  }
};

export const CartDrawer = ({ onOpenCheckout, colorTema, tema: temaProp }) => {
  const { totalPrice, totalItems, cart, updateQuantity } = useCart();
  const [isOpen, setIsOpen] = useState(false);
  const [forzarVisible, setForzarVisible] = useState(false);
  const [copiadoCodigos, setCopiadoCodigos] = useState(false);
  const [temaIdActual, setTemaIdActual] = useState(
    () => temaProp?.id || colorTema || leerColorTema()
  );

  useEffect(() => {
    if (temaProp?.id || colorTema) {
      setTemaIdActual(temaProp?.id || colorTema);
    }
  }, [temaProp?.id, colorTema]);

  useEffect(() => {
    const sincronizarTema = (evento) => {
      setTemaIdActual(
        evento?.detail?.colorTema || temaProp?.id || colorTema || leerColorTema()
      );
    };

    const abrirCarritoDesdeNavbar = () => {
      setForzarVisible(true);
      setIsOpen(true);
    };

    window.addEventListener('valhalla:tema-cambiado', sincronizarTema);
    window.addEventListener('valhalla:comercio-actualizado', sincronizarTema);
    window.addEventListener('storage', sincronizarTema);
    window.addEventListener('valhalla:abrir-carrito', abrirCarritoDesdeNavbar);

    return () => {
      window.removeEventListener('valhalla:tema-cambiado', sincronizarTema);
      window.removeEventListener('valhalla:comercio-actualizado', sincronizarTema);
      window.removeEventListener('storage', sincronizarTema);
      window.removeEventListener('valhalla:abrir-carrito', abrirCarritoDesdeNavbar);
    };
  }, [temaProp?.id, colorTema]);

  useEffect(() => {
    if (totalItems > 0) {
      setForzarVisible(false);
    }
  }, [totalItems]);

  if (totalItems === 0 && !forzarVisible) return null;

  const tema = temaProp || obtenerTemaComercio(temaIdActual);

  const copiarPedidoSoloCodigos = async (e) => {
    e.stopPropagation();
    if (!Array.isArray(cart) || cart.length === 0) return;

    try {
      const comercioLocal = (() => {
        try {
          return JSON.parse(localStorage.getItem('valhalla_comercio')) || {};
        } catch {
          return {};
        }
      })();
      const nombreComercio = String(
        comercioLocal.name || comercioLocal.nombreComercio || 'VALHALLA STORE'
      ).toUpperCase();

      const lineas = cart.map((item) => {
        const codigo = item.codigo || item.sku || item.id || 'SIN-COD';
        const cantidad = Number(item.quantity) || 1;
        return `- ${cantidad}x ${codigo}`;
      });

      const totalFormateado = `$ ${Number(totalPrice || 0).toLocaleString('es-AR')}`;
      const texto = `Hola ${nombreComercio}! Consulta:\n${lineas.join('\n')}\nTotal: ${totalFormateado}`;

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(texto);
      } else {
        throw new Error('Portapapeles no disponible');
      }
      setCopiadoCodigos(true);
      setTimeout(() => setCopiadoCodigos(false), 2000);
    } catch (error) {
      console.error('No se pudo copiar el pedido en códigos:', error);
    }
  };

  return (
    <div
      className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-11/12 max-w-xl bg-white/90 backdrop-blur-xl text-slate-900 border-2 ${tema.bordeDestacado} rounded-3xl p-3.5 md:p-4 shadow-2xl flex flex-col gap-3 transition-all`}
    >
      {isOpen && (
        <div className="max-h-56 overflow-y-auto space-y-2 pr-1 custom-scrollbar border-b border-slate-200/80 pb-3">
          <div className="flex items-center justify-between pb-1 gap-2">
            <span
              className={`text-[11px] font-black uppercase tracking-wider ${tema.textoAcento}`}
            >
              Detalle de tu Compra
            </span>
            <div className="flex items-center gap-1.5">
              {totalItems > 0 && (
                <button
                  type="button"
                  onClick={copiarPedidoSoloCodigos}
                  className="text-slate-700 hover:text-slate-950 text-[10px] font-black px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors cursor-pointer"
                >
                  {copiadoCodigos ? 'Códigos copiados ✓' : 'Copiar pedido (solo códigos)'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setForzarVisible(false);
                }}
                className="text-slate-400 hover:text-slate-700 text-xs font-bold px-2 py-0.5 rounded-lg bg-slate-100 cursor-pointer"
              >
                Cerrar ✕
              </button>
            </div>
          </div>

          {totalItems === 0 ? (
            <p className="text-xs text-slate-500 text-center py-4 font-medium">
              Tu carrito está vacío. Agregá productos para armar tu pedido.
            </p>
          ) : (
            cart.map((item) => {
              const subtotalItem =
                Number(item.precioOferta || item.precio || 0) * Number(item.quantity);
              const stockMax =
                item.stockMaximo !== undefined && item.stockMaximo !== null
                  ? Number(item.stockMaximo)
                  : null;
              const llegoAlMaximo = stockMax !== null && Number(item.quantity) >= stockMax;

              return (
                <div
                  key={item.cartItemId || item.id}
                  className="flex items-center justify-between bg-white/95 border border-slate-200/90 rounded-2xl p-2.5 shadow-2xs gap-2"
                >
                  <div className="flex items-center gap-2.5 overflow-hidden min-w-0">
                    {item.imagen && (
                      <img
                        src={item.imagen}
                        alt={item.nombre}
                        className="w-10 h-10 object-cover rounded-xl border border-slate-200 shrink-0 bg-white"
                      />
                    )}
                    <div className="truncate">
                      <h4 className="text-xs font-black text-slate-800 truncate">{item.nombre}</h4>
                      <div className="flex flex-wrap items-center gap-1 mt-0.5">
                        {(item.codigo || item.sku) && (
                          <span className="text-[10px] font-mono font-bold text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded-md">
                            {item.codigo || item.sku}
                          </span>
                        )}
                        {item.talle && (
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md border inline-block ${tema.badgeSuave}`}
                          >
                            Talle: {item.talle}
                          </span>
                        )}
                        {item.soloContado && (
                          <span className="text-[10px] font-black text-amber-900 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md">
                            Solo de contado
                          </span>
                        )}
                        {item.esPorPedido && (
                          <span className="text-[10px] font-bold text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded-md">
                            Por pedido
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-bold text-slate-500 block mt-0.5">
                        ${subtotalItem.toLocaleString('es-AR')}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-1 shrink-0 shadow-2xs">
                    <button
                      type="button"
                      onClick={() => updateQuantity(item.cartItemId || item.id, -1)}
                      className="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center justify-center text-xs transition-colors cursor-pointer"
                    >
                      -
                    </button>
                    <span className="text-xs font-black w-5 text-center text-slate-800">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={llegoAlMaximo}
                      onClick={() => updateQuantity(item.cartItemId || item.id, 1)}
                      className={`w-6 h-6 rounded-lg font-bold flex items-center justify-center text-xs transition-colors ${
                        llegoAlMaximo
                          ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                          : `${tema.botonPrimario} cursor-pointer`
                      }`}
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      <div
        className="flex items-center justify-between gap-2 cursor-pointer select-none min-w-0"
        onClick={() => setIsOpen(!isOpen)}
      >
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 shadow-inner ${tema.iconoSuave}`}
          >
            <i
              className={`bx ${
                isOpen ? 'bx-chevron-down' : 'bx-cart-alt'
              } text-xl font-black transition-transform`}
            ></i>
          </div>

          <div className="min-w-0">
            <span
              className={`text-[10px] md:text-xs font-black uppercase tracking-wider flex items-center gap-1 truncate ${tema.loaderTexto}`}
            >
              Valhalla Store ({totalItems} {totalItems === 1 ? 'ítem' : 'ítems'})
              <span className="text-[9px] underline text-slate-400 font-normal ml-1">
                ({isOpen ? 'ocultar' : 'ver detalle'})
              </span>
            </span>
            <span className="text-xl md:text-2xl font-black text-slate-900 tracking-tight block truncate">
              ${totalPrice.toLocaleString('es-AR')}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={totalItems === 0}
            onClick={copiarPedidoSoloCodigos}
            className="hidden sm:inline-flex items-center gap-1 px-3 py-2.5 md:py-3 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 font-black text-[11px] uppercase tracking-wide transition-transform active:scale-95 cursor-pointer whitespace-nowrap"
          >
            <i className="bx bx-copy text-base"></i>
            {copiadoCodigos ? 'Copiado ✓' : 'Códigos'}
          </button>

          <button
            type="button"
            disabled={totalItems === 0}
            onClick={(e) => {
              e.stopPropagation();
              if (typeof onOpenCheckout === 'function') {
                onOpenCheckout();
              }
            }}
            className={`font-black px-3.5 sm:px-4 md:px-5 py-2.5 md:py-3 rounded-2xl shadow-lg flex items-center gap-1.5 sm:gap-2 uppercase tracking-wide text-[11px] sm:text-xs md:text-sm transition-transform active:scale-95 cursor-pointer disabled:opacity-50 whitespace-nowrap ${tema.botonPrimario}`}
          >
            <i className="bx bxl-whatsapp text-base sm:text-lg md:text-xl"></i> Enviar Pedido
          </button>
        </div>
      </div>
    </div>
  );
};
