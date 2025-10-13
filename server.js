// server.js
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  // allow all origins for local dev
  cors: { origin: "*" }
});

const PORT = process.env.PORT || 3000;

// Serve static files
app.use(express.static('public'));

// ---- In-memory data store ----
// Each equipment: { id, name, status: 'available'|'pending'|'in-use', reservedBy, reservedUntil, timerId, pendingId }
let equipments = [
  { id: 1, name: 'Microscópio Óptico', status: 'available' },
  { id: 2, name: 'Centrífuga', status: 'available' },
  { id: 3, name: 'Espectrofotômetro', status: 'available' },
  { id: 4, name: 'Agitador', status: 'available' },
];

let pendingReservations = {}; // key: pendingId -> { id, equipmentId, userName, expiresAt, timerId }

let systemActive = false;
let nextPendingId = 1;

// Utility to broadcast equipment list
function broadcastEquipmentList() {
  io.emit('equipamento.lista', { equipments });
}

// Start / stop system events
function startSystem() {
  systemActive = true;
  io.emit('sistema.iniciado', { message: 'Sistema iniciado. Reservas habilitadas.' });
  broadcastEquipmentList();
}

function stopSystem() {
  systemActive = false;
  io.emit('sistema.encerrado', { message: 'Sistema encerrado. Não aceitando novas reservas.' });
  broadcastEquipmentList();
}

// Reservation expiry handler
function expirePending(pendingId) {
  const p = pendingReservations[pendingId];
  if (!p) return;
  const eq = equipments.find(e => e.id === p.equipmentId);
  if (eq && eq.status === 'pending' && eq.pendingId === pendingId) {
    eq.status = 'available';
    delete eq.pendingId;
    delete eq.reservedBy;
    if (p.timerId) clearTimeout(p.timerId);
    delete pendingReservations[pendingId];
    io.emit('reserva.expirada', { pendingId, equipmentId: p.equipmentId, message: 'Reserva pendente expirada.' });
    broadcastEquipmentList();
  }
}

