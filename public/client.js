// client.js
const socket = io();
const equipListEl = document.getElementById('equipList');
const notifications = document.getElementById('notifications');
const userNameInput = document.getElementById('userName');
const roleSelect = document.getElementById('role');
const btnStart = document.getElementById('btnStart');
const btnStop = document.getElementById('btnStop');

function notify(text, type='info', timeout=4000) {
  const d = document.createElement('div');
  d.textContent = text;
  d.className = 'small';
  notifications.appendChild(d);
  setTimeout(()=> d.remove(), timeout);
}

function renderEquipments(equipments) {
  equipListEl.innerHTML = '';
  equipments.forEach(eq => {
    const card = document.createElement('div');
    card.className = 'card';

    const h = document.createElement('h3');
    h.textContent = eq.name;
    card.appendChild(h);

    const st = document.createElement('div');
    st.className = 'status ' + (eq.status === 'available' ? 'available' : (eq.status === 'pending' ? 'pending' : 'in-use'));
    if (eq.status === 'available') st.textContent = 'Disponível';
    else if (eq.status === 'pending') st.textContent = `Pendente - ${eq.reservedBy || '...'}`
    else if (eq.status === 'in-use') st.textContent = `Em uso por ${eq.reservedBy || '...'}`
    card.appendChild(st);

    const meta = document.createElement('div');
    meta.className = 'meta-row';
    const info = document.createElement('div');
    info.className = 'small';
    let infoText = eq.id ? `#${eq.id}` : '';
    if (eq.reservedUntil) {
      const dt = new Date(eq.reservedUntil);
      infoText += ' • Até: ' + dt.toLocaleTimeString();
    }
    info.textContent = infoText;
    meta.appendChild(info);

    const actions = document.createElement('div');
    // Buttons depend on role and status
    const role = roleSelect.value;
    const name = userNameInput.value || 'Anon';

    if (eq.status === 'available' && role === 'participant') {
      const btn = document.createElement('button');
      btn.textContent = 'Reservar';
      btn.className = 'action-btn action-primary';
      btn.onclick = () => {
        socket.emit('reserva.solicitada', { equipmentId: eq.id, userName: name });
      };
      actions.appendChild(btn);
    }

    if (eq.status === 'pending') {
      const p = pendingControls(eq, role);
      actions.appendChild(p);
    }

    if (eq.status === 'in-use') {
      if (role === 'participant' && eq.reservedBy === name) {
        const btn = document.createElement('button');
        btn.textContent = 'Devolver';
        btn.className = 'action-btn action-primary';
        btn.onclick = () => {
          socket.emit('equipamento.devolver', { equipmentId: eq.id, userName: name });
        };
        actions.appendChild(btn);
      }
    }

    meta.appendChild(actions);
    card.appendChild(meta);

    equipListEl.appendChild(card);
  });
}

function pendingControls(eq, role) {
  const wrapper = document.createElement('div');
  // show when pending will expire if available (not provided here); we will show placeholder
  if (role === 'admin') {
    const btnConfirm = document.createElement('button');
    btnConfirm.textContent = 'Confirmar';
    btnConfirm.className = 'action-btn action-primary';
    btnConfirm.onclick = () => {
      // We need pendingId; server provides only pendingId in main payload in event
      // For simplicity, request admin confirm via a prompt for pendingId (server also broadcasts reserva.solicitada with pendingId)
      const pendingId = prompt('Digite o pendingId da solicitação (veja notificações):');
      const minutes = parseInt(prompt('Duração em minutos (padrão 60):', '60')) || 60;
      socket.emit('reserva.confirmar', { pendingId, adminName: userNameInput.value || 'Admin', durationMinutes: minutes });
    };
    const btnRecusar = document.createElement('button');
    btnRecusar.textContent = 'Recusar';
    btnRecusar.className = 'action-btn action-danger';
    btnRecusar.onclick = () => {
      const pendingId = prompt('Digite o pendingId da solicitação (veja notificações):');
      socket.emit('reserva.recusar', { pendingId, adminName: userNameInput.value || 'Admin' });
    };
    wrapper.appendChild(btnConfirm);
    wrapper.appendChild(btnRecusar);
  } else {
    wrapper.textContent = 'Aguardando confirmação do administrador';
  }
  return wrapper;
}

// socket event handlers
socket.on('connect', () => {
  notify('Conectado ao servidor', 'info', 2000);
});

socket.on('equipamento.lista', (data) => {
  const equipments = data.equipments || [];
  renderEquipments(equipments);
});

socket.on('sistema.iniciado', (payload) => {
  notify(payload.message || 'Sistema iniciado', 'info');
});

socket.on('sistema.encerrado', (payload) => {
  notify(payload.message || 'Sistema encerrado', 'info');
});

socket.on('reserva.solicitada', (payload) => {
  notify(`[PENDENTE] ${payload.message} (pendingId: ${payload.pendingId})`, 'info', 8000);
  // request equipment list will be emitted by server; clients will get update via equipamento.lista
});

socket.on('reserva.confirmada', (payload) => {
  notify(`[CONFIRMADA] ${payload.message || ''}`, 'info', 8000);
});

socket.on('reserva.recusada', (payload) => {
  notify(`[RECUSADA] ${payload.message || ''}`, 'info', 6000);
});

socket.on('reserva.expirada', (payload) => {
  notify(`[EXPIRADA] ${payload.message || ''}`, 'info', 6000);
});

socket.on('equipamento.devolvido', (payload) => {
  notify(`[DEVOLVIDO] ${payload.message || ''}`, 'info', 5000);
});

socket.on('resposta.operacao', (payload) => {
  notify(`[RESPOSTA] ${payload.message}`, 'info', 4000);
});

// Buttons
btnStart.onclick = () => {
  if (roleSelect.value !== 'admin') { alert('Somente admins podem iniciar o sistema. Mude a função para Administrador.'); return; }
  socket.emit('admin.start');
};

btnStop.onclick = () => {
  if (roleSelect.value !== 'admin') { alert('Somente admins podem encerrar o sistema.'); return; }
  socket.emit('admin.stop');
};
