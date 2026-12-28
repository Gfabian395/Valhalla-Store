import React, { useState, useEffect } from 'react';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../../services/firebase';

export const CategoryModal = ({
  isOpen,
  onClose,
  storeId,
  categoriasExistentes = [],
  onCategoryCreated,
  tema,
}) => {
  const [nombre, setNombre] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setNombre('');
      setError('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nombreLimpio = nombre.trim();
    if (!nombreLimpio) return;

    const yaExiste = categoriasExistentes.some(
      (cat) => String(cat.nombre || '').trim().toLowerCase() === nombreLimpio.toLowerCase()
    );
    if (yaExiste) {
      setError('Ya existe una categoría con ese nombre en tu comercio.');
      return;
    }

    if (!storeId) {
      setError('No se detectó el comercio activo.');
      return;
    }

    setGuardando(true);
    setError('');

    try {
      const docRef = await addDoc(
        collection(db, 'comercios', storeId, 'categorias'),
        {
          nombre: nombreLimpio,
          createdAt: serverTimestamp(),
        }
      );

      if (typeof onCategoryCreated === 'function') {
        onCategoryCreated({ id: docRef.id, nombre: nombreLimpio });
      }
      onClose();
    } catch (err) {
      console.error('Error al crear categoría:', err);
      setError('No se pudo guardar la categoría en Firebase.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 relative"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar modal de categoría"
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm cursor-pointer"
        >
          ✕
        </button>

        <span
          className={`text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full border ${
            tema?.badgeSuave || 'bg-emerald-50 text-emerald-700 border-emerald-200'
          }`}
        >
          Catálogo del Comercio
        </span>
        <h3 className="text-lg font-black text-slate-900 mt-1.5 mb-3">
          Nueva Categoría
        </h3>

        {error && (
          <p className="text-xs font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-2xl px-3 py-2 mb-3">
            {error}
          </p>
        )}

        <form
          onSubmit={handleSubmit}
          className="space-y-4 text-xs font-bold text-slate-600"
        >
          <div>
            <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
              Nombre de la categoría
            </label>
            <input
              type="text"
              required
              autoFocus
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Ej: Zapatillas, Roperos, Electrónica"
              className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-sm text-slate-800 font-normal outline-none focus:bg-white focus:ring-2 ${
                tema?.inputFoco || 'focus:ring-emerald-200 focus:border-emerald-400'
              }`}
            />
          </div>

          <button
            type="submit"
            disabled={guardando}
            className={`w-full disabled:opacity-60 font-black py-3 rounded-2xl text-xs uppercase tracking-wider shadow cursor-pointer ${
              tema?.botonPrimario || 'bg-emerald-600 hover:bg-emerald-700 text-white'
            }`}
          >
            {guardando ? 'Guardando...' : 'Guardar Categoría'}
          </button>
        </form>
      </div>
    </div>
  );
};
