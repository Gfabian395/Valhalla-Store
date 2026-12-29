import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { doc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../services/firebase';
import { LISTA_TEMAS_COMERCIO, obtenerTemaComercio } from '../utils/temasComercio';
import { ImportarExcelModal } from '../components/modals/ImportarExcelModal';

const MAX_CAMBIOS_ROL = 3;
const TAMANO_LOGO_CUADRADO = 512;
const CALIDAD_LOGO_JPEG = 0.82;
const LIMITE_BYTES_LOGO_FIRESTORE = 650000;
const CLAVE_MODO_OSCURO = 'valhalla_modo_oscuro';

const leerComercioLocal = () => {
  try {
    return JSON.parse(localStorage.getItem('valhalla_comercio')) || {};
  } catch {
    return {};
  }
};

const leerModoOscuroLocal = () => {
  try {
    const directo = localStorage.getItem(CLAVE_MODO_OSCURO);
    if (directo === 'dark' || directo === 'light') {
      return directo === 'dark';
    }
    const comercio = leerComercioLocal();
    if (typeof comercio.modoOscuro === 'boolean') {
      return comercio.modoOscuro;
    }
    return document.documentElement.classList.contains('dark');
  } catch {
    return false;
  }
};

const estimarBytesUtf8 = (valor) => {
  try {
    return new TextEncoder().encode(String(valor || '')).length;
  } catch {
    return String(valor || '').length;
  }
};

const procesarLogoCuadradoEnNavegador = (
  file,
  tamano = TAMANO_LOGO_CUADRADO,
  calidad = CALIDAD_LOGO_JPEG
) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo del logo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('No se pudo decodificar la imagen del logo.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = tamano;
        canvas.height = tamano;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }

        // Fondo blanco limpio para logos con transparencia en el Navbar
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, tamano, tamano);

        const ladoMenor = Math.min(img.width, img.height);
        const sx = Math.max(0, Math.floor((img.width - ladoMenor) / 2));
        const sy = Math.max(0, Math.floor((img.height - ladoMenor) / 2));

        ctx.drawImage(img, sx, sy, ladoMenor, ladoMenor, 0, 0, tamano, tamano);
        resolve(canvas.toDataURL('image/jpeg', calidad));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });

const calcularDiasRestantes = (fechaVencimientoIso) => {
  if (!fechaVencimientoIso) return 24;
  const target = new Date(fechaVencimientoIso).getTime();
  if (Number.isNaN(target)) return 24;
  const diffMs = target - Date.now();
  return Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
};

