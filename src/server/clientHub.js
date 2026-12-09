/**
 * Connected browser clients hub for remote session / screen control via SSE.
 */

import crypto from 'node:crypto';

export class ClientHub {
  constructor({ adminPin = '' } = {}) {
    this.adminPin = String(adminPin || '');
    this.clients = new Map();
  }

  checkPin(pin) {
    return !this.adminPin || String(pin || '') === this.adminPin;
  }

  addSseClient({ id, name, ip, res }) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });

    const normalizedId = String(id || '').trim() || crypto.randomUUID();
    const normalizedName = String(name || '').trim() || 'Екран';
    const normalizedIp = String(ip || '').replace(/^::ffff:/, '');
    const now = new Date().toISOString();

    const prev = this.clients.get(normalizedId);
    if (prev) {
      try {
        prev.res.end();
      } catch {
        // ignore
      }
    }

    this.clients.set(normalizedId, {
      id: normalizedId,
      name: normalizedName,
      ip: normalizedIp,
      connectedAt: now,
      lastSeenAt: now,
      followLeader: false,
      state: {},
      res,
    });

    const cleanup = () => {
      if (this.clients.get(normalizedId)?.res === res) {
        this.clients.delete(normalizedId);
        this.#broadcastClients();
      }
    };
    res.on('close', cleanup);
    res.on('error', cleanup);

    this.#broadcastClients();
    return normalizedId;
  }

  updateClient(id, { name, followLeader, state } = {}) {
    const client = this.clients.get(String(id || ''));
    if (!client) return false;

    if (typeof name === 'string') {
      const trimmed = name.trim();
      if (trimmed) client.name = trimmed;
    }
    if (typeof followLeader === 'boolean') {
      client.followLeader = followLeader;
    }
    if (state && typeof state === 'object' && !Array.isArray(state)) {
      client.state = { ...client.state, ...state };
    }
    client.lastSeenAt = new Date().toISOString();

    this.#broadcastClients();
    return true;
  }

  listClients() {
    const list = [];
    for (const c of this.clients.values()) {
      list.push({
        id: c.id,
        name: c.name,
        ip: c.ip,
        connectedAt: c.connectedAt,
        lastSeenAt: c.lastSeenAt,
        followLeader: c.followLeader,
        state: c.state,
      });
    }
    return list;
  }

  sendCommand({ targetId, command, payload, senderId } = {}) {
    const msg =
      'event: command\ndata: ' +
      JSON.stringify({
        command,
        payload,
        senderId: senderId || null,
        ts: new Date().toISOString(),
      }) +
      '\n\n';

    let delivered = 0;
    const targets = [];

    if (targetId === 'all') {
      for (const c of this.clients.values()) {
        if (c.id !== senderId) targets.push(c);
      }
    } else if (targetId === 'followers') {
      for (const c of this.clients.values()) {
        if (c.followLeader && c.id !== senderId) targets.push(c);
      }
    } else {
      const target = this.clients.get(String(targetId));
      if (target) targets.push(target);
    }

    for (const c of targets) {
      try {
        c.res.write(msg);
        delivered += 1;
      } catch {
        if (this.clients.get(c.id)?.res === c.res) {
          this.clients.delete(c.id);
        }
      }
    }

    return { delivered };
  }

  close() {
    for (const c of this.clients.values()) {
      try {
        c.res.end();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
  }

  #broadcastClients() {
    if (this.clients.size === 0) return;
    const msg = `event: clients\ndata: ${JSON.stringify({
      clients: this.listClients(),
      pinRequired: Boolean(this.adminPin),
    })}\n\n`;

    for (const [id, c] of this.clients) {
      try {
        c.res.write(msg);
      } catch {
        if (this.clients.get(id)?.res === c.res) {
          this.clients.delete(id);
        }
      }
    }
  }
}
