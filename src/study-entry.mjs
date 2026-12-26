#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { FINITE_USAGE, runFiniteCommand } from './finite-cli.mjs';
import { requireGame } from './rules.mjs';

// Standalone entry point for the source-only mathematical study package.
// No server, room storage or browser modules are imported.
try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      horizon: { type: 'string' }, budget: { type: 'string' },
      certificate: { type: 'boolean' }, quotient: { type: 'boolean' },
      'quotient-certificate': { type: 'boolean' },
      'certificate-budget': { type: 'string' },
    },
  });
  if (values.help || positionals[0] === 'help') {
    console.log(FINITE_USAGE.replaceAll('homeward-dice ', 'homeward-finite '));
  } else {
    const [command,file] = positionals;
    requireGame(positionals.length === 2 && ['finite','verify-finite'].includes(command),
      'finite_input','Expected finite or verify-finite, followed by one local JSON file.');
    const {result,exitCode}=runFiniteCommand(command,file,values);
    console.log(JSON.stringify(result,null,2));
    process.exitCode=exitCode;
  }
} catch(error) {
  console.error((error.code ?? 'error')+': '+error.message);
  process.exitCode=1;
}
