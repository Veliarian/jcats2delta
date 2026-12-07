#!/usr/bin/env node
/**
 * CLI Entrypoint for JCATS Tactical Viewer & DELTA Bridge.
 *
 * Usage:
 *   node bin/start.js [--port 3456] [--host 127.0.0.1]
 *   npm run start:lan
 */

import os from 'node:os';
import { createServer } from '../src/server/app.js';

const args = process.argv.slice(2);
let port = 3456;
let host = '127.0.0.1';

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--port' && args[i + 1]) port = parseInt(args[i + 1], 10);
  if (args[i] === '--host' && args[i + 1]) host = args[i + 1];
}

const server = createServer();
server.listen(port, host, () => {
  console.log('\n  JCATS Tactical Viewer & DELTA Bridge запущено!');
  if (host === '0.0.0.0' || host === '::') {
    console.log(`  Локально:  http://127.0.0.1:${port}`);
    for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
      for (const a of addrs || []) {
        if (a.family === 'IPv4' && !a.internal) {
          console.log(`  Мережа (${name}): http://${a.address}:${port}`);
        }
      }
    }
    console.log('');
  } else {
    console.log(`  Відкрийте в браузері: http://${host}:${port}\n`);
  }
});
