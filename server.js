const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
const cron = require('node-cron');

const app = express();
const PORT = process.env.PORT || 10000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Manejadores globales para evitar cierres inesperados en Render
process.on('uncaughtException', (err) => {
    console.error('🔴 Error no capturado:', err);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('🔴 Promesa rechazada no manejada:', reason);
});

// ==========================================
// CONEXIÓN A MONGODB
// ==========================================
const MONGO_URI = process.env.MONGO_URI || 'mongodb+srv://tu_usuario:tu_password@cluster.mongodb.net/control_asistencias?retryWrites=true&w=majority';

mongoose.connect(MONGO_URI)
.then(() => console.log("🟢 Conectado exitosamente a MongoDB"))
.catch(err => console.error("🔴 Error conectando a MongoDB:", err));

// ==========================================
// MODELOS DE MONGOOSE
// ==========================================

const pendienteSchema = new mongoose.Schema({
    folio: { type: String, required: true, unique: true },
    tipo: { type: String, required: true },
    incidente: { type: String, required: true },
    turnado: { type: String, default: '' },
    vencimiento: { type: String, default: '' },
    horaReunion: { type: String, default: '' },
    observaciones: { type: String, default: '' },
    prioridad: { type: String, default: 'Media' },
    finalizado: { type: Boolean, default: false },
    fechaFinalizacion: { type: Date, default: null },
    fecha: { type: String, default: () => new Date().toISOString().split('T')[0] },
    notasLista: [{
        texto: String,
        responsable: String,
        prioridad: String,
        completado: { type: Boolean, default: false }
    }]
});
const Pendiente = mongoose.model('Pendiente', pendienteSchema);

const asistenciaSchema = new mongoose.Schema({
    personal: String,
    fecha: String,
    estatus: String,
    motivo: { type: String, default: '' }
});
const Asistencia = mongoose.model('Asistencia', asistenciaSchema);

const vacacionesSchema = new mongoose.Schema({
    personal: String,
    periodoAnual: Number,
    tipoPeriodo: Number,
    diasTomados: Number,
    fechasSolicitadas: [{
        inicio: String,
        dias: Number,
        fechas: [String]
    }]
});
const Vacaciones = mongoose.model('Vacaciones', vacacionesSchema);

const areaSchema = new mongoose.Schema({
    nombre: { type: String, unique: true }
});
const Area = mongoose.model('Area', areaSchema);

const notaLibreSchema = new mongoose.Schema({
    titulo: { type: String, required: true },
    fecha: { type: String, required: true },
    area: { type: String, default: 'General' },
    notasLista: [{
        texto: String,
        responsable: String,
        prioridad: String,
        completado: { type: Boolean, default: false }
    }]
});
const NotaLibre = mongoose.model('NotaLibre', notaLibreSchema);

// ==========================================
// RUTAS API: PENDIENTES / AGENDA / ACTIVIDADES
// ==========================================

