# Sistema de Reserva de Equipamentos de Laboratório
Trabalho: Programação Orientada a Eventos

**Autor:** Felipe José Sens

## Descrição
Aplicação web que simula um sistema de reserva de equipamentos de laboratório. Implementa comunicação em tempo real com Socket.IO. O servidor mantém o estado dos equipamentos e emite eventos para sincronizar todos os clientes.

## Requisitos cumpridos
- Comunicação WebSocket com Socket.IO.
- Múltiplos eventos: `reserva.solicitada`, `reserva.confirmada`, `reserva.expirada`, `equipamento.devolvido`, `sistema.iniciado`, `sistema.encerrado`, etc.
- Temporização para expiração automática de reservas pendentes e liberação automática ao término do tempo confirmado.
- Interface com feedbacks em tempo real.

## Estrutura
- `server.js` - Servidor Node.js + Socket.IO
- `public/` - Front-end (HTML, CSS, JS)
- `package.json` - Dependências

## Como executar (local)
1. Ter Node.js instalado (v16+ recomendado).
2. No terminal, na pasta do projeto:
   ```bash
   npm install
   npm start
