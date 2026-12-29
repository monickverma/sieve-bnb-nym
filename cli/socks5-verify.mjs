#!/usr/bin/env node
/**
 * Sieve CLI — Fail-Closed RFC 1928 SOCKS5h Adapter for BNB Chain over Nym Mixnet
 *
 * Designed for use with `nym-socks5-client` (default 127.0.0.1:1080).
 * - Zero local DNS leaks: sends target hostnames using SOCKS5 ATYP 0x03 (DOMAINNAME)
 *   so DNS resolution happens exclusively inside the Nym Network Requester exit node.
 * - Strict Fail-Closed: if the local SOCKS5 proxy is unreachable, refuses to dial
 *   BNB Chain RPC endpoints directly over clearnet and exits with code 2.
 */

import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { URL } from 'node:url';

export class FailClosedSocks5Error extends Error {
  constructor(message, code = 'NYM_SOCKS5_UNREACHABLE') {
    super(message);
    this.name = 'FailClosedSocks5Error';
    this.code = code;
  }
}

/**
 * Builds an RFC 1928 SOCKS5 CONNECT frame with ATYP 0x03 (DOMAINNAME)
 * so the target hostname is resolved strictly at the remote Nym exit node (SOCKS5h).
 */
export function buildSocks5hConnectFrame(host, port) {
  const hostBuf = Buffer.from(host, 'utf8');
  if (hostBuf.length === 0 || hostBuf.length > 255) {
    throw new FailClosedSocks5Error(`Invalid target hostname length: ${hostBuf.length}`, 'INVALID_HOST');
  }
  const frame = Buffer.alloc(4 + 1 + hostBuf.length + 2);
  frame[0] = 0x05; // VER = SOCKS5
  frame[1] = 0x01; // CMD = CONNECT
  frame[2] = 0x00; // RSV
  frame[3] = 0x03; // ATYP = DOMAINNAME (prevents local DNS leaks)
  frame[4] = hostBuf.length;
  hostBuf.copy(frame, 5);
  frame.writeUInt16BE(port, 5 + hostBuf.length);
  return frame;
}

/**
 * Opens a raw TCP tunnel through a local SOCKS5h proxy (e.g., nym-socks5-client)
 * and fails closed if the proxy refuses or times out.
 */
export function dialViaSocks5h({ proxyHost = '127.0.0.1', proxyPort = 1080, targetHost, targetPort = 443, timeoutMs = 15000 }) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: proxyHost, port: proxyPort });
    let stage = 'greeting';
    let buffer = Buffer.alloc(0);

    const timer = setTimeout(() => {
      socket.destroy();
      reject(
        new FailClosedSocks5Error(
          `Fail-closed: Nym SOCKS5h proxy at ${proxyHost}:${proxyPort} timed out after ${timeoutMs}ms. Direct clearnet dial was blocked.`,
          'SOCKS5_TIMEOUT'
        )
      );
    }, timeoutMs);

    const fail = (err) => {
      clearTimeout(timer);
      socket.destroy();
      reject(err);
    };

    socket.on('error', (err) => {
      fail(
        new FailClosedSocks5Error(
          `Fail-closed: Could not reach Nym SOCKS5h proxy at ${proxyHost}:${proxyPort} (${err.code || err.message}). Clearnet fallback is disabled.`,
          'NYM_SOCKS5_UNREACHABLE'
        )
      );
    });

    socket.on('connect', () => {
      // SOCKS5 Greeting: VER=5, NMETHODS=1, METHOD=0x00 (No Auth)
      socket.write(Buffer.from([0x05, 0x01, 0x00]));
    });

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);

      if (stage === 'greeting' && buffer.length >= 2) {
        const ver = buffer[0];
        const method = buffer[1];
        if (ver !== 0x05 || method !== 0x00) {
          return fail(
            new FailClosedSocks5Error(
              `Fail-closed: Unexpected SOCKS5 greeting response (ver=${ver}, method=${method}).`,
              'SOCKS5_HANDSHAKE_FAILED'
            )
          );
        }
        buffer = buffer.subarray(2);
        stage = 'connect';
        socket.write(buildSocks5hConnectFrame(targetHost, targetPort));
        return;
      }

      if (stage === 'connect' && buffer.length >= 4) {
        const ver = buffer[0];
        const rep = buffer[1];
        const atyp = buffer[3];
        let expectedLen = 4;
        if (atyp === 0x01) expectedLen += 4 + 2;
        else if (atyp === 0x04) expectedLen += 16 + 2;
        else if (atyp === 0x03) {
          if (buffer.length < 5) return;
          expectedLen += 1 + buffer[4] + 2;
        }
        if (buffer.length < expectedLen) return;

        if (ver !== 0x05 || rep !== 0x00) {
          return fail(
            new FailClosedSocks5Error(
              `Fail-closed: Nym SOCKS5h proxy rejected CONNECT to ${targetHost}:${targetPort} (REP=0x${rep.toString(16)}).`,
              'SOCKS5_CONNECT_REJECTED'
            )
          );
        }

        clearTimeout(timer);
        socket.removeAllListeners('data');
        socket.removeAllListeners('error');
        resolve(socket);
      }
    });
  });
}

