import * as net from 'node:net';
import { networkInterfaces } from 'node:os';
import type { AddressCheck, InstrumentSettings } from '../shared';

type Place = Pick<InstrumentSettings, 'id' | 'name' | 'role' | 'mode' | 'host' | 'port'>;
const EVERY = ['0.0.0.0', '::'];
const plain = (host: string) => host.toLowerCase() === 'localhost' ? '127.0.0.1' : host.toLowerCase();
const overlaps = (one: string, other: string) => plain(one) === plain(other) || EVERY.includes(one) || EVERY.includes(other);

/** The addresses of this computer in its networks. */
export function ownAddresses(): string[] {
  return Object.values(networkInterfaces()).flatMap(list => list ?? []).filter(({ family, internal }) => family === 'IPv4' && !internal).map(({ address }) => address);
}

/** Finds settings that cannot work together. A client and a server with the same port are correct: so they find each other. */
export function checkPlace(place: Place, all: Place[]): AddressCheck {
  const { host, port, mode } = place;
  if (/^[\d.]+$/.test(host) && !net.isIPv4(host)) return { problem: `${host} is not a correct IP address. It needs four numbers from 0 to 255, for example 192.168.1.20.` };
  if (mode === 'client' && EVERY.includes(host)) return { problem: `${host} is only for a TCP server. Enter the address of the other side.` };
  const others = all.filter(other => other.id !== place.id && other.port === port);
  const servers = others.filter(other => other.mode === 'server');
  if (mode === 'server') {
    const same = servers.find(other => overlaps(other.host, host));
    return same ? { problem: `${same.name} waits on port ${port} already. Two TCP servers cannot use the same port.` } : {};
  }
  const same = others.find(other => other.mode === 'client' && plain(other.host) === plain(host));
  if (!same) return {};
  const own = [...EVERY, '127.0.0.1', ...ownAddresses()].includes(plain(host)) && servers.find(other => overlaps(other.host, plain(host)));
  if (own) return { problem: `${same.name} connects to ${own.name} on port ${port} already. ${own.name} takes one connection at a time.` };
  return { warning: `${same.name} uses the same address and port. This works only if the other side takes several connections on one port.` };
}

/** Says why a server cannot wait on this address and port. Empty when it can. */
export async function portProblem(host: string, port: number): Promise<string> {
  const server = net.createServer();
  const code = await new Promise<string>(resolve => server.once('error', (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message)).listen(port, host, () => resolve('')));
  if (!code) {
    await new Promise(resolve => server.close(resolve));
    return '';
  }
  if (code === 'EADDRINUSE') return `Another program on this computer uses port ${port} already. Choose another port.`;
  if (code === 'EADDRNOTAVAIL' || code === 'ENOTFOUND') return `${host} is not an address of this computer. A TCP server can wait only on its own address.`;
  if (code === 'EACCES') return `This computer does not allow port ${port}. Choose a port above 1024.`;
  return `AckNak cannot wait on ${host}, port ${port} (${code}).`;
}

/** The first port from this one on that no program uses. */
export async function freePort(from: number): Promise<number> {
  for (let port = from; port < from + 100 && port < 65536; port++) if (!await portProblem('127.0.0.1', port)) return port;
  return from;
}
