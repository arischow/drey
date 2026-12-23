// Starts the usual server for the Mac app, which holds the other end of stdin.
// When the app quits or crashes, stdin ends, and the server stops instead of staying behind.
process.stdin.on('end', () => process.kill(process.pid, 'SIGTERM')).resume();
import('../server/index.ts');