io.on('connection', (socket) => {
  console.log('novo cliente conectado:', socket.id);

  // Send initial state
  socket.emit('equipamento.lista', { equipments, systemActive });

  // Listen for admin actions
  socket.on('admin.start', () => {
    startSystem();
  });

  socket.on('admin.stop', () => {
    stopSystem();
  });

  // Client requests a reservation
  // payload: { equipmentId, userName }
  socket.on('reserva.solicitada', (payload) => {
    if (!systemActive) {
      socket.emit('resposta.operacao', { success: false, message: 'Sistema não está ativo.' });
      return;
    }
    const { equipmentId, userName } = payload || {};
    const eq = equipments.find(e => e.id === equipmentId);
    if (!eq) {
      socket.emit('resposta.operacao', { success: false, message: 'Equipamento não encontrado.' });
      return;
    }
    if (eq.status !== 'available') {
      socket.emit('resposta.operacao', { success: false, message: 'Equipamento não disponível.' });
      return;
    }

    // Create pending reservation
    const pendingId = String(nextPendingId++);
    const expiresMs = 30 * 1000; // 30s para demo; ajustar conforme necessidade (ex: 10min)
    const expiresAt = Date.now() + expiresMs;

    eq.status = 'pending';
    eq.reservedBy = userName;
    eq.pendingId = pendingId;

    // save pending
    const timerId = setTimeout(() => expirePending(pendingId), expiresMs);
    pendingReservations[pendingId] = { id: pendingId, equipmentId, userName, expiresAt, timerId };

    // Notify admins / everyone about new pending reservation
    io.emit('reserva.solicitada', { pendingId, equipmentId, userName, expiresAt, message: `${userName} solicitou reserva de ${eq.name}` });

    // Update clients with equipment list
    broadcastEquipmentList();
  });

  // Admin confirms reservation
  // payload: { pendingId, adminName, durationMinutes }
  socket.on('reserva.confirmar', (payload) => {
    const { pendingId, adminName, durationMinutes = 60 } = payload || {};
    const pending = pendingReservations[pendingId];
    if (!pending) {
      socket.emit('resposta.operacao', { success: false, message: 'Reserva pendente não encontrada (pode ter expirado).' });
      return;
    }
    const eq = equipments.find(e => e.id === pending.equipmentId);
    if (!eq) {
      socket.emit('resposta.operacao', { success: false, message: 'Equipamento não encontrado.' });
      return;
    }

    // clear pending timer
    if (pending.timerId) clearTimeout(pending.timerId);
    delete pendingReservations[pendingId];

    // set to in-use for duration
    eq.status = 'in-use';
    eq.reservedBy = pending.userName;
    delete eq.pendingId;
    // set reservedUntil timestamp
    const durationMs = Math.max(1, durationMinutes) * 60 * 1000; // minutes to ms
    eq.reservedUntil = Date.now() + durationMs;
    // create timer to auto-free when reserved time ends
    if (eq.timerId) clearTimeout(eq.timerId);
    eq.timerId = setTimeout(() => {
      // auto-release
      eq.status = 'available';
      delete eq.reservedBy;
      delete eq.reservedUntil;
      delete eq.timerId;
      io.emit('equipamento.devolvido', { equipmentId: eq.id, message: 'Tempo de reserva finalizado. Equipamento liberado automaticamente.' });
      broadcastEquipmentList();
    }, durationMs);

    io.emit('reserva.confirmada', {
      pendingId,
      equipmentId: eq.id,
      reservedBy: eq.reservedBy,
      reservedUntil: eq.reservedUntil,
      adminName,
      message: `Reserva confirmada pelo admin ${adminName}`
    });

    broadcastEquipmentList();
  });

  // Admin refuses/cancels pending
  socket.on('reserva.recusar', (payload) => {
    const { pendingId, adminName } = payload || {};
    const pending = pendingReservations[pendingId];
    if (!pending) {
      socket.emit('resposta.operacao', { success: false, message: 'Reserva pendente não encontrada.' });
      return;
    }
    const eq = equipments.find(e => e.id === pending.equipmentId);
    if (eq && eq.status === 'pending' && eq.pendingId === pendingId) {
      if (pending.timerId) clearTimeout(pending.timerId);
      delete pendingReservations[pendingId];

      eq.status = 'available';
      delete eq.reservedBy;
      delete eq.pendingId;

      io.emit('reserva.recusada', { pendingId, equipmentId: eq.id, adminName, message: `Reserva recusada por ${adminName}` });
      broadcastEquipmentList();
    } else {
      socket.emit('resposta.operacao', { success: false, message: 'Não foi possível recusar; estado inconsistente.' });
    }
  });

  // User returns/devolves equipment
  // payload: { equipmentId, userName }
  socket.on('equipamento.devolver', (payload) => {
    const { equipmentId, userName } = payload || {};
    const eq = equipments.find(e => e.id === equipmentId);
    if (!eq) {
      socket.emit('resposta.operacao', { success: false, message: 'Equipamento não encontrado.' });
      return;
    }
    // Only allow devolução se estiver in-use e reservado pela mesma pessoa (simples verificação)
    if (eq.status === 'in-use') {
      eq.status = 'available';
      delete eq.reservedBy;
      if (eq.timerId) clearTimeout(eq.timerId);
      delete eq.timerId;
      delete eq.reservedUntil;

      io.emit('equipamento.devolvido', { equipmentId, userName, message: `${userName} devolveu ${eq.name}` });
      broadcastEquipmentList();
    } else {
      socket.emit('resposta.operacao', { success: false, message: 'Equipamento não está em uso.' });
    }
  });

  socket.on('disconnect', () => {
    console.log('cliente desconectado', socket.id);
  });
});

server.listen(PORT, () => {
  console.log(`Servidor rodando em http://localhost:${PORT}`);
});
