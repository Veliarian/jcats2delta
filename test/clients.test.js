/**
 * Unit tests for ClientHub (remote session / screen control via SSE).
 */

import assert from 'node:assert/strict';
import { ClientHub } from '../src/server/clientHub.js';

function createMockRes() {
  const listeners = new Map();
  const res = {
    statusCode: null,
    headers: null,
    chunks: [],
    ended: false,
    writeHead(status, headers) {
      this.statusCode = status;
      this.headers = headers;
    },
    write(chunk) {
      this.chunks.push(String(chunk));
      return true;
    },
    end() {
      this.ended = true;
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(fn);
    },
    emit(event) {
      for (const fn of listeners.get(event) || []) fn();
    },
  };
  return res;
}

function parseSseEvents(chunks) {
  return chunks
    .join('')
    .trim()
    .split('\n\n')
    .filter(Boolean)
    .map((block) => {
      const eventLine = block.split('\n').find((l) => l.startsWith('event: '));
      const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
      return {
        event: eventLine ? eventLine.slice(7) : null,
        data: dataLine ? JSON.parse(dataLine.slice(6)) : null,
      };
    });
}

export function runClientHubTests() {
  // 1. PIN checking without and with adminPin
  const openHub = new ClientHub();
  assert.equal(openHub.checkPin(''), true);
  assert.equal(openHub.checkPin('1234'), true);

  const pinHub = new ClientHub({ adminPin: '9876' });
  assert.equal(pinHub.checkPin(''), false);
  assert.equal(pinHub.checkPin('0000'), false);
  assert.equal(pinHub.checkPin(9876), true);
  assert.equal(pinHub.checkPin('9876'), true);

  // 2. Client registration, normalization & no `res` leak in listClients()
  const res1 = createMockRes();
  const res2 = createMockRes();
  const res3 = createMockRes();

  const id1 = pinHub.addSseClient({ id: 'c1', name: 'Штаб-1', ip: '::ffff:192.168.1.10', res: res1 });
  const id2 = pinHub.addSseClient({ id: 'c2', name: '  ', ip: '192.168.1.11', res: res2 });
  const id3 = pinHub.addSseClient({ id: '', name: 'Тил', ip: '::1', res: res3 });

  assert.equal(id1, 'c1');
  assert.equal(id2, 'c2');
  assert.ok(id3.length > 0);
  assert.equal(res1.statusCode, 200);
  assert.equal(res1.headers['Content-Type'], 'text/event-stream; charset=utf-8');

  const list = pinHub.listClients();
  assert.equal(list.length, 3);
  for (const item of list) {
    assert.equal('res' in item, false, 'listClients() must never expose res');
  }
  assert.equal(list[0].ip, '192.168.1.10');
  assert.equal(list[1].name, 'Екран');
  assert.equal(list[2].name, 'Тил');

  const events1 = parseSseEvents(res1.chunks);
  assert.equal(events1[events1.length - 1].event, 'clients');
  assert.equal(events1[events1.length - 1].data.pinRequired, true);
  assert.equal(events1[events1.length - 1].data.clients.length, 3);

  // 3. Reconnecting with existing id closes old res and keeps new res on close event
  const res1New = createMockRes();
  pinHub.addSseClient({ id: 'c1', name: 'Штаб-1 (оновлено)', ip: '192.168.1.10', res: res1New });
  assert.equal(res1.ended, true);
  res1.emit('close');
  assert.equal(pinHub.listClients().length, 3);

  // 4. updateClient (name, followLeader, state)
  assert.equal(pinHub.updateClient('missing', { name: 'X' }), false);
  const updated2 = pinHub.updateClient('c2', {
    name: 'КП-2',
    followLeader: true,
    state: { clock: 12, playing: true },
  });
  assert.equal(updated2, true);
  pinHub.updateClient('c2', { state: { playing: false } });
  const c2 = pinHub.listClients().find((c) => c.id === 'c2');
  assert.equal(c2.name, 'КП-2');
  assert.equal(c2.followLeader, true);
  assert.deepEqual(c2.state, { clock: 12, playing: false });

  // 5. sendCommand: specific target, 'all', and 'followers'
  res1New.chunks.length = 0;
  res2.chunks.length = 0;
  res3.chunks.length = 0;

  const single = pinHub.sendCommand({
    targetId: 'c2',
    command: 'seek',
    payload: { clock: 15 },
    senderId: 'c1',
  });
  assert.equal(single.delivered, 1);
  assert.equal(res1New.chunks.length, 0);
  assert.equal(res2.chunks.length, 1);
  assert.equal(res3.chunks.length, 0);

  const singleMissing = pinHub.sendCommand({ targetId: 'unknown', command: 'play', senderId: 'c1' });
  assert.equal(singleMissing.delivered, 0);

  res2.chunks.length = 0;
  const toAll = pinHub.sendCommand({
    targetId: 'all',
    command: 'play',
    payload: { speed: 2 },
    senderId: 'c1',
  });
  assert.equal(toAll.delivered, 2);
  assert.equal(res1New.chunks.length, 0);
  assert.equal(res2.chunks.length, 1);
  assert.equal(res3.chunks.length, 1);

  res2.chunks.length = 0;
  res3.chunks.length = 0;
  const toFollowers = pinHub.sendCommand({
    targetId: 'followers',
    command: 'pause',
    payload: {},
    senderId: 'c1',
  });
  assert.equal(toFollowers.delivered, 1);
  assert.equal(res2.chunks.length, 1);
  assert.equal(res3.chunks.length, 0);
  const cmdEvents = parseSseEvents(res2.chunks);
  assert.equal(cmdEvents[0].event, 'command');
  assert.equal(cmdEvents[0].data.command, 'pause');
  assert.equal(cmdEvents[0].data.senderId, 'c1');

  // 6. Client disconnect & close()
  res3.emit('error');
  assert.equal(pinHub.listClients().length, 2);

  pinHub.close();
  assert.equal(res1New.ended, true);
  assert.equal(res2.ended, true);
  assert.equal(pinHub.listClients().length, 0);

  console.log('✓ [clients.test.js] ClientHub registration, PIN, state, commands & cleanup verified');
}