app.get('/api/pendientes', async (req, res) => {
    try {
        const items = await Pendiente.find();
        res.json(items);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/pendientes', async (req, res) => {
    try {
        const { tipo, incidente, turnado, vencimiento, horaReunion, observaciones, prioridad } = req.body;
        
        const prefijo = tipo === 'Reunión' ? 'REU' : 'ACT';
        const ultimo = await Pendiente.findOne({ tipo: tipo === 'Reunión' ? 'Reunión' : { $ne: 'Reunión' } }).sort({ _id: -1 });
        
        let siguienteNum = 1;
        if (ultimo && ultimo.folio) {
            const partes = ultimo.folio.split('-');
            if (partes.length === 2) {
                const num = parseInt(partes[1], 10);
                if (!isNaN(num)) siguienteNum = num + 1;
            }
        }
        const folioGenerado = `${prefijo}-${String(siguienteNum).padStart(3, '0')}`;

        const nuevoPendiente = new Pendiente({
            folio: folioGenerado,
            tipo: tipo === 'Reunión' ? 'Reunión' : 'Actividad',
            incidente,
            turnado: turnado || '',
            vencimiento: vencimiento || '',
            horaReunion: horaReunion || '',
            observaciones: observaciones || '',
            prioridad: prioridad || 'Media',
            finalizado: false
        });

        await nuevoPendiente.save();
        res.json(nuevoPendiente);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.put('/api/pendientes/:folio', async (req, res) => {
    try {
        const { tipo, incidente, turnado, vencimiento, horaReunion, observaciones, prioridad, notasLista } = req.body;
        const updateData = {
            tipo,
            incidente,
            turnado,
            vencimiento: vencimiento || '',
            horaReunion: horaReunion || '',
            observaciones,
            prioridad
        };
        if (notasLista) updateData.notasLista = notasLista;

        const actualizado = await Pendiente.findOneAndUpdate(
            { folio: req.params.folio },
            updateData,
            { new: true }
        );
        res.json(actualizado);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.patch('/api/pendientes/:folio', async (req, res) => {
    try {
        const { finalizado } = req.body;
        const updateData = { finalizado };

        if (finalizado) {
            updateData.fechaFinalizacion = new Date();
        } else {
            updateData.fechaFinalizacion = null;
        }

        const actualizado = await Pendiente.findOneAndUpdate(
            { folio: req.params.folio },
            updateData,
            { new: true }
        );
        res.json(actualizado);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.put('/api/pendientes/:folio/notas', async (req, res) => {
    try {
        const { notasLista } = req.body;
        const actualizado = await Pendiente.findOneAndUpdate(
            { folio: req.params.folio },
            { notasLista },
            { new: true }
        );
        res.json(actualizado);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.delete('/api/pendientes/:folio', async (req, res) => {
    try {
        await Pendiente.findOneAndDelete({ folio: req.params.folio });
        res.json({ exito: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.delete('/api/pendientes/vaciar-finalizados/:tipo', async (req, res) => {
    try {
        const tipoReq = req.params.tipo;
        await Pendiente.deleteMany({ tipo: tipoReq, finalizado: true });
        res.json({ exito: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ==========================================
// RUTAS API: ASISTENCIAS
// ==========================================

app.get('/api/asistencias', async (req, res) => {
    try {
        const registros = await Asistencia.find();
        res.json(registros);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/asistencias', async (req, res) => {
    try {
        const { personal, fecha, estatus, motivo } = req.body;
        let reg = await Asistencia.findOne({ personal, fecha });
        if (reg) {
            reg.estatus = estatus;
            reg.motivo = motivo !== undefined ? motivo : reg.motivo;
            await reg.save();
        } else {
            reg = new Asistencia({ personal, fecha, estatus, motivo: motivo || '' });
            await reg.save();
        }
        res.json(reg);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ==========================================
// RUTAS API: VACACIONES
// ==========================================

app.get('/api/vacaciones', async (req, res) => {
    try {
        const vacs = await Vacaciones.find();
        res.json(vacs);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/vacaciones', async (req, res) => {
    try {
        const { personal, periodoAnual, tipoPeriodo, diasSolicitados, fechaInicio } = req.body;
        
        let fechaObj = new Date(fechaInicio + 'T00:00:00');
        let fechasArray = [];
        let diasAgregados = 0;

        while (diasAgregados < diasSolicitados) {
            let diaSemana = fechaObj.getDay();
            if (diaSemana !== 0 && diaSemana !== 6) {
                fechasArray.push(fechaObj.toISOString().split('T')[0]);
                diasAgregados++;
            }
            fechaObj.setDate(fechaObj.getDate() + 1);
        }

        let registroVac = await Vacaciones.findOne({ personal, periodoAnual, tipoPeriodo });
        if (!registroVac) {
            registroVac = new Vacaciones({
                personal,
                periodoAnual,
                tipoPeriodo,
                diasTomados: 0,
                fechasSolicitadas: []
            });
        }

        const totalActual = registroVac.diasTomados + diasSolicitados;
        if (totalActual > 10) {
            return res.status(400).json({ error: `El periodo ${tipoPeriodo} excede el límite de 10 días.` });
        }

        registroVac.diasTomados = totalActual;
        registroVac.fechasSolicitadas.push({
            inicio: fechaInicio,
            dias: diasSolicitados,
            fechas: fechasArray
        });

        await registroVac.save();

        for (const fStr of fechasArray) {
            let asistReg = await Asistencia.findOne({ personal, fecha: fStr });
            if (asistReg) {
                asistReg.estatus = 'Vacaciones';
                await asistReg.save();
            } else {
                await new Asistencia({ personal, fecha: fStr, estatus: 'Vacaciones' }).save();
            }
        }

        res.json(registroVac);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.delete('/api/vacaciones/:id', async (req, res) => {
    try {
        await Vacaciones.findByIdAndDelete(req.params.id);
        res.json({ exito: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ==========================================
// RUTAS API: ÁREAS Y NOTAS LIBRES
// ==========================================

app.get('/api/areas', async (req, res) => {
    try {
        const areas = await Area.find();
        res.json(areas.map(a => a.nombre));
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/areas', async (req, res) => {
    try {
        const { nombre } = req.body;
        const existe = await Area.findOne({ nombre });
        if (!existe) {
            await new Area({ nombre }).save();
        }
        const areas = await Area.find();
        res.json({ areas: areas.map(a => a.nombre) });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.get('/api/notas-libres', async (req, res) => {
    try {
        const notas = await NotaLibre.find();
        res.json(notas);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.get('/api/notas-libres/:id', async (req, res) => {
    try {
        const nota = await NotaLibre.findById(req.params.id);
        res.json(nota);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/notas-libres', async (req, res) => {
    try {
        const { titulo, fecha, area, notasLista } = req.body;
        const nuevaNota = new NotaLibre({ titulo, fecha, area, notasLista });
        await nuevaNota.save();
        res.json(nuevaNota);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.put('/api/notas-libres/:id', async (req, res) => {
    try {
        const { titulo, fecha, area, notasLista } = req.body;
        const actualizada = await NotaLibre.findByIdAndUpdate(
            req.params.id,
            { titulo, fecha, area, notasLista },
            { new: true }
        );
        res.json(actualizada);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.patch('/api/notas-libres/:id/punto/:index', async (req, res) => {
    try {
        const { completado } = req.body;
        const nota = await NotaLibre.findById(req.params.id);
        if (nota && nota.notasLista && nota.notasLista[req.params.index]) {
            nota.notasLista[req.params.index].completado = completado;
            await nota.save();
            return res.json(nota);
        }
        res.status(404).json({ error: "Punto no encontrado" });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.delete('/api/notas-libres/:id', async (req, res) => {
    try {
        await NotaLibre.findByIdAndDelete(req.params.id);
        res.json({ exito: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ==========================================
// TELEGRAM: ENVÍO AUTOMÁTICO, MANUAL Y BOT INTERACTIVO
// ==========================================

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "8693041611:AAEQOOZFCDYLEALj3UY4Sh6xpunztRWt54A";
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || "7091534524";
const TELEGRAM_API_URL = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}`;

const PERSONAL_BOT = [
    "Titular", "Israel", "Nohemi", "Joel", "Nelson", "Rafael",
    "Itzel", "Ricardo", "Javier", "Christian", "Rosa Angeles",
    "Martin", "Emanuel", "Roberto", "Raul"
];

function formatearFechaConDia(fechaStr) {
    if (!fechaStr) return 'Sin fecha';
    const partes = fechaStr.split('-');
    if (partes.length === 3) {
        const fechaObj = new Date(parseInt(partes[0], 10), parseInt(partes[1], 10) - 1, parseInt(partes[2], 10));
        const diaSemana = fechaObj.toLocaleDateString('es-ES', { weekday: 'long' });
        return `${diaSemana} ${fechaStr}`;
    }
    return fechaStr;
}

async function enviarMensajeTelegram(chatId, texto, parseMode = undefined) {
    const body = { chat_id: chatId, text: texto };
    if (parseMode) body.parse_mode = parseMode;

    const response = await fetch(`${TELEGRAM_API_URL}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    return response.json();
}

async function construirReporteAgendaMarkdown() {
    const pendientes = await Pendiente.find({ finalizado: false });
    const reunionesActivas = pendientes.filter(p => p.tipo === 'Reunión');
    const actividadesAlta = pendientes.filter(p => p.tipo !== 'Reunión' && p.prioridad === 'Alta');

    let mensaje = `🔔 *Agenda ejecutiva de actividades*\n\n`;

    mensaje += `📅 *Reuniones Activas (${reunionesActivas.length}):*\n`;
    if (reunionesActivas.length > 0) {
        reunionesActivas.forEach(r => {
            const fechaFormateada = formatearFechaConDia(r.vencimiento);
            const horaInfo = r.horaReunion ? ` a las *${r.horaReunion}*` : '';
            mensaje += `• [${r.folio}] ${r.incidente} (${fechaFormateada}${horaInfo})\n\n`;
        });
    } else {
        mensaje += `• Ninguna\n\n`;
    }

    mensaje += `🚨 *Actividades de Prioridad Alta (${actividadesAlta.length}):*\n`;
    if (actividadesAlta.length > 0) {
        actividadesAlta.forEach(a => {
            mensaje += `• [${a.folio}] ${a.incidente} - Asignado a: *${a.turnado || 'General'}*\n\n`;
        });
    } else {
        mensaje += `• Ninguna\n\n`;
    }

    return mensaje.trim();
}

async function construirListaPendientesDetallada() {
    const pendientes = await Pendiente.find({ finalizado: false });

    const reuniones = pendientes.filter(p => p.tipo === 'Reunión');
    const actividades = pendientes.filter(p => p.tipo !== 'Reunión');

    if (reuniones.length === 0 && actividades.length === 0) {
        return `✅ No tienes pendientes ni reuniones activas en este momento.`;
    }

    let mensaje = `📋 Pendientes Activos (Agenda y Actividades)\n\n`;

    mensaje += `📅 Agenda / Reuniones (${reuniones.length}):\n`;
    if (reuniones.length > 0) {
        reuniones.forEach(reu => {
            const fechaTexto = reu.vencimiento ? formatearFechaConDia(reu.vencimiento) : 'Sin fecha';
            const horaTexto = reu.horaReunion ? ` a las ${reu.horaReunion}` : '';
            mensaje += `• [${reu.folio}] ${reu.incidente} (${fechaTexto}${horaTexto})\n\n`;
        });
    } else {
        mensaje += `• Ninguna\n\n`;
    }

    mensaje += `⚡ Actividades (${actividades.length}):\n`;
    if (actividades.length > 0) {
        actividades.forEach(act => {
            const prio = act.prioridad || 'Media';
            const asignado = act.turnado || 'Sin asignar';
            mensaje += `• [${act.folio}] (${prio}) ${act.incidente} — Asignado a: ${asignado}\n\n`;
        });
    } else {
        mensaje += `• Ninguna\n\n`;
    }

    return mensaje.trim();
}

async function crearRegistroDesdeTelegram(textoOriginal) {
    let limpio = textoOriginal.trim();

    const esReunion = /\b(reunion|reunión|junta)\b/i.test(limpio);
    const tipo = esReunion ? 'Reunión' : 'Actividad';

    limpio = limpio
        .replace(/^(?:por\s+favor\s+)?(?:ag[eé]ndame|agenda|agrega|crea|anota|registra|pon)\s+(?:esta\s+|una\s+|la\s+|un\s+|el\s+)?(?:actividad|reuni[oó]n|junta|pendiente|tema)?\s*:?\s*/i, '')
        .trim();

    if (!limpio) {
        return (
            "⚠️ Indica el tema, prioridad y responsable. Ejemplos:\n" +
            "• Agendame actividad: Revisar servidores, prioridad alta, Raul\n" +
            "• Agendame reunion: Junta UTIC, 2026-12-18, 10:30"
        );
    }

    let prioridad = 'Media';
    let turnado = '';
    let vencimiento = '';
    let horaReunion = '';
    let tema = '';

    if (limpio.includes(',') || limpio.includes('/')) {
        const separador = limpio.includes('/') ? '/' : ',';
        const partes = limpio.split(separador).map(p => p.trim()).filter(Boolean);

        tema = partes.shift() || '';

        for (const parte of partes) {
            const pNorm = parte.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

            const matchPrio = pNorm.match(/^(?:prioridad\s*)?(alta|media|baja)$/);
            if (matchPrio) {
                const val = matchPrio[1];
                prioridad = val.charAt(0).toUpperCase() + val.slice(1);
                continue;
            }

            const matchFecha = parte.match(/^(\d{4}-\d{2}-\d{2})$/);
            if (matchFecha) {
                vencimiento = matchFecha[1];
                continue;
            }

            const matchHora = parte.match(/^(?:a\s+las\s+)?(\d{1,2}:\d{2})$/i);
            if (matchHora) {
                horaReunion = matchHora[1].padStart(5, '0');
                continue;
            }

            const personaEncontrada = PERSONAL_BOT.find(persona => {
                const perNorm = persona.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                return pNorm === perNorm ||
                    pNorm === `a ${perNorm}` ||
                    pNorm === `para ${perNorm}` ||
                    pNorm === `turnado a ${perNorm}` ||
                    pNorm === `asignado a ${perNorm}`;
            });

            if (personaEncontrada) {
                turnado = personaEncontrada;
                continue;
            }

            tema += `, ${parte}`;
        }
    } else {
        let trabajo = limpio;

        const matchPrioridad = trabajo.match(/(?:\bprioridad\s+|\()(alta|media|baja)\)?\b/i);
        if (matchPrioridad) {
            const p = matchPrioridad[1].toLowerCase();
            prioridad = p.charAt(0).toUpperCase() + p.slice(1);
            trabajo = trabajo.replace(matchPrioridad[0], ' ').trim();
        }

        const matchFechaIso = trabajo.match(/\b(\d{4}-\d{2}-\d{2})\b/);
        if (matchFechaIso) {
            vencimiento = matchFechaIso[1];
            trabajo = trabajo.replace(matchFechaIso[0], ' ').trim();
        }

        const matchHora = trabajo.match(/\b(?:a\s+las\s+)?(\d{1,2}:\d{2})\b/i);
        if (matchHora) {
            horaReunion = matchHora[1].padStart(5, '0');
            trabajo = trabajo.replace(matchHora[0], ' ').trim();
        }

        for (const persona of PERSONAL_BOT) {
            const regexConPreposicion = new RegExp(`\\b(?:turnado\\s+a|asignado\\s+a|para|a)\\s+${persona}\\b`, 'i');
            const regexSuelto = new RegExp(`\\b${persona}\\b`, 'i');

            if (regexConPreposicion.test(trabajo)) {
                turnado = persona;
                trabajo = trabajo.replace(regexConPreposicion, ' ').trim();
                break;
            } else if (regexSuelto.test(trabajo)) {
                turnado = persona;
                trabajo = trabajo.replace(regexSuelto, ' ').trim();
                break;
            }
        }

        tema = trabajo
            .replace(/\s+(?:para\s+el|el\s+d[ií]a|con\s+prioridad|turnado|asignado)\s*$/i, '')
            .replace(/\s{2,}/g, ' ')
            .trim();
    }

    if (!tema) {
        return "⚠️ Falta el tema o descripción de la actividad.";
    }

    const prefijo = tipo === 'Reunión' ? 'REU' : 'ACT';
    const ultimo = await Pendiente.findOne({ tipo: tipo === 'Reunión' ? 'Reunión' : { $ne: 'Reunión' } }).sort({ _id: -1 });

    let siguienteNum = 1;
    if (ultimo && ultimo.folio) {
        const partes = ultimo.folio.split('-');
        if (partes.length === 2) {
            const num = parseInt(partes[1], 10);
            if (!isNaN(num)) siguienteNum = num + 1;
        }
    }
    const folioGenerado = `${prefijo}-${String(siguienteNum).padStart(3, '0')}`;

    const nuevoRegistro = new Pendiente({
        folio: folioGenerado,
        tipo,
        incidente: tema,
        turnado: tipo === 'Reunión' ? '' : turnado,
        vencimiento,
        horaReunion,
        observaciones: 'Creado desde Telegram',
        prioridad,
        finalizado: false
    });

    await nuevoRegistro.save();

    let respuesta = `✅ ${tipo} registrada con éxito\n\n`;
    respuesta += `• Folio: ${nuevoRegistro.folio}\n`;
    respuesta += `• Tema: ${nuevoRegistro.incidente}\n`;
    respuesta += `• Prioridad: ${nuevoRegistro.prioridad}\n`;
    if (nuevoRegistro.turnado) respuesta += `• Asignado a: ${nuevoRegistro.turnado}\n`;
    if (nuevoRegistro.vencimiento) respuesta += `• Fecha: ${formatearFechaConDia(nuevoRegistro.vencimiento)}\n`;
    if (nuevoRegistro.horaReunion) respuesta += `• Hora: ${nuevoRegistro.horaReunion}`;

    return respuesta.trim();
}

async function actualizarRegistroDesdeTelegram(textoOriginal) {
    const matchFolio = textoOriginal.match(/\b((?:ACT|REU)-\d+)\b/i);
    if (!matchFolio) {
        return "⚠️ Indica el folio a modificar. Ejemplo:\nActualizar ACT-018 prioridad alta a Raul";
    }

    const folio = matchFolio[1].toUpperCase();
    const registro = await Pendiente.findOne({ folio });

    if (!registro) {
        return `⚠️ No encontré ningún registro con el folio ${folio}.`;
    }

    const matchPrioridad = textoOriginal.match(/\b(?:prioridad\s+)?(alta|media|baja)\b/i);
    if (matchPrioridad) {
        const p = matchPrioridad[1].toLowerCase();
        registro.prioridad = p.charAt(0).toUpperCase() + p.slice(1);
    }

    const matchFecha = textoOriginal.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (matchFecha) {
        registro.vencimiento = matchFecha[1];
    }

    const matchHora = textoOriginal.match(/\b(\d{1,2}:\d{2})\b/);
    if (matchHora) {
        registro.horaReunion = matchHora[1].padStart(5, '0');
    }

    for (const persona of PERSONAL_BOT) {
        const regexPersona = new RegExp(`\\b${persona}\\b`, 'i');
        if (regexPersona.test(textoOriginal)) {
            registro.turnado = persona;
            break;
        }
    }

    await registro.save();

    return (
        `✏️ Registro ${folio} actualizado:\n\n` +
        `• Tema: ${registro.incidente}\n` +
        `• Prioridad: ${registro.prioridad}\n` +
        `• Asignado a: ${registro.turnado || 'Sin asignar'}` +
        (registro.vencimiento ? `\n• Fecha: ${formatearFechaConDia(registro.vencimiento)}` : '') +
        (registro.horaReunion ? `\n• Hora: ${registro.horaReunion}` : '')
    );
}

async function procesarMensajeTelegram(msg) {
    if (!msg || !msg.text || !msg.chat) return;

    const chatId = String(msg.chat.id);
    if (chatId !== String(TELEGRAM_CHAT_ID)) {
        console.warn(`⚠️ Mensaje ignorado de chat no autorizado: ${chatId}`);
        return;
    }

    const texto = msg.text.trim();
    const textoNorm = texto
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[¿?¡!]/g, '')
        .trim();

    try {
        if (/^(actualizar|editar|asignar|cambiar|modificar)\b/.test(textoNorm)) {
            const respAct = await actualizarRegistroDesdeTelegram(texto);
            await enviarMensajeTelegram(chatId, respAct);
            return;
        }

        if (/^(agendame|agenda|agrega|crea|anota|registra|pon)\b/.test(textoNorm)) {
            const confirmacion = await crearRegistroDesdeTelegram(texto);
            await enviarMensajeTelegram(chatId, confirmacion);
            return;
        }

        if (
            textoNorm === '/pendientes' ||
            textoNorm === '/actividades' ||
            /pendientes/.test(textoNorm) ||
            /que actividades/.test(textoNorm) ||
            /actividades hay/.test(textoNorm)
        ) {
            const lista = await construirListaPendientesDetallada();
            await enviarMensajeTelegram(chatId, lista);
            return;
        }

        if (
            textoNorm === '/agenda' ||
            textoNorm === '/resumen' ||
            textoNorm === '/alta' ||
            /reunion/.test(textoNorm) ||
            /agenda/.test(textoNorm) ||
            /prioridad alta/.test(textoNorm)
        ) {
            const reporte = await construirReporteAgendaMarkdown();
            await enviarMensajeTelegram(chatId, reporte, 'Markdown');
            return;
        }

        await enviarMensajeTelegram(
            chatId,
            `🤖 Comandos disponibles:\n\n` +
            `• Consultar pendientes: "¿Qué pendientes hay?" o "/pendientes"\n` +
            `• Consultar agenda: "¿Qué reuniones tengo?" o "/agenda"\n` +
            `• Agendar con detalles: "Agendame actividad: Revisar firewall, prioridad alta, Raul"\n` +
            `• Agendar reunión: "Agendame reunion: Junta UTIC, 2026-12-18, 10:30, Raul"\n` +
            `• Modificar folio: "Actualizar ACT-018 prioridad alta a Raul"`
        );
    } catch (err) {
        console.error("🔴 Error procesando mensaje de Telegram:", err);
        await enviarMensajeTelegram(chatId, "❌ Ocurrió un error al consultar o guardar en la base de datos.");
    }
}

let offsetTelegram = 0;
let pollingActivo = false;

async function iniciarPollingTelegram() {
    if (pollingActivo) return;
    pollingActivo = true;
    console.log("🤖 Bot interactivo de Telegram escuchando mensajes...");

    while (true) {
        try {
            const url = `${TELEGRAM_API_URL}/getUpdates?offset=${offsetTelegram}&timeout=25`;
            const response = await fetch(url);
            const data = await response.json();

            if (data.ok && Array.isArray(data.result)) {
                for (const update of data.result) {
                    offsetTelegram = update.update_id + 1;
                    if (update.message) {
                        await procesarMensajeTelegram(update.message);
                    }
                }
            }
        } catch (err) {
            console.error("🔴 Error en polling de Telegram:", err.message);
            await new Promise(resolve => setTimeout(resolve, 5000));
        }
    }
}

async function enviarNotificacionTelegramAutomatica() {
    try {
        const mensaje = await construirReporteAgendaMarkdown();
        const data = await enviarMensajeTelegram(TELEGRAM_CHAT_ID, mensaje, 'Markdown');

        if (data.ok) {
            console.log("✅ Notificación automática de Telegram enviada con éxito.");
        } else {
            console.error("🔴 Error al enviar mensaje por Telegram:", data);
        }
    } catch (e) {
        console.error("🔴 Error ejecutando la notificación automática:", e);
    }
}

app.post('/api/forzar-telegram', async (req, res) => {
    try {
        await enviarNotificacionTelegramAutomatica();
        res.json({ exito: true, mensaje: "Envío de Telegram ejecutado manualmente." });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// Programar tarea con node-cron: De lunes a viernes (1-5) en el minuto 0 de cada hora
cron.schedule('0 * * * 1-5', () => {
    console.log("⏰ Ejecutando tarea programada: Notificación de Telegram (Lunes a Viernes)");
    enviarNotificacionTelegramAutomatica();
});

// ==========================================
// RUTA COMODÍN Y ARRANQUE
// ==========================================

app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`);
    iniciarPollingTelegram();
});