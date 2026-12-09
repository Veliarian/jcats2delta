/**
 * Modular test runner for jcats2delta.
 */

import { runParserTests } from './parsers.test.js';
import { runReplayTests } from './replay.test.js';
import { runExporterTests } from './exporters.test.js';
import { runOverlayAndBattalionTests } from './overlays.test.js';
import { runHardeningTests } from './hardening.test.js';
import { runBorderTests } from './border.test.js';
import { runLiveTests } from './live.test.js';
import { runClientHubTests } from './clients.test.js';
import { runServerTests } from './server.test.js';

async function main() {
  console.log('Running jcats2delta modular test suite...\n');
  await runParserTests();
  await runReplayTests();
  await runExporterTests();
  await runOverlayAndBattalionTests();
  await runHardeningTests();
  runBorderTests();
  await runLiveTests();
  runClientHubTests();
  await runServerTests();
  console.log('\nALL TEST SUITES PASSED!');
}

main().catch((err) => {
  console.error('\nTEST SUITE FAILED:', err);
  process.exit(1);
});
