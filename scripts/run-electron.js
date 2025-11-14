#!/usr/bin/env node
const { spawn } = require('node:child_process');
const electron = require('electron');

const args = process.argv.slice(2);
if (args.length === 0) {
  args.push('.');
}

console.log('Launching Electron with args:', args.join(' '));

const env = { ...process.env };
if ('ELECTRON_RUN_AS_NODE' in env) {
  delete env.ELECTRON_RUN_AS_NODE;
}

const child = spawn(electron, args, {
  stdio: 'inherit',
  env,
});

child.on('close', (code) => {
  process.exit(code ?? 0);
});
