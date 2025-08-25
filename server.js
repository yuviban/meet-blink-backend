const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
const cors = require("cors");
app.use(cors());

app.use(express.static("public"));

let waiting = [];
const partnerOf = new Map();

// Try to pair waiting users
function tryPair() {
  while (waiting.length >= 2) {
    const a = waiting.shift();
    const b = waiting.shift();
    const sa = io.sockets.sockets.get(a);
    const sb = io.sockets.sockets.get(b);

    if (!sa || !sb) {
      if (sa) waiting.push(a);
      if (sb) waiting.push(b);
      continue;
    }

    partnerOf.set(a, b);
    partnerOf.set(b, a);

    sa.emit("paired", { initiator: true });
    sb.emit("paired", { initiator: false });

    console.log(`Paired users: ${a} ↔ ${b}`);
  }
}

function removeFromWaiting(id) {
  const i = waiting.indexOf(id);
  if (i !== -1) waiting.splice(i, 1);
}

// Socket.IO connection
io.on("connection", (socket) => {
  console.log(`User connected: ${socket.id}`);

  // Handle reconnect / refresh
  const oldPartnerId = partnerOf.get(socket.id);
  if (oldPartnerId) {
    partnerOf.delete(socket.id);
    partnerOf.delete(oldPartnerId);
    const oldPartner = io.sockets.sockets.get(oldPartnerId);
    if (oldPartner) {
      oldPartner.emit("status", "Partner disconnected. Finding a new partner…");
      waiting.push(oldPartnerId);
    }
  }

  waiting.push(socket.id);
  socket.emit("status", "Connected. Searching for a partner…");
  tryPair();

  // WebRTC signaling
  socket.on("signal", (data) => {
    const partnerId = partnerOf.get(socket.id);
    if (partnerId) {
      io.to(partnerId).emit("signal", data);
    }
  });

  // Chat relay
  socket.on("chat", (msg) => {
    const partnerId = partnerOf.get(socket.id);
    if (partnerId) {
      io.to(partnerId).emit("chat", msg);
    }
  });
  

  // Next button
  socket.on("next", () => {
    const partnerId = partnerOf.get(socket.id);
    if (partnerId) {
      partnerOf.delete(socket.id);
      partnerOf.delete(partnerId);
      io.to(partnerId).emit("status", "Partner skipped. Finding a new partner…");
      waiting.push(partnerId);
    }
    removeFromWaiting(socket.id);
    waiting.push(socket.id);
    socket.emit("status", "Finding a new partner…");
    tryPair();
  });

  // Disconnect handler
  socket.on("disconnect", () => {
    console.log(`User disconnected: ${socket.id}`);
    removeFromWaiting(socket.id);
    const partnerId = partnerOf.get(socket.id);
    if (partnerId) {
      partnerOf.delete(socket.id);
      partnerOf.delete(partnerId);
      const partner = io.sockets.sockets.get(partnerId);
      if (partner) {
        partner.emit("status", "Partner disconnected. Finding a new partner…");
        waiting.push(partnerId);
        tryPair();
      }
    }
  });
});

server.listen(3000, () => {
  console.log("Server running on http://localhost:3000");
});
