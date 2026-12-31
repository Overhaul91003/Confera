// Starts a local LiveKit server with the development config.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const bundled = fileURLToPath(new URL('../Livekit-server-windows/livekit-server.exe', import.meta.url));
const command = process.env.LIVEKIT_SERVER_BIN ?? (existsSync(bundled) ? bundled : 'livekit-server');
const config = fileURLToPath(new URL('../infra/livekit.dev.yaml', import.meta.url));

const child = spawn(command, ['--config', config], { stdio: 'inherit' });
child.on('error', () => {
  console.error('LiveKit server not found. Install it (https://docs.livekit.io/transport/self-hosting/local/) or set LIVEKIT_SERVER_BIN.');
  process.exit(1);
});
child.on('exit', (code) => process.exit(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill());
