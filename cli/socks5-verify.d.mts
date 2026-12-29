export class FailClosedSocks5Error extends Error {
  code: string;
}

export function buildSocks5hConnectFrame(
  host: string,
  port: number
): Uint8Array & { readUInt16BE: (offset: number) => number };

export function dialViaSocks5h(opts: {
  proxyHost?: string;
  proxyPort?: number;
  targetHost: string;
  targetPort?: number;
  timeoutMs?: number;
}): Promise<unknown>;
