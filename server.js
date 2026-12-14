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

const INDICE_A_PERSONA = {};
const PERSONA_A_INDICE = {};
PERSONAL_BOT.forEach((persona, idx) => {
    INDICE_A_PERSONA[idx] = persona;
    PERSONA_A_INDICE[persona] = idx;
});

// Borradores en memoria antes de guardar definitivamente en MongoDB al presionar "Listo / Guardar"
const borradoresPendientesPorChat = new Map();
// Estados temporales guiados por chatId
const esperandoTemaPorChat = new Map();
const esperandoFechaHoraPorChat = new Map();
const esperandoAsuntoPorChat = new Map();

function limpiarEstadosDeChat(chatId) {
    borradoresPendientesPorChat.delete(chatId);
    esperandoTemaPorChat.delete(chatId);
    esperandoFechaHoraPorChat.delete(chatId);
    esperandoAsuntoPorChat.delete(chatId);
}

function obtenerHoyMexicoIso() {
    const mx = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Mexico_City' }));
    return `${mx.getFullYear()}-${String(mx.getMonth() + 1).padStart(2, '0')}-${String(mx.getDate()).padStart(2, '0')}`;
}

function extraerFechaYHoraDeTexto(texto) {
    let vencimiento = '';
    let horaReunion = '';
    let restante = texto;

    const matchFechaIso = restante.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (matchFechaIso) {
        vencimiento = matchFechaIso[1];
        restante = restante.replace(matchFechaIso[0], ' ').trim();
    }

    if (!vencimiento) {
        const matchFechaLat = restante.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\b/);
        if (matchFechaLat) {
            const dd = String(parseInt(matchFechaLat[1], 10)).padStart(2, '0');
            const mm = String(parseInt(matchFechaLat[2], 10)).padStart(2, '0');
            const yyyy = matchFechaLat[3];
            vencimiento = `${yyyy}-${mm}-${dd}`;
            restante = restante.replace(matchFechaLat[0], ' ').trim();
        }
    }

    const norm = restante.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!vencimiento && /\bmanana\b/.test(norm)) {
        const mx = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Mexico_City' }));
        mx.setDate(mx.getDate() + 1);
        vencimiento = `${mx.getFullYear()}-${String(mx.getMonth() + 1).padStart(2, '0')}-${String(mx.getDate()).padStart(2, '0')}`;
        restante = restante.replace(/\bma[ñn]ana(?:\s+\d{1,2})?\b/i, ' ').trim();
    } else if (!vencimiento && /\bhoy\b/.test(norm)) {
        vencimiento = obtenerHoyMexicoIso();
        restante = restante.replace(/\bhoy\b/i, ' ').trim();
    }

    const matchHora = restante.match(/\b(?:a\s+las\s+)?(\d{1,2})(?::(\d{2}))?(?:\s*(?:horas?|hrs?|h))?\b/i);
    if (
        matchHora &&
        (/\ba\s+las\b/i.test(matchHora[0]) ||
         /\b(?:horas?|hrs?|h)\b/i.test(matchHora[0]) ||
         Boolean(matchHora[2]) ||
         /^\s*\d{1,2}(?::\d{2})?\s*$/i.test(restante.trim()))
    ) {
        const hh = String(parseInt(matchHora[1], 10)).padStart(2, '0');
        const min = matchHora[2] ? matchHora[2].padStart(2, '0') : '00';
        horaReunion = `${hh}:${min}`;
        restante = restante.replace(matchHora[0], ' ').trim();
    }

    return { vencimiento, horaReunion, restante };
}

function formatearFechaConDia(fechaStr) {
    if (!fechaStr) return 'Sin fecha';
    try {
        const str = String(fechaStr).split('T')[0];
        const partes = str.split('-');
        if (partes.length === 3) {
            const anio = parseInt(partes[0], 10);
            const mes = parseInt(partes[1], 10) - 1;
            const dia = parseInt(partes[2], 10);
            const fechaObj = new Date(anio, mes, dia);
            if (!isNaN(fechaObj.getTime())) {
                const diaSemana = fechaObj.toLocaleDateString('es-ES', { weekday: 'long' });
                return `${diaSemana} ${str}`;
            }
        }
        return str;
    } catch (_) {
        return String(fechaStr);
    }
}