/**
 * Sends an HTTPS JSON-RPC POST request strictly through the Nym SOCKS5h tunnel.
 */
export async function bnbRpcOverSocks5h({
  rpcUrl = 'https://bsc-dataseed.bnbchain.org/',
  method = 'eth_blockNumber',
  params = [],
  proxyHost = '127.0.0.1',
  proxyPort = 1080,
  timeoutMs = 20000,
}) {
  const parsed = new URL(rpcUrl);
  if (parsed.protocol !== 'https:') {
    throw new FailClosedSocks5Error('Fail-closed: Only HTTPS BNB Chain RPC endpoints are permitted.', 'INSECURE_PROTOCOL');
  }

  const targetHost = parsed.hostname;
  const targetPort = parsed.port ? Number(parsed.port) : 443;
  const path = `${parsed.pathname || '/'}${parsed.search || ''}`;
  const payload = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });

  const startedAt = Date.now();
  const rawSocket = await dialViaSocks5h({ proxyHost, proxyPort, targetHost, targetPort, timeoutMs });

  return new Promise((resolve, reject) => {
    const tlsSocket = tls.connect(
      {
        socket: rawSocket,
        servername: targetHost,
        minVersion: 'TLSv1.2',
      },
      () => {
        const req = [
          `POST ${path} HTTP/1.1`,
          `Host: ${targetHost}`,
          'Content-Type: application/json',
          `Content-Length: ${Buffer.byteLength(payload)}`,
          'Connection: close',
          '',
          payload,
        ].join('\r\n');
        tlsSocket.write(req);
      }
    );

    const chunks = [];
    tlsSocket.on('data', (c) => chunks.push(c));
    tlsSocket.on('error', (err) => reject(new FailClosedSocks5Error(`TLS over SOCKS5h failed: ${err.message}`, 'TLS_ERROR')));
    tlsSocket.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const sep = raw.indexOf('\r\n\r\n');
      const bodyStr = sep >= 0 ? raw.slice(sep + 4) : raw;
      const elapsedMs = Date.now() - startedAt;
      try {
        const parsedBody = JSON.parse(bodyStr.trim());
        const receipt = {
          transport: 'nym-socks5h-rfc1928',
          proxy: `${proxyHost}:${proxyPort}`,
          dnsMode: 'remote-atyp-0x03',
          rpcHost: targetHost,
          method,
          latencyMs: elapsedMs,
          result: parsedBody.result ?? null,
          timestamp: new Date().toISOString(),
        };
        const digest = crypto.createHash('sha256').update(JSON.stringify(receipt)).digest('hex');
        resolve({ ...receipt, sha256: digest });
      } catch (parseErr) {
        reject(new FailClosedSocks5Error(`Could not parse JSON-RPC response: ${parseErr.message}`, 'PARSE_ERROR'));
      }
    });
  });
}

// CLI entrypoint
if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('socks5-verify.mjs')) {
  const args = process.argv.slice(2);
  const proxyArg = args.find((a) => a.startsWith('--proxy='))?.split('=')[1] || '127.0.0.1:1080';
  const rpcUrl = args.find((a) => a.startsWith('--rpc='))?.split('=')[1] || 'https://bsc-dataseed.bnbchain.org/';
  const method = args.find((a) => a.startsWith('--method='))?.split('=')[1] || 'eth_blockNumber';
  const [proxyHost, portStr] = proxyArg.split(':');
  const proxyPort = Number(portStr || 1080);

  bnbRpcOverSocks5h({ rpcUrl, method, proxyHost, proxyPort })
    .then((receipt) => {
      console.log(JSON.stringify({ status: 'VERIFIED_MIXNET_CALL', receipt }, null, 2));
      process.exit(0);
    })
    .catch((err) => {
      console.error(
        JSON.stringify(
          {
            status: 'FAIL_CLOSED_BLOCKED',
            code: err.code || 'UNKNOWN',
            message: err.message,
            clearnetFallbackAttempted: false,
          },
          null,
          2
        )
      );
      process.exit(2);
    });
}
