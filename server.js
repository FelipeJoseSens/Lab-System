
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  
  cors: { origin: "*" }
});

const PORT = process.env.PORT || 3000;


app.use(express.static('public'));


let equipments = [
  { id: 1, name: 'Microscópio Óptico', status: 'available' },
  { id: 2, name: 'Centrífuga', status: 'available' },
  { id: 3, name: 'Espectrofotômetro', status: 'available' },
  { id: 4, name: 'Agitador', status: 'available' },
];

let pendingReservations = {}; 

let systemActive = false;
let nextPendingId = 1;


function broadcastEquipmentList() {
  io.emit('equipamento.lista', { equipments });
}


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


  socket.emit('equipamento.lista', { equipments, systemActive });

  socket.on('admin.start', () => {
    startSystem();
  });

  socket.on('admin.stop', () => {
    stopSystem();
  });

 }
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

    
    const pendingId = String(nextPendingId++);
    const expiresMs = 5 * 60 * 1000;
    const expiresAt = Date.now() + expiresMs;

    eq.status = 'pending';
    eq.reservedBy = userName;
    eq.pendingId = pendingId;

    
    const timerId = setTimeout(() => expirePending(pendingId), expiresMs);
    pendingReservations[pendingId] = { id: pendingId, equipmentId, userName, expiresAt, timerId };

    
    io.emit('reserva.solicitada', { pendingId, equipmentId, userName, expiresAt, message: `${userName} solicitou reserva de ${eq.name}` });

    
    broadcastEquipmentList();
  });

  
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

   
    if (pending.timerId) clearTimeout(pending.timerId);
    delete pendingReservations[pendingId];

    
    eq.status = 'in-use';
    eq.reservedBy = pending.userName;
    delete eq.pendingId;
   
    const durationMs = Math.max(1, durationMinutes) * 60 * 1000;
    eq.reservedUntil = Date.now() + durationMs;
    
    if (eq.timerId) clearTimeout(eq.timerId);
    eq.timerId = setTimeout(() => {
   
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

  
  socket.on('equipamento.devolver', (payload) => {
    const { equipmentId, userName } = payload || {};
    const eq = equipments.find(e => e.id === equipmentId);
    if (!eq) {
      socket.emit('resposta.operacao', { success: false, message: 'Equipamento não encontrado.' });
      return;
    }
    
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