async function enviarMensajeTelegram(chatId, texto, parseMode = undefined, replyMarkup = undefined) {
    const body = { chat_id: chatId, text: texto };
    if (parseMode) body.parse_mode = parseMode;
    if (replyMarkup) body.reply_markup = replyMarkup;

    const response = await fetch(`${TELEGRAM_API_URL}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    return response.json();
}

async function editarMensajeTelegram(chatId, messageId, texto, replyMarkup = { inline_keyboard: [] }) {
    const response = await fetch(`${TELEGRAM_API_URL}/editMessageText`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            chat_id: chatId,
            message_id: messageId,
            text: texto,
            reply_markup: replyMarkup
        })
    });
    return response.json();
}

async function responderCallback(callbackQueryId, textoToast = 'Listo') {
    await fetch(`${TELEGRAM_API_URL}/answerCallbackQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            callback_query_id: callbackQueryId,
            text: textoToast
        })
    });
}

function formatearFichaPendiente(item, esBorrador = false) {
    const iconoTipo = item.tipo === 'Reunión' ? '📅' : '⚡';
    const fechaTexto = item.vencimiento ? `\n• Fecha: ${formatearFechaConDia(item.vencimiento)}` : '';
    const horaTexto = item.horaReunion ? `\n• Hora: ${item.horaReunion}` : '';
    const etiquetaEstado = esBorrador ? ' (Borrador - no guardado aún)' : '';

    return (
        `${iconoTipo} [${item.folio}] ${item.incidente}${etiquetaEstado}\n` +
        `• Tipo: ${item.tipo}\n` +
        `• Prioridad: ${item.prioridad || 'Media'}\n` +
        `• Asignado a: ${item.turnado || 'Sin asignar'}` +
        `${fechaTexto}${horaTexto}`
    );
}

// Orden: 1. Prioridad, 2. Asignar, 3. Fecha/Hora y Asunto, 4. Finalizar
function construirTecladoAccionesPendiente(item) {
    const filaPrioridad = [
        { text: '🔴 Alta', callback_data: `pr:${item.folio}:Alta` },
        { text: '🟡 Media', callback_data: `pr:${item.folio}:Media` },
        { text: '🟢 Baja', callback_data: `pr:${item.folio}:Baja` }
    ];

    const filaAsignarYAsunto = [
        { text: '👤 Asignar', callback_data: `ma:${item.folio}` },
        { text: '📅 Fecha/Hora', callback_data: `fh:${item.folio}` },
        { text: '📝 Asunto', callback_data: `as:${item.folio}` }
    ];

    const filaFinalizar = [
        { text: '✅ Finalizar', callback_data: `fin:${item.folio}` }
    ];

    return {
        inline_keyboard: [filaPrioridad, filaAsignarYAsunto, filaFinalizar]
    };
}

