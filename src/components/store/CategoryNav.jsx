import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { obtenerTemaComercio } from '../../utils/temasComercio';

const leerColorTema = () => {
  try {
    const comercioLocal = JSON.parse(localStorage.getItem('valhalla_comercio')) || {};
    return comercioLocal.colorTema || 'emerald';
  } catch {
    return 'emerald';
  }
};

export const CategoryNav = ({
  categorias,
  categoriaSeleccionada,
  onSelectCategoria,
  onAddCategory,
  onDeleteCategory,
  vistaAdmin,
  colorTema,
  tema: temaProp
}) => {
  const [temaIdActual, setTemaIdActual] = useState(
    () => temaProp?.id || colorTema || leerColorTema()
  );
  const [expandidas, setExpandidas] = useState(false);
  const contenedorRef = useRef(null);
  const [puedeIzquierda, setPuedeIzquierda] = useState(false);
  const [puedeDerecha, setPuedeDerecha] = useState(false);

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

    window.addEventListener('valhalla:tema-cambiado', sincronizarTema);
    window.addEventListener('valhalla:comercio-actualizado', sincronizarTema);
    window.addEventListener('storage', sincronizarTema);
    return () => {
      window.removeEventListener('valhalla:tema-cambiado', sincronizarTema);
      window.removeEventListener('valhalla:comercio-actualizado', sincronizarTema);
      window.removeEventListener('storage', sincronizarTema);
    };
  }, [temaProp?.id, colorTema]);

  const tema = temaProp || obtenerTemaComercio(temaIdActual);

  const listaOrdenada = useMemo(() => {
    const normalizadas = (categorias || [])
      .map((cat) => {
        if (typeof cat === 'string') {
          const nombre = cat.trim();
          return {
            id: nombre === 'Todos' ? '__todos__' : '',
            nombre,
            esTodos: nombre.toLowerCase() === 'todos'
          };
        }
        const nombre = String(cat?.nombre || '').trim();
        return {
          id: cat?.id || '',
          nombre,
          esTodos: nombre.toLowerCase() === 'todos'
        };
      })
      .filter((cat) => Boolean(cat.nombre));

    const todos = normalizadas.filter((cat) => cat.esTodos);
    const resto = normalizadas
      .filter((cat) => !cat.esTodos)
      .sort((a, b) =>
        a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' })
      );

    return [...todos, ...resto];
  }, [categorias]);

  const actualizarFlechas = useCallback(() => {
    if (expandidas) {
      setPuedeIzquierda(false);
      setPuedeDerecha(false);
      return;
    }
    const el = contenedorRef.current;
    if (!el) return;
    const tolerancia = 4;
    setPuedeIzquierda(el.scrollLeft > tolerancia);
    setPuedeDerecha(el.scrollLeft + el.clientWidth < el.scrollWidth - tolerancia);
  }, [expandidas]);

  useEffect(() => {
    actualizarFlechas();
    const el = contenedorRef.current;
    if (!el || expandidas) return;

    const observer = new ResizeObserver(actualizarFlechas);
    observer.observe(el);
    window.addEventListener('resize', actualizarFlechas);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', actualizarFlechas);
    };
  }, [actualizarFlechas, listaOrdenada.length, vistaAdmin, expandidas]);

  const desplazarLista = (direccion) => {
    const el = contenedorRef.current;
    if (!el) return;
    const paso = Math.max(220, Math.round(el.clientWidth * 0.65));
    el.scrollBy({
      left: direccion * paso,
      behavior: 'smooth'
    });
  };

  const mostrarBotonDesplegar = listaOrdenada.length > 4;

  return (
    <div className="space-y-2 pb-3 mb-5 max-w-full min-w-0">
      <div className="relative flex items-start gap-1.5 max-w-full min-w-0">
        {!expandidas && puedeIzquierda && (
          <button
            type="button"
            onClick={() => desplazarLista(-1)}
            aria-label="Desplazar categorías a la izquierda"
            title="Categorías anteriores"
            className="w-9 h-9 mt-1 rounded-2xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-black text-lg flex items-center justify-center shadow-sm shrink-0 cursor-pointer transition-colors"
          >
            ‹
          </button>
        )}

        <div
          ref={contenedorRef}
          onScroll={actualizarFlechas}
          className={
            expandidas
              ? 'flex flex-wrap items-center gap-2 sm:gap-2.5 py-1 flex-1 min-w-0'
              : 'flex items-center gap-2 sm:gap-2.5 overflow-x-auto scroll-smooth py-1 scrollbar-none flex-1 min-w-0'
          }
        >
          {listaOrdenada.map((cat) => {
            const activa = categoriaSeleccionada === cat.nombre;
            const puedeEliminar =
              vistaAdmin &&
              !cat.esTodos &&
              Boolean(cat.id) &&
              typeof onDeleteCategory === 'function';

            if (puedeEliminar) {
              return (
                <div
                  key={cat.id || cat.nombre}
                  className={`inline-flex items-center rounded-2xl border-2 transition-all shrink-0 overflow-hidden shadow-xs ${
                    activa
                      ? `${tema.botonPrimario} ${tema.bordeDestacado} shadow-md`
                      : `bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 ${tema.bordeHover}`
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectCategoria(cat.nombre)}
                    className="pl-3.5 pr-2 py-2 text-xs font-black uppercase tracking-wider whitespace-nowrap cursor-pointer"
                  >
                    {cat.nombre}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteCategory(cat);
                    }}
                    title={`Eliminar categoría ${cat.nombre}`}
                    aria-label={`Eliminar categoría ${cat.nombre}`}
                    className={`pr-2.5 pl-1.5 py-2 text-xs font-black leading-none flex items-center justify-center transition-colors cursor-pointer border-l ${
                      activa
                        ? 'border-white/25 text-white/90 hover:text-white hover:bg-black/15'
                        : 'border-slate-200/80 dark:border-slate-700 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60'
                    }`}
                  >
                    ×
                  </button>
                </div>
              );
            }

            return (
              <button
                type="button"
                key={cat.id || cat.nombre}
                onClick={() => onSelectCategoria(cat.nombre)}
                className={`px-4 py-2 rounded-2xl text-xs font-black uppercase tracking-wider whitespace-nowrap transition-all shadow-xs cursor-pointer shrink-0 ${
                  activa
                    ? `${tema.botonPrimario} border-2 ${tema.bordeDestacado} shadow-md`
                    : `bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-2 border-slate-200 dark:border-slate-700 ${tema.bordeHover}`
                }`}
              >
                {cat.nombre}
              </button>
            );
          })}

          {/* El botón para crear nueva categoría solo se renderiza si vistaAdmin es verdadero */}
          {vistaAdmin && typeof onAddCategory === 'function' && (
            <button
              type="button"
              onClick={onAddCategory}
              className={`px-4 py-2 rounded-2xl text-xs font-black uppercase tracking-wider whitespace-nowrap flex items-center gap-1.5 shadow-md transition-transform active:scale-95 cursor-pointer shrink-0 border-2 border-transparent ${tema.botonPrimario}`}
              title="Crear Nueva Categoría"
            >
              <i className="bx bx-plus text-base font-bold leading-none"></i>
              <span>Nueva Categoría</span>
            </button>
          )}
        </div>

        {!expandidas && puedeDerecha && (
          <button
            type="button"
            onClick={() => desplazarLista(1)}
            aria-label="Desplazar categorías a la derecha"
            title="Más categorías"
            className="w-9 h-9 mt-1 rounded-2xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-black text-lg flex items-center justify-center shadow-sm shrink-0 cursor-pointer transition-colors"
          >
            ›
          </button>
        )}
      </div>

      {mostrarBotonDesplegar && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setExpandidas((prev) => !prev)}
            aria-expanded={expandidas}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 shadow-2xs cursor-pointer transition-colors"
          >
            <i
              className={`bx ${expandidas ? 'bx-chevron-up' : 'bx-chevron-down'} text-sm`}
            ></i>
            <span>
              {expandidas
                ? 'Contraer categorías'
                : 'Desplegar todas las categorías'}
            </span>
          </button>
        </div>
      )}
    </div>
  );
};