const formatearFechaAR = (fechaIso) => {
  if (!fechaIso) return 'Sin fecha registrada';
  const fecha = new Date(fechaIso);
  if (Number.isNaN(fecha.getTime())) return 'Sin fecha registrada';
  return fecha.toLocaleDateString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

export default function Configuracion({ storeId: storeIdProp, colorTema: colorTemaProp }) {
  const comercioInicial = leerComercioLocal();
  const usuarioAuth = auth.currentUser;

  const storeId =
    storeIdProp ||
    localStorage.getItem('valhalla_store_id') ||
    usuarioAuth?.uid ||
    '';

  const [colorTema, setColorTema] = useState(
    () => colorTemaProp || comercioInicial.colorTema || 'emerald'
  );
  const [logoComercio, setLogoComercio] = useState(
    () => comercioInicial.logoUrl || comercioInicial.logo || ''
  );
  const [modoOscuroComercio, setModoOscuroComercio] = useState(() => leerModoOscuroLocal());
  const [guardando, setGuardando] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [mensajeEstado, setMensajeEstado] = useState('');
  const [errorEstado, setErrorEstado] = useState('');
  const [copiadoRol, setCopiadoRol] = useState('');
  const [modalExcelOpen, setModalExcelOpen] = useState(false);

  // Datos bloqueados por Google Auth / Plataforma
  const duenoNombreAuth =
    comercioInicial.duenoNombre || usuarioAuth?.displayName || 'Titular Google Auth';
  const duenoEmailAuth = comercioInicial.duenoEmail || usuarioAuth?.email || '';
  const [nombreComercioAuth, setNombreComercioAuth] = useState(
    comercioInicial.name || comercioInicial.nombreComercio || 'Valhalla Store'
  );

  // Datos editables por el comercio
  const [whatsappComercio, setWhatsappComercio] = useState(
    comercioInicial.whatsapp || comercioInicial.phone || ''
  );
  const [direccionSucursal, setDireccionSucursal] = useState(
    comercioInicial.direccionSucursal || ''
  );

  // Estado de suscripción controlado por Valhalla (solo lectura en el comercio)
  const [suscripcionActiva, setSuscripcionActiva] = useState(
    comercioInicial.suscripcionActiva !== false
  );
  const [fechaVencimiento, setFechaVencimiento] = useState(() => {
    if (comercioInicial.fechaVencimiento) return comercioInicial.fechaVencimiento;
    const en24Dias = new Date(Date.now() + 24 * 24 * 60 * 60 * 1000);
    return en24Dias.toISOString();
  });

  // Reglas de catálogo, entrega y cobro (relámpago por defecto 01:00)
  const [duracionRelampagoHHMM, setDuracionRelampagoHHMM] = useState(
    comercioInicial.duracionRelampagoHHMM || '01:00'
  );
  const [habilitarRetiroSucursal, setHabilitarRetiroSucursal] = useState(
    comercioInicial.habilitarRetiroSucursal !== false
  );
  const [habilitarEnvioWhatsapp, setHabilitarEnvioWhatsapp] = useState(
    comercioInicial.habilitarEnvioWhatsapp !== false
  );
  const [aliasTransferencia, setAliasTransferencia] = useState(
    comercioInicial.aliasTransferencia ||
      comercioInicial.alias ||
      comercioInicial.aliasComercio ||
      ''
  );

  // 2 roles operativos aislados (por defecto el dueño; máximo 3 cambios por rol)
  const emailBaseDueno = String(duenoEmailAuth || '').trim().toLowerCase();
  const nombreBaseDueno = String(duenoNombreAuth || 'Dueño').trim();

  const [emailArmadoOriginal, setEmailArmadoOriginal] = useState(
    String(comercioInicial.roles?.armado?.email || emailBaseDueno).trim().toLowerCase()
  );
  const [cambiosArmadoUsados, setCambiosArmadoUsados] = useState(
    Number(comercioInicial.roles?.armado?.cambiosRealizados || 0)
  );
  const [rolArmado, setRolArmado] = useState({
    nombre: comercioInicial.roles?.armado?.nombre || nombreBaseDueno,
    email: comercioInicial.roles?.armado?.email || emailBaseDueno,
    activo: comercioInicial.roles?.armado?.activo !== false,
    bloquearCaja: true,
  });

  const [emailSucursalOriginal, setEmailSucursalOriginal] = useState(
    String(comercioInicial.roles?.sucursal?.email || emailBaseDueno).trim().toLowerCase()
  );
  const [cambiosSucursalUsados, setCambiosSucursalUsados] = useState(
    Number(comercioInicial.roles?.sucursal?.cambiosRealizados || 0)
  );
  const [rolSucursal, setRolSucursal] = useState({
    nombre: comercioInicial.roles?.sucursal?.nombre || nombreBaseDueno,
    email: comercioInicial.roles?.sucursal?.email || emailBaseDueno,
    activo: comercioInicial.roles?.sucursal?.activo !== false,
    bloquearPedidos: true,
  });

  useEffect(() => {
    if (colorTemaProp) {
      setColorTema(colorTemaProp);
    }
  }, [colorTemaProp]);

  useEffect(() => {
    const sincronizarModo = (evento) => {
      if (typeof evento?.detail?.modoOscuro === 'boolean') {
        setModoOscuroComercio(evento.detail.modoOscuro);
      } else {
        setModoOscuroComercio(leerModoOscuroLocal());
      }
    };

    window.addEventListener('valhalla:modo-oscuro-cambiado', sincronizarModo);
    window.addEventListener('storage', sincronizarModo);
    return () => {
      window.removeEventListener('valhalla:modo-oscuro-cambiado', sincronizarModo);
      window.removeEventListener('storage', sincronizarModo);
    };
  }, []);

  useEffect(() => {
    const cargarConfiguracion = async () => {
      if (!storeId) {
        setCargando(false);
        return;
      }

      try {
        setCargando(true);
        const snap = await getDoc(doc(db, 'comercios', storeId));
        if (snap.exists()) {
          const data = snap.data();
          setNombreComercioAuth(
            (prev) => data.name || data.nombreComercio || prev || 'Valhalla Store'
          );
          setWhatsappComercio(data.whatsapp || data.phone || '');
          setDireccionSucursal(data.direccionSucursal || '');
          if (data.logoUrl || data.logo) {
            setLogoComercio(data.logoUrl || data.logo || '');
          }
          if (typeof data.modoOscuro === 'boolean') {
            setModoOscuroComercio(data.modoOscuro);
          }
          if (data.colorTema && !colorTemaProp) {
            setColorTema(data.colorTema);
          }
          if (typeof data.suscripcionActiva === 'boolean') {
            setSuscripcionActiva(data.suscripcionActiva);
          }
          if (data.fechaVencimiento) {
            setFechaVencimiento(data.fechaVencimiento);
          }
          if (data.duracionRelampagoHHMM) {
            setDuracionRelampagoHHMM(data.duracionRelampagoHHMM);
          }
          if (typeof data.habilitarRetiroSucursal === 'boolean') {
            setHabilitarRetiroSucursal(data.habilitarRetiroSucursal);
          }
          if (typeof data.habilitarEnvioWhatsapp === 'boolean') {
            setHabilitarEnvioWhatsapp(data.habilitarEnvioWhatsapp);
          }

          const aliasDesdeFirestore =
            data.aliasTransferencia ??
            data.alias ??
            data.aliasComercio ??
            data.datosBancarios?.alias ??
            '';
          setAliasTransferencia(String(aliasDesdeFirestore));

          const duenoRefEmail = String(
            data.duenoEmail || usuarioAuth?.email || emailBaseDueno
          )
            .trim()
            .toLowerCase();
          const duenoRefNombre = String(
            data.duenoNombre || usuarioAuth?.displayName || nombreBaseDueno
          ).trim();

          if (data.roles?.armado) {
            const mailArm = String(data.roles.armado.email || duenoRefEmail)
              .trim()
              .toLowerCase();
            setRolArmado({
              nombre: data.roles.armado.nombre || duenoRefNombre,
              email: mailArm,
              activo: data.roles.armado.activo !== false,
              bloquearCaja: true,
            });
            setEmailArmadoOriginal(mailArm);
            setCambiosArmadoUsados(Number(data.roles.armado.cambiosRealizados || 0));
          } else {
            setRolArmado((prev) => ({
              ...prev,
              nombre: prev.nombre || duenoRefNombre,
              email: prev.email || duenoRefEmail,
            }));
            setEmailArmadoOriginal(duenoRefEmail);
          }

          if (data.roles?.sucursal) {
            const mailSuc = String(data.roles.sucursal.email || duenoRefEmail)
              .trim()
              .toLowerCase();
            setRolSucursal({
              nombre: data.roles.sucursal.nombre || duenoRefNombre,
              email: mailSuc,
              activo: data.roles.sucursal.activo !== false,
              bloquearPedidos: true,
            });
            setEmailSucursalOriginal(mailSuc);
            setCambiosSucursalUsados(Number(data.roles.sucursal.cambiosRealizados || 0));
          } else {
            setRolSucursal((prev) => ({
              ...prev,
              nombre: prev.nombre || duenoRefNombre,
              email: prev.email || duenoRefEmail,
            }));
            setEmailSucursalOriginal(duenoRefEmail);
          }
        }
      } catch (error) {
        console.error('Error al cargar configuración del comercio:', error);
      } finally {
        setCargando(false);
      }
    };

    cargarConfiguracion();
  }, [
    storeId,
    colorTemaProp,
    emailBaseDueno,
    nombreBaseDueno,
    usuarioAuth?.displayName,
    usuarioAuth?.email,
  ]);

  const tema = obtenerTemaComercio(colorTema);
  const diasRestantes = useMemo(
    () => calcularDiasRestantes(fechaVencimiento),
    [fechaVencimiento]
  );

  const cambiosArmadoRestantes = Math.max(0, MAX_CAMBIOS_ROL - cambiosArmadoUsados);
  const cambiosSucursalRestantes = Math.max(0, MAX_CAMBIOS_ROL - cambiosSucursalUsados);

  const origen = typeof window !== 'undefined' ? window.location.origin : '';
  const urlArmado = storeId ? `${origen}/store/${storeId}/armado` : `${origen}/armado`;
  const urlSucursal = storeId ? `${origen}/store/${storeId}/sucursal` : `${origen}/sucursal`;

  const copiarEnlaceRol = async (clave, url) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiadoRol(clave);
      setTimeout(() => setCopiadoRol(''), 2000);
    } catch (error) {
      console.error('No se pudo copiar el enlace:', error);
    }
  };

  const handleSeleccionarTema = (nuevoTemaId) => {
    setColorTema(nuevoTemaId);
    const actual = leerComercioLocal();
    localStorage.setItem(
      'valhalla_comercio',
      JSON.stringify({ ...actual, colorTema: nuevoTemaId })
    );
    window.dispatchEvent(
      new CustomEvent('valhalla:tema-cambiado', { detail: { colorTema: nuevoTemaId } })
    );
  };

  const handleToggleModoOscuroComercio = (checked) => {
    const activo = Boolean(checked);
    setModoOscuroComercio(activo);
    document.documentElement.classList.toggle('dark', activo);
    document.documentElement.dataset.themeMode = activo ? 'dark' : 'light';
    try {
      localStorage.setItem(CLAVE_MODO_OSCURO, activo ? 'dark' : 'light');
      const actual = leerComercioLocal();
      localStorage.setItem(
        'valhalla_comercio',
        JSON.stringify({ ...actual, modoOscuro: activo })
      );
    } catch {
      // Ignorar errores de almacenamiento
    }
    window.dispatchEvent(
      new CustomEvent('valhalla:modo-oscuro-cambiado', { detail: { modoOscuro: activo } })
    );
  };

  const handleLogoArchivoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorEstado('');
    setMensajeEstado('');

    try {
      const logoCuadrado = await procesarLogoCuadradoEnNavegador(file);
      if (estimarBytesUtf8(logoCuadrado) > LIMITE_BYTES_LOGO_FIRESTORE) {
        setErrorEstado(
          'El logo procesado supera el límite seguro para Firestore. Probá con una imagen más liviana.'
        );
        return;
      }
      setLogoComercio(logoCuadrado);
      setMensajeEstado(
        'Logo cuadrado listo (recortado a 512x512). Recordá guardar configuración para publicarlo.'
      );
    } catch (error) {
      console.error('Error al procesar logo cuadrado:', error);
      setErrorEstado('No se pudo procesar la imagen del logo.');
    } finally {
      e.target.value = '';
    }
  };

  const handleGuardarConfiguracion = async (e) => {
    e.preventDefault();
    setGuardando(true);
    setMensajeEstado('');
    setErrorEstado('');

    const nuevoEmailArmado = String(rolArmado.email || '').trim().toLowerCase();
    const nuevoEmailSucursal = String(rolSucursal.email || '').trim().toLowerCase();

    const cambioArmadoSolicitado = nuevoEmailArmado !== emailArmadoOriginal;
    const cambioSucursalSolicitado = nuevoEmailSucursal !== emailSucursalOriginal;

    if (cambioArmadoSolicitado && cambiosArmadoUsados >= MAX_CAMBIOS_ROL) {
      setGuardando(false);
      setErrorEstado(
        'Alcanzaste el límite de 3 cambios para el encargado de Pedidos / Armado. Contactá a soporte de Valhalla para un 4to cambio.'
      );
      return;
    }

    if (cambioSucursalSolicitado && cambiosSucursalUsados >= MAX_CAMBIOS_ROL) {
      setGuardando(false);
      setErrorEstado(
        'Alcanzaste el límite de 3 cambios para el encargado de Sucursal / Caja. Contactá a soporte de Valhalla para un 4to cambio.'
      );
      return;
    }

    const totalCambiosArmado = cambiosArmadoUsados + (cambioArmadoSolicitado ? 1 : 0);
    const totalCambiosSucursal = cambiosSucursalUsados + (cambioSucursalSolicitado ? 1 : 0);
    const aliasLimpio = aliasTransferencia.trim();
    const logoLimpio = String(logoComercio || '').trim();
    const modoOscuroActual = Boolean(modoOscuroComercio);

    // Solo campos editables por el comercio (no se sobreescriben nombre/titular/email ni alta/baja)
    const payload = {
      whatsapp: whatsappComercio.trim(),
      phone: whatsappComercio.trim(),
      direccionSucursal: direccionSucursal.trim(),
      colorTema,
      logoUrl: logoLimpio,
      modoOscuro: modoOscuroActual,
      duracionRelampagoHHMM: duracionRelampagoHHMM.trim() || '01:00',
      habilitarRetiroSucursal,
      habilitarEnvioWhatsapp,
      aliasTransferencia: aliasLimpio,
      roles: {
        armado: {
          nombre: rolArmado.nombre.trim() || nombreBaseDueno,
          email: nuevoEmailArmado || emailBaseDueno,
          activo: Boolean(rolArmado.activo),
          acceso: 'solo_pedidos_armado',
          bloquearCaja: true,
          cambiosRealizados: totalCambiosArmado,
          limiteCambios: MAX_CAMBIOS_ROL,
        },
        sucursal: {
          nombre: rolSucursal.nombre.trim() || nombreBaseDueno,
          email: nuevoEmailSucursal || emailBaseDueno,
          activo: Boolean(rolSucursal.activo),
          acceso: 'solo_sucursal_entrega_ciega',
          bloquearPedidos: true,
          cambiosRealizados: totalCambiosSucursal,
          limiteCambios: MAX_CAMBIOS_ROL,
        },
      },
      actualizadoEn: serverTimestamp(),
    };

    try {
      const actual = leerComercioLocal();
      const { actualizadoEn: _ignorar, ...payloadLocal } = payload;
      localStorage.setItem(
        'valhalla_comercio',
        JSON.stringify({ ...actual, ...payloadLocal })
      );
      localStorage.setItem(CLAVE_MODO_OSCURO, modoOscuroActual ? 'dark' : 'light');

      window.dispatchEvent(
        new CustomEvent('valhalla:comercio-actualizado', {
          detail: {
            colorTema,
            aliasTransferencia: aliasLimpio,
            logoUrl: logoLimpio,
            modoOscuro: modoOscuroActual,
          },
        })
      );
      window.dispatchEvent(
        new CustomEvent('valhalla:tema-cambiado', { detail: { colorTema } })
      );
      window.dispatchEvent(
        new CustomEvent('valhalla:modo-oscuro-cambiado', {
          detail: { modoOscuro: modoOscuroActual },
        })
      );

      if (storeId) {
        await updateDoc(doc(db, 'comercios', storeId), payload);
      }

      setEmailArmadoOriginal(nuevoEmailArmado || emailBaseDueno);
      setEmailSucursalOriginal(nuevoEmailSucursal || emailBaseDueno);
      setCambiosArmadoUsados(totalCambiosArmado);
      setCambiosSucursalUsados(totalCambiosSucursal);
      setMensajeEstado('Configuración guardada y sincronizada correctamente.');
    } catch (error) {
      console.error('Error al guardar configuración:', error);
      setErrorEstado(
        'Se guardó en el navegador, pero hubo un error al sincronizar con Firebase.'
      );
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 py-5 sm:py-7 space-y-6 text-slate-900">
      {/* Encabezado */}
      <div
        className={`bg-white border-2 ${tema.bordeDestacado} rounded-3xl p-5 sm:p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4`}
      >
        <div>
          <span
            className={`inline-block text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full border mb-2 ${tema.badgeSuave}`}
          >
            Configuración General · Multi-Sucursal Valhalla
          </span>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900">
            Ajustes de {nombreComercioAuth}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Alta y baja administradas por Valhalla. Identidad vinculada a Google Auth.
          </p>
        </div>

        <Link
          to="/"
          className="px-4 py-2.5 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-black uppercase tracking-wider text-slate-700 transition self-start md:self-auto"
        >
          ← Volver al Panel
        </Link>
      </div>

      {errorEstado && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs sm:text-sm font-bold text-rose-800">
          {errorEstado}
        </div>
      )}

      {mensajeEstado && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs sm:text-sm font-bold text-emerald-800">
          {mensajeEstado}
        </div>
      )}

      {cargando ? (
        <div className="bg-white border border-slate-200 rounded-3xl p-10 text-center text-xs font-bold text-slate-500">
          Cargando configuración del comercio...
        </div>
      ) : (
        <form onSubmit={handleGuardarConfiguracion} className="space-y-6">
          {/* Ventana de Suscripción y Días Restantes (controlada por Valhalla) */}
          <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-black text-slate-900">
                  Suscripción y Estado del Mes
                </h2>
                <p className="text-xs text-slate-500">
                  Plan mensual $50.000 ARS (débito automático) · Activación + 1er mes $100.000 ARS.
                </p>
              </div>

              <span
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-black border ${
                  suscripcionActiva && diasRestantes > 0
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    suscripcionActiva && diasRestantes > 0 ? 'bg-emerald-500' : 'bg-rose-500'
                  }`}
                />
                {suscripcionActiva && diasRestantes > 0 ? 'Mes pago · Habilitado' : 'Vencido / Pausado'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  Días restantes
                </div>
                <div className="text-2xl font-black text-slate-900 mt-1">
                  {diasRestantes} {diasRestantes === 1 ? 'día' : 'días'}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  Próximo vencimiento
                </div>
                <div className="text-base font-black text-slate-900 mt-2">
                  {formatearFechaAR(fechaVencimiento)}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 flex flex-col justify-between">
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  Alta / Baja de comercio
                </div>
                <p className="text-xs font-bold text-slate-700 mt-2">
                  Gestionado exclusivamente por el dueño de Valhalla.
                </p>
              </div>
            </div>
          </section>

          {/* Datos del Dueño y Comercio */}
          <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-black text-slate-900">
                Datos del Titular (Google Auth)
              </h2>
              <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                Nombre, titular y email bloqueados
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-bold text-slate-600">
              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Nombre del titular (Google Auth)
                </label>
                <input
                  type="text"
                  readOnly
                  value={duenoNombreAuth}
                  className="w-full bg-slate-100 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-600 font-normal cursor-not-allowed outline-none"
                />
              </div>

              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Email de acceso / facturación (Google Auth)
                </label>
                <input
                  type="email"
                  readOnly
                  value={duenoEmailAuth}
                  className="w-full bg-slate-100 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-600 font-normal cursor-not-allowed outline-none"
                />
              </div>

              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Nombre del comercio (vinculado a cuenta)
                </label>
                <input
                  type="text"
                  readOnly
                  value={nombreComercioAuth}
                  className="w-full bg-slate-100 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-600 font-normal cursor-not-allowed outline-none"
                />
              </div>

              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  WhatsApp receptor de pedidos
                </label>
                <input
                  type="tel"
                  value={whatsappComercio}
                  onChange={(e) => setWhatsappComercio(e.target.value)}
                  placeholder="Ej: 5491123456789"
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-800 font-normal outline-none focus:bg-white focus:ring-2 ${tema.inputFoco}`}
                />
              </div>

              <div className="md:col-span-2">
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Dirección del local / sucursal de retiro (editable)
                </label>
                <input
                  type="text"
                  value={direccionSucursal}
                  onChange={(e) => setDireccionSucursal(e.target.value)}
                  placeholder="Ej: Av. Calchaquí 1234, Bernal Oeste"
                  className={`w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-800 font-normal outline-none focus:bg-white focus:ring-2 ${tema.inputFoco}`}
                />
              </div>
            </div>
          </section>

          {/* 2 Usuarios / Roles Operativos Aislados */}
          <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-xs space-y-4">
            <div>
              <h2 className="text-base font-black text-slate-900">
                Roles Operativos Aislados (Hasta 3 cambios por rol)
              </h2>
              <p className="text-xs text-slate-500">
                Por defecto ambos roles son el dueño. Pedidos/Armado no accede a caja; Sucursal/Caja entrega con código y PIN y no ve los productos. Al 4to cambio se requiere soporte.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Rol 1: Pedidos / Armado */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-900">
                    1 · Encargado de Pedidos (Armado)
                  </span>
                  <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                    {cambiosArmadoRestantes} cambios restantes
                  </span>
                </div>

                <input
                  type="text"
                  value={rolArmado.nombre}
                  onChange={(e) => setRolArmado({ ...rolArmado, nombre: e.target.value })}
                  placeholder="Nombre del encargado"
                  className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-slate-800 outline-none"
                />
                <input
                  type="email"
                  value={rolArmado.email}
                  disabled={cambiosArmadoUsados >= MAX_CAMBIOS_ROL}
                  onChange={(e) => setRolArmado({ ...rolArmado, email: e.target.value })}
                  placeholder="email.armado@comercio.com"
                  className="w-full bg-white disabled:bg-slate-100 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-slate-800 outline-none"
                />

                <div className="flex items-center justify-between pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rolArmado.activo}
                      onChange={(e) => setRolArmado({ ...rolArmado, activo: e.target.checked })}
                      className="w-4 h-4 rounded cursor-pointer"
                    />
                    Rol activo
                  </label>
                  <button
                    type="button"
                    onClick={() => copiarEnlaceRol('armado', urlArmado)}
                    className="text-[11px] font-black text-slate-700 hover:text-slate-950 bg-white border border-slate-200 px-3 py-1.5 rounded-xl cursor-pointer"
                  >
                    {copiadoRol === 'armado' ? 'Copiado ✓' : 'Copiar link Armado'}
                  </button>
                </div>
              </div>

              {/* Rol 2: Sucursal / Entrega Ciega */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-900">
                    2 · Encargado de Sucursal (Caja / Retiro)
                  </span>
                  <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-800">
                    {cambiosSucursalRestantes} cambios restantes
                  </span>
                </div>

                <input
                  type="text"
                  value={rolSucursal.nombre}
                  onChange={(e) => setRolSucursal({ ...rolSucursal, nombre: e.target.value })}
                  placeholder="Nombre del cajero / mostrador"
                  className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-slate-800 outline-none"
                />
                <input
                  type="email"
                  value={rolSucursal.email}
                  disabled={cambiosSucursalUsados >= MAX_CAMBIOS_ROL}
                  onChange={(e) => setRolSucursal({ ...rolSucursal, email: e.target.value })}
                  placeholder="email.sucursal@comercio.com"
                  className="w-full bg-white disabled:bg-slate-100 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-slate-800 outline-none"
                />

                <div className="flex items-center justify-between pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rolSucursal.activo}
                      onChange={(e) =>
                        setRolSucursal({ ...rolSucursal, activo: e.target.checked })
                      }
                      className="w-4 h-4 rounded cursor-pointer"
                    />
                    Rol activo
                  </label>
                  <button
                    type="button"
                    onClick={() => copiarEnlaceRol('sucursal', urlSucursal)}
                    className="text-[11px] font-black text-slate-700 hover:text-slate-950 bg-white border border-slate-200 px-3 py-1.5 rounded-xl cursor-pointer"
                  >
                    {copiadoRol === 'sucursal' ? 'Copiado ✓' : 'Copiar link Sucursal'}
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Tema Visual, Logo Cuadrado, Ofertas Relámpago, Cobros e Importación Excel */}
          <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-xs space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-base font-black text-slate-900">
                Identidad Visual, Ofertas y Cobros
              </h2>

              <button
                type="button"
                onClick={() => setModalExcelOpen(true)}
                className={`px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider shadow cursor-pointer self-start sm:self-auto ${tema.botonPrimario}`}
              >
                📊 Importar / Actualizar Precios (Excel)
              </button>
            </div>

            {/* Logo cuadrado del comercio */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-20 h-20 aspect-square rounded-2xl border-2 border-slate-200 bg-white overflow-hidden flex items-center justify-center shrink-0 shadow-xs">
                  <img
                    src={logoComercio || '/StoreGladius.png'}
                    alt={`Logo de ${nombreComercioAuth}`}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      e.currentTarget.src = '/StoreGladius.png';
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <div className="text-xs font-black text-slate-900">
                    Logo cuadrado del comercio (1:1)
                  </div>
                  <p className="text-[11px] text-slate-500 max-w-md">
                    Se recorta y centra automáticamente en formato cuadrado (512×512 px) para verse nítido en el encabezado, catálogo público y folleto QR.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <label className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-black text-slate-700 cursor-pointer">
                  Subir logo 1:1
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleLogoArchivoChange}
                    className="hidden"
                  />
                </label>

                {logoComercio && (
                  <button
                    type="button"
                    onClick={() => setLogoComercio('')}
                    className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 cursor-pointer"
                  >
                    Usar Gladiador
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                Color de tema de la tienda
              </span>
              <div className="flex flex-wrap gap-2">
                {LISTA_TEMAS_COMERCIO.map((opcion) => {
                  const activa = tema.id === opcion.id;
                  return (
                    <button
                      key={opcion.id}
                      type="button"
                      onClick={() => handleSeleccionarTema(opcion.id)}
                      className={`inline-flex items-center gap-2 px-3 py-2 rounded-2xl text-xs font-black border transition cursor-pointer ${
                        activa
                          ? `bg-slate-900 text-white border-slate-900 ring-2 ${opcion.anilloActivo}`
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full ${opcion.swatchClass}`} />
                      <span>{opcion.nombre}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-black text-slate-900">
                  Tema oscuro para el catálogo público
                </div>
                <p className="text-[11px] text-slate-500">
                  Se guarda en Firebase para que tus clientes vean el catálogo en modo oscuro.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-black text-slate-800 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={modoOscuroComercio}
                  onChange={(e) => handleToggleModoOscuroComercio(e.target.checked)}
                  className="w-4 h-4 rounded cursor-pointer"
                />
                <span>{modoOscuroComercio ? 'Activado' : 'Desactivado'}</span>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-bold text-slate-600">
              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Duración por defecto Oferta Relámpago (HH:MM)
                </label>
                <input
                  type="text"
                  value={duracionRelampagoHHMM}
                  onChange={(e) => setDuracionRelampagoHHMM(e.target.value)}
                  placeholder="01:00"
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm font-mono text-slate-800 outline-none"
                />
              </div>

              <div>
                <label className="block uppercase tracking-wider mb-1.5 text-[10px] text-slate-500">
                  Alias / CBU para transferencias
                </label>
                <input
                  type="text"
                  value={aliasTransferencia}
                  onChange={(e) => setAliasTransferencia(e.target.value)}
                  placeholder="Ej: valhalla.comercio.mp"
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-800 font-normal outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-5 pt-1 text-xs font-bold text-slate-700">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={habilitarRetiroSucursal}
                  onChange={(e) => setHabilitarRetiroSucursal(e.target.checked)}
                  className="w-4 h-4 rounded cursor-pointer"
                />
                Habilitar retiro en sucursal (caja sellada + PIN)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={habilitarEnvioWhatsapp}
                  onChange={(e) => setHabilitarEnvioWhatsapp(e.target.checked)}
                  className="w-4 h-4 rounded cursor-pointer"
                />
                Habilitar envío a domicilio por WhatsApp
              </label>
            </div>
          </section>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={guardando}
              className={`px-6 py-3.5 rounded-2xl text-xs sm:text-sm font-black uppercase tracking-wider shadow-lg transition active:scale-95 cursor-pointer disabled:opacity-60 ${tema.botonPrimario}`}
            >
              {guardando ? 'Guardando...' : 'Guardar configuración'}
            </button>
          </div>
        </form>
      )}

      <ImportarExcelModal
        isOpen={modalExcelOpen}
        onClose={() => setModalExcelOpen(false)}
        storeId={storeId}
        colorTema={colorTema}
        tema={tema}
        onImportacionCompletada={({ actualizadosCount, creadosCount, categoriasCreadasCount = 0 }) => {
          setErrorEstado('');
          setMensajeEstado(
            `Lista importada: ${categoriasCreadasCount} categorías nuevas, ${actualizadosCount} precios actualizados y ${creadosCount} productos nuevos.`
          );
        }}
      />
    </div>
  );
}