// Orden para borrador: Tema, Fecha/Hora, Prioridad, Asignar, Asunto, Listo / Guardar, Cancelar
function construirTecladoBorrador(folioTemp) {
    const filas = [
        [
            { text: '🔴 Alta', callback_data: `pr:${folioTemp}:Alta` },
            { text: '🟡 Media', callback_data: `pr:${folioTemp}:Media` },
            { text: '🟢 Baja', callback_data: `pr:${folioTemp}:Baja` }
        ]
    ];

    for (let i = 0; i < PERSONAL_BOT.length; i += 3) {
        filas.push(
            PERSONAL_BOT.slice(i, i + 3).map(persona => ({
                text: persona,
                callback_data: `sa:${folioTemp}:${PERSONA_A_INDICE[persona]}`
            }))
        );
    }

    filas.push([
        { text: '📌 Tema', callback_data: `te:${folioTemp}` },
        { text: '📅 Fecha / Hora', callback_data: `fh:${folioTemp}` }
    ]);
    filas.push([
        { text: '📝 Asunto', callback_data: `as:${folioTemp}` }
    ]);
    filas.push([{ text: '💾 Listo / Guardar', callback_data: `gbo:${folioTemp}` }]);
    filas.push([{ text: '🗑️ Cancelar', callback_data: `cbo:${folioTemp}` }]);

    return { inline_keyboard: filas };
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

async function enviarPendientesConBotones(chatId, soloHoy = false) {
    const hoyIso = obtenerHoyMexicoIso();
    const basePendientes = await Pendiente.find({ finalizado: false });
    const pendientes = soloHoy
        ? basePendientes.filter(p => p.vencimiento === hoyIso)
        : basePendientes;

    const reuniones = pendientes.filter(p => p.tipo === 'Reunión');
    const actividades = pendientes.filter(p => p.tipo !== 'Reunión');

    if (reuniones.length === 0 && actividades.length === 0) {
        await enviarMensajeTelegram(
            chatId,
            soloHoy
                ? `✅ No tienes reuniones ni actividades programadas para hoy (${formatearFechaConDia(hoyIso)}).`
                : `✅ No tienes pendientes ni reuniones activas en este momento.`
        );
        return;
    }

    await enviarMensajeTelegram(
        chatId,
        soloHoy
            ? `📅 Actividades y Reuniones de Hoy (${formatearFechaConDia(hoyIso)}) — ${reuniones.length} Reuniones / ${actividades.length} Actividades:`
            : `📋 Pendientes Activos (${reuniones.length} en Agenda / ${actividades.length} Actividades):`
    );

    const todos = [...reuniones, ...actividades];
    for (const item of todos) {
        try {
            if (!item || !item.folio) continue;
            await enviarMensajeTelegram(
                chatId,
                formatearFichaPendiente(item, false),
                undefined,
                construirTecladoAccionesPendiente(item)
            );
        } catch (errItem) {
            console.error(`🔴 Error enviando pendiente ${item?.folio}:`, errItem);
        }
    }
}

async function obtenerSiguienteFolio(tipo) {
    const prefijo = tipo === 'Reunión' ? 'REU' : 'ACT';
    const ultimo = await Pendiente.findOne({
        tipo: tipo === 'Reunión' ? 'Reunión' : { $ne: 'Reunión' }
    }).sort({ _id: -1 });

    let siguienteNum = 1;
    if (ultimo && ultimo.folio) {
        const partes = ultimo.folio.split('-');
        if (partes.length === 2) {
            const num = parseInt(partes[1], 10);
            if (!isNaN(num)) siguienteNum = num + 1;
        }
    }
    return `${prefijo}-${String(siguienteNum).padStart(3, '0')}`;
}

async function prepararBorradorDesdeTelegram(chatId, textoOriginal) {
    const textoNorm = textoOriginal
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[¿?¡!]/g, '')
        .trim();

    const esReunion = /\b(reunion|junta)\b/.test(textoNorm);
    const tipo = esReunion ? 'Reunión' : 'Actividad';

    const soloComandoSinDetalle = /^(?:por\s+favor\s+)?(?:agendar|agendame|agenda|agrega|crea|anota|registra|pon)(?:\s+(?:esta\s+|una\s+|la\s+|un\s+|el\s+)?(?:actividad|reunion|junta|pendiente|tema))?\s*$/i.test(textoNorm);

    const folioTemp = `BOR-${Date.now().toString().slice(-5)}`;

    if (soloComandoSinDetalle) {
        const borradorVacio = {
            folio: folioTemp,
            tipo,
            incidente: 'Por definir',
            turnado: '',
            vencimiento: '',
            horaReunion: '',
            observaciones: 'Creado desde Telegram',
            prioridad: 'Media',
            finalizado: false
        };

        borradoresPendientesPorChat.set(chatId, borradorVacio);
        esperandoTemaPorChat.set(chatId, { folio: folioTemp, messageId: null });

        await enviarMensajeTelegram(
            chatId,
            `${formatearFichaPendiente(borradorVacio, true)}\n\n` +
            `1️⃣ *Indica el tema* de la ${tipo.toLowerCase()} (luego te pediré *2. fecha y hora*, *3. prioridad*, *4. asignar* y *5. asunto*):`,
            'Markdown',
            construirTecladoBorrador(folioTemp)
        );
        return;
    }

    let limpio = textoOriginal.trim()
        .replace(/^(?:por\s+favor\s+)?(?:agendar|ag[eé]ndame|agenda|agrega|crea|anota|registra|pon)\s+(?:esta\s+|una\s+|la\s+|un\s+|el\s+)?(?:actividad|reuni[oó]n|junta|pendiente|tema)?\s*:?\s*/i, '')
        .trim();

    let prioridad = 'Media';
    let turnado = '';

    const fechaHoraParsed = extraerFechaYHoraDeTexto(limpio);
    const vencimiento = fechaHoraParsed.vencimiento;
    const horaReunion = fechaHoraParsed.horaReunion;
    let trabajo = fechaHoraParsed.restante;

    const matchPrioridad = trabajo.match(/(?:\bprioridad\s+|\()(alta|media|baja)\)?\b/i);
    if (matchPrioridad) {
        const p = matchPrioridad[1].toLowerCase();
        prioridad = p.charAt(0).toUpperCase() + p.slice(1);
        trabajo = trabajo.replace(matchPrioridad[0], ' ').trim();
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

    let tema = trabajo
        .replace(/\b(?:en|el|la|los|las|de|del|a)\b$/i, '')
        .replace(/\s{2,}/g, ' ')
        .trim();

    if (!tema) {
        tema = 'Por definir';
    }

    const borrador = {
        folio: folioTemp,
        tipo,
        incidente: tema,
        turnado: tipo === 'Reunión' ? '' : turnado,
        vencimiento,
        horaReunion,
        observaciones: 'Creado desde Telegram',
        prioridad,
        finalizado: false
    };

    borradoresPendientesPorChat.set(chatId, borrador);

    if (tema === 'Por definir') {
        esperandoTemaPorChat.set(chatId, { folio: folioTemp, messageId: null });
    } else if (!vencimiento && !horaReunion) {
        esperandoFechaHoraPorChat.set(chatId, { folio: folioTemp, messageId: null });
    }

    const siguientePasoTexto =
        tema === 'Por definir'
            ? `1️⃣ *Indica el tema* de la ${tipo.toLowerCase()}:`
            : (!vencimiento && !horaReunion)
                ? `2️⃣ *Indica la fecha y hora* (ej. \`2026-12-15 12:00\` o \`mañana a las 11 horas\`):`
                : `Configura *Prioridad*, *Asignar* y *Asunto* con los botones; luego presiona *Listo / Guardar*:`;

    await enviarMensajeTelegram(
        chatId,
        `${formatearFichaPendiente(borrador, true)}\n\n${siguientePasoTexto}`,
        'Markdown',
        construirTecladoBorrador(folioTemp)
    );
}

async function guardarBorradorEnMongo(chatId, messageId, cbId) {
    const borrador = borradoresPendientesPorChat.get(chatId);
    if (!borrador) {
        await responderCallback(cbId, 'No hay borrador pendiente');
        return;
    }

    const folioFinal = await obtenerSiguienteFolio(borrador.tipo);
    const nuevoRegistro = new Pendiente({
        folio: folioFinal,
        tipo: borrador.tipo,
        incidente: borrador.incidente,
        turnado: borrador.turnado || '',
        vencimiento: borrador.vencimiento || '',
        horaReunion: borrador.horaReunion || '',
        observaciones: borrador.observaciones || 'Creado desde Telegram',
        prioridad: borrador.prioridad || 'Media',
        finalizado: false
    });

    await nuevoRegistro.save();
    limpiarEstadosDeChat(chatId);

    await responderCallback(cbId, `Guardado como ${folioFinal}`);
    await editarMensajeTelegram(
        chatId,
        messageId,
        `✅ Guardado en base de datos:\n\n${formatearFichaPendiente(nuevoRegistro, false)}`,
        construirTecladoAccionesPendiente(nuevoRegistro)
    );
}

async function cancelarBorrador(chatId, messageId, cbId) {
    limpiarEstadosDeChat(chatId);

    await responderCallback(cbId, 'Borrador cancelado');
    await editarMensajeTelegram(
        chatId,
        messageId,
        `🗑️ Borrador descartado. No se guardó en la base de datos.`
    );
}

async function manejarCallbackTelegram(cb) {
    try {
        if (!cb || !cb.message || !cb.message.chat) return;

        const chatId = String(cb.message.chat.id);
        const messageId = cb.message.message_id;
        const dataCb = cb.data || '';

        if (chatId !== String(TELEGRAM_CHAT_ID)) {
            await responderCallback(cb.id, 'No autorizado');
            return;
        }

        if (dataCb.startsWith('cbo:')) {
            await cancelarBorrador(chatId, messageId, cb.id);
            return;
        }

        if (dataCb.startsWith('gbo:')) {
            await guardarBorradorEnMongo(chatId, messageId, cb.id);
            return;
        }

        if (dataCb.startsWith('fin:')) {
            const folio = dataCb.split(':')[1];
            const doc = await Pendiente.findOneAndUpdate(
                { folio },
                { finalizado: true, fechaFinalizacion: new Date() },
                { new: true }
            );

            await responderCallback(cb.id, doc ? `${folio} finalizado` : 'No encontrado');
            if (doc) {
                await editarMensajeTelegram(
                    chatId,
                    messageId,
                    `✅ [${doc.folio}] ${doc.incidente}\nMarcado como finalizado.`
                );
            }
            return;
        }

        if (dataCb.startsWith('te:')) {
            const folio = dataCb.split(':')[1];
            esperandoTemaPorChat.set(chatId, { folio, messageId });
            await responderCallback(cb.id, `Escribe el tema para ${folio}`);
            await enviarMensajeTelegram(
                chatId,
                `1️⃣ Escribe el *tema* para *[${folio}]*:`,
                'Markdown'
            );
            return;
        }

        if (dataCb.startsWith('fh:')) {
            const folio = dataCb.split(':')[1];
            esperandoFechaHoraPorChat.set(chatId, { folio, messageId });
            await responderCallback(cb.id, `Escribe fecha y hora para ${folio}`);
            await enviarMensajeTelegram(
                chatId,
                `2️⃣ Escribe la *fecha y hora* para *[${folio}]* (ejemplo: \`2026-12-15 12:00\` o \`mañana a las 11 horas\`):`,
                'Markdown'
            );
            return;
        }

        if (dataCb.startsWith('as:')) {
            const folio = dataCb.split(':')[1];
            esperandoAsuntoPorChat.set(chatId, { folio, messageId });
            await responderCallback(cb.id, `Escribe el asunto para ${folio}`);
            await enviarMensajeTelegram(
                chatId,
                `5️⃣ Escribe el *asunto / descripción* para *[${folio}]*:`,
                'Markdown'
            );
            return;
        }

        if (dataCb.startsWith('pr:')) {
            const [, folio, nuevaPrioridad] = dataCb.split(':');
            const borrador = borradoresPendientesPorChat.get(chatId);

            if (borrador && borrador.folio === folio) {
                borrador.prioridad = nuevaPrioridad;
                borradoresPendientesPorChat.set(chatId, borrador);
                await responderCallback(cb.id, `Prioridad: ${nuevaPrioridad}`);
                await editarMensajeTelegram(
                    chatId,
                    messageId,
                    `${formatearFichaPendiente(borrador, true)}\n\n3️⃣ Prioridad: ${nuevaPrioridad}. Continúa con *Asignar*, *Asunto* o presiona *Listo / Guardar*:`,
                    construirTecladoBorrador(folio)
                );
                return;
            }

            const doc = await Pendiente.findOneAndUpdate(
                { folio },
                { prioridad: nuevaPrioridad },
                { new: true }
            );

            await responderCallback(cb.id, `Prioridad: ${nuevaPrioridad}`);
            if (doc) {
                await editarMensajeTelegram(
                    chatId,
                    messageId,
                    formatearFichaPendiente(doc, false),
                    construirTecladoAccionesPendiente(doc)
                );
            }
            return;
        }

        if (dataCb.startsWith('ma:')) {
            const folio = dataCb.split(':')[1];
            const filas = [];
            for (let i = 0; i < PERSONAL_BOT.length; i += 3) {
                filas.push(
                    PERSONAL_BOT.slice(i, i + 3).map(persona => ({
                        text: persona,
                        callback_data: `sa:${folio}:${PERSONA_A_INDICE[persona]}`
                    }))
                );
            }
            filas.push([
                { text: '📅 Fecha/Hora', callback_data: `fh:${folio}` },
                { text: '📝 Asunto', callback_data: `as:${folio}` }
            ]);
            filas.push([{ text: '✅ Finalizar', callback_data: `fin:${folio}` }]);

            await responderCallback(cb.id, 'Selecciona responsable');
            await editarMensajeTelegram(
                chatId,
                messageId,
                `4️⃣ Selecciona a quién asignar [${folio}]:`,
                { inline_keyboard: filas }
            );
            return;
        }

        if (dataCb.startsWith('sa:')) {
            const [, folio, idxStr] = dataCb.split(':');
            const persona = INDICE_A_PERSONA[parseInt(idxStr, 10)];

            if (!persona) {
                await responderCallback(cb.id, 'Persona no válida');
                return;
            }

            const borrador = borradoresPendientesPorChat.get(chatId);
            if (borrador && borrador.folio === folio) {
                borrador.turnado = persona;
                borradoresPendientesPorChat.set(chatId, borrador);
                await responderCallback(cb.id, `Asignado a ${persona}`);
                await editarMensajeTelegram(
                    chatId,
                    messageId,
                    `${formatearFichaPendiente(borrador, true)}\n\n4️⃣ Asignado a ${persona}. Continúa con *Asunto* o presiona *Listo / Guardar*:`,
                    construirTecladoBorrador(folio)
                );
                return;
            }

            const doc = await Pendiente.findOneAndUpdate(
                { folio },
                { turnado: persona },
                { new: true }
            );

            await responderCallback(cb.id, `Asignado a ${persona}`);
            if (doc) {
                await editarMensajeTelegram(
                    chatId,
                    messageId,
                    formatearFichaPendiente(doc, false),
                    construirTecladoAccionesPendiente(doc)
                );
            }
            return;
        }

        await responderCallback(cb.id, 'Acción no reconocida');
    } catch (err) {
        console.error('🔴 Error en manejarCallbackTelegram:', err);
        try {
            if (cb && cb.id) await responderCallback(cb.id, 'Error al procesar');
        } catch (_) {}
    }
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
        const esConsultaHoy =
            /\bque tenemos hoy\b/.test(textoNorm) ||
            /\bq tenemos hoy\b/.test(textoNorm) ||
            /\bagenda hoy\b/.test(textoNorm) ||
            /\bagenda de hoy\b/.test(textoNorm) ||
            /\bque hay hoy\b/.test(textoNorm) ||
            /\bq hay hoy\b/.test(textoNorm) ||
            textoNorm === 'hoy';

        const esComandoExplicito =
            /^(\/|agendar|agendame|agenda|agrega|crea|anota|registra|pon)\b/.test(textoNorm) ||
            esConsultaHoy;

        const esperaTema = esperandoTemaPorChat.get(chatId);
        if (esperaTema && !esComandoExplicito) {
            esperandoTemaPorChat.delete(chatId);
            const borrador = borradoresPendientesPorChat.get(chatId);

            if (borrador && borrador.folio === esperaTema.folio) {
                borrador.incidente = texto;
                borradoresPendientesPorChat.set(chatId, borrador);
                esperandoFechaHoraPorChat.set(chatId, { folio: borrador.folio, messageId: null });

                await enviarMensajeTelegram(
                    chatId,
                    `✅ Tema registrado en borrador *[${borrador.folio}]*.\n\n` +
                    `${formatearFichaPendiente(borrador, true)}\n\n` +
                    `2️⃣ *Indica la fecha y hora* (ej. \`2026-12-15 12:00\` o \`mañana a las 11 horas\`):`,
                    'Markdown',
                    construirTecladoBorrador(borrador.folio)
                );
                return;
            }
        }

        const esperaFechaHora = esperandoFechaHoraPorChat.get(chatId);
        if (esperaFechaHora && !esComandoExplicito) {
            esperandoFechaHoraPorChat.delete(chatId);
            const parsed = extraerFechaYHoraDeTexto(texto);
            const nuevaFecha = parsed.vencimiento;
            const nuevaHora = parsed.horaReunion;

            if (!nuevaFecha && !nuevaHora) {
                await enviarMensajeTelegram(
                    chatId,
                    `⚠️ No logré detectar fecha ni hora en "${texto}". Intenta con algo como \`2026-12-15 12:00\` o \`mañana a las 10 horas\`.`,
                    'Markdown'
                );
                esperandoFechaHoraPorChat.set(chatId, esperaFechaHora);
                return;
            }

            const borrador = borradoresPendientesPorChat.get(chatId);
            if (borrador && borrador.folio === esperaFechaHora.folio) {
                if (nuevaFecha) borrador.vencimiento = nuevaFecha;
                if (nuevaHora) borrador.horaReunion = nuevaHora;
                borradoresPendientesPorChat.set(chatId, borrador);

                await enviarMensajeTelegram(
                    chatId,
                    `📅 Fecha/hora actualizada en borrador *[${borrador.folio}]*:\n${formatearFichaPendiente(borrador, true)}\n\n` +
                    `3️⃣ Selecciona *Prioridad*, 4️⃣ *Asignar* y 5️⃣ *Asunto* con los botones; luego presiona *Listo / Guardar*:`,
                    'Markdown',
                    construirTecladoBorrador(borrador.folio)
                );
                return;
            }

            const updateFields = {};
            if (nuevaFecha) updateFields.vencimiento = nuevaFecha;
            if (nuevaHora) updateFields.horaReunion = nuevaHora;

            const doc = await Pendiente.findOneAndUpdate(
                { folio: esperaFechaHora.folio },
                updateFields,
                { new: true }
            );

            if (doc) {
                await enviarMensajeTelegram(
                    chatId,
                    `✅ Fecha/hora actualizada en *[${doc.folio}]*:\n${formatearFichaPendiente(doc, false)}`,
                    'Markdown',
                    construirTecladoAccionesPendiente(doc)
                );
            }
            return;
        }

        const esperaAsunto = esperandoAsuntoPorChat.get(chatId);
        if (esperaAsunto && !esComandoExplicito) {
            esperandoAsuntoPorChat.delete(chatId);
            const borrador = borradoresPendientesPorChat.get(chatId);

            if (borrador && borrador.folio === esperaAsunto.folio) {
                borrador.incidente = texto;
                borradoresPendientesPorChat.set(chatId, borrador);
                await enviarMensajeTelegram(
                    chatId,
                    `📝 5️⃣ Asunto actualizado en borrador *[${borrador.folio}]*:\n${formatearFichaPendiente(borrador, true)}\n\nPresiona *Listo / Guardar* cuando termines:`,
                    'Markdown',
                    construirTecladoBorrador(borrador.folio)
                );
                return;
            }

            const doc = await Pendiente.findOneAndUpdate(
                { folio: esperaAsunto.folio },
                { incidente: texto },
                { new: true }
            );

            if (!doc) {
                await enviarMensajeTelegram(chatId, `⚠️ No encontré el registro ${esperaAsunto.folio}.`);
                return;
            }

            await enviarMensajeTelegram(
                chatId,
                `✅ Asunto actualizado en *[${doc.folio}]*:\n${formatearFichaPendiente(doc, false)}`,
                'Markdown',
                construirTecladoAccionesPendiente(doc)
            );
            return;
        }

        // Consultar actividades y reuniones del día
        if (esConsultaHoy) {
            await enviarPendientesConBotones(chatId, true);
            return;
        }

        // Agendar reunión o actividad en borrador hasta presionar Listo / Guardar
        if (/^(agendar|agendame|agenda|agrega|crea|anota|registra|pon)\b/.test(textoNorm) && !/\b(agenda|pendiente|que hay|q hay)\b/.test(textoNorm)) {
            await prepararBorradorDesdeTelegram(chatId, texto);
            return;
        }

        // Consultar informe completo activo
        if (
            textoNorm === '/pendientes' ||
            textoNorm === '/actividades' ||
            textoNorm === '/agenda' ||
            textoNorm === '/resumen' ||
            textoNorm === '/alta' ||
            /\bpendiente\b/.test(textoNorm) ||
            /\bagenda\b/.test(textoNorm) ||
            /\bque hay\b/.test(textoNorm) ||
            /\bq hay\b/.test(textoNorm) ||
            /reunion/.test(textoNorm) ||
            /actividades/.test(textoNorm)
        ) {
            await enviarPendientesConBotones(chatId, false);
            return;
        }

        await enviarMensajeTelegram(
            chatId,
            `🤖 Comandos disponibles:\n\n` +
            `• Del día: "que tenemos hoy", "Q tenemos hoy", "agenda hoy" o "agenda de hoy"\n` +
            `• Todo lo activo: "pendiente", "agenda", "que hay" o "q hay"\n` +
            `• Agendar: "agendar", "agendar reunion" o "agendar actividad" (te pedirá tema, fecha y hora, prioridad, asignar, asunto y Listo / Guardar)`
        );
    } catch (err) {
        console.error("🔴 Error procesando mensaje de Telegram:", err);
        await enviarMensajeTelegram(chatId, `❌ Error: ${err.message || 'al consultar o guardar en la base de datos.'}`);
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
            const allowedUpdates = encodeURIComponent(JSON.stringify(['message', 'callback_query']));
            const url = `${TELEGRAM_API_URL}/getUpdates?offset=${offsetTelegram}&timeout=25&allowed_updates=${allowedUpdates}`;
            const response = await fetch(url);
            const data = await response.json();

            if (data.ok && Array.isArray(data.result)) {
                for (const update of data.result) {
                    offsetTelegram = update.update_id + 1;
                    if (update.callback_query) {
                        console.log("🔘 Callback recibido:", update.callback_query.data);
                        await manejarCallbackTelegram(update.callback_query);
                    } else if (update.message) {
                        await procesarMensajeTelegram(update.message);
                    }
                }
            } else if (!data.ok) {
                console.error("🔴 getUpdates devolvió ok:false:", data);
                await new Promise(resolve => setTimeout(resolve, 3000));
            }
        } catch (err) {
            console.error("🔴 Error en polling de Telegram:", err.message);
            await new Promise(resolve => setTimeout(resolve, 5000));
        }
    }
}

async function enviarNotificacionTelegramAutomatica(forzarManual = false) {
    try {
        const ahora = new Date();
        const opcionesZona = { timeZone: 'America/Mexico_City' };
        const horaLocal = parseInt(
            new Intl.DateTimeFormat('en-US', { ...opcionesZona, hour: '2-digit', hour12: false }).format(ahora),
            10
        );
        const diaTexto = new Intl.DateTimeFormat('en-US', { ...opcionesZona, weekday: 'short' }).format(ahora);
        const esDiaLaboral = !['Sat', 'Sun'].includes(diaTexto);
        const dentroDelHorario = horaLocal >= 7 && horaLocal <= 21;

        if (!forzarManual && (!esDiaLaboral || !dentroDelHorario)) {
            console.log(`⏭️ Fuera del horario de notificaciones (L-V 07:00-21:00). Hora local: ${horaLocal}:00 (${diaTexto})`);
            return;
        }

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
        await enviarNotificacionTelegramAutomatica(true);
        res.json({ exito: true, mensaje: "Envío de Telegram ejecutado manualmente." });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// Programar tarea con node-cron: De lunes a viernes (1-5), de 7:00 a 21:00 hrs, en el minuto 0
cron.schedule(
    '0 7-21 * * 1-5',
    () => {
        console.log("⏰ Ejecutando tarea programada: Notificación de Telegram (L-V 07:00 a 21:00)");
        enviarNotificacionTelegramAutomatica(false);
    },
    {
        timezone: 'America/Mexico_City'
    }
);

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