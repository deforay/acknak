import assert from 'node:assert/strict';
import { once } from 'node:events';
import * as net from 'node:net';
import { describe, it } from 'node:test';
import { checkPlace, freePort, portProblem } from '../src/core/address';

const place = (id: string, mode: 'client' | 'server', port = 5001, host = '127.0.0.1') => ({ id, name: `Name ${id}`, role: 'analyzer' as const, mode, host, port });

describe('address and port', () => {
  it('refuses two servers on one port, also when one waits on every address', () => {
    assert.match(checkPlace(place('b', 'server'), [place('a', 'server')]).problem!, /^Name a waits on port 5001 already/);
    assert.ok(checkPlace(place('b', 'server', 5001, '0.0.0.0'), [place('a', 'server')]).problem);
    assert.ok(checkPlace(place('b', 'server', 5001, 'localhost'), [place('a', 'server')]).problem);
    assert.deepEqual(checkPlace(place('b', 'server', 5002), [place('a', 'server')]), {});
    assert.deepEqual(checkPlace(place('b', 'server', 5001, '10.0.0.2'), [place('a', 'server', 5001, '10.0.0.3')]), {});
  });

  it('allows a client and a server with the same port, and its own old settings', () => {
    assert.deepEqual(checkPlace(place('b', 'client'), [place('a', 'server')]), {});
    assert.deepEqual(checkPlace(place('a', 'server'), [place('a', 'server')]), {});
  });

  it('refuses a second client for a server of AckNak, and warns for another program', () => {
    assert.match(checkPlace(place('c', 'client'), [place('a', 'server'), place('b', 'client')]).problem!, /takes one connection at a time/);
    const far = checkPlace(place('c', 'client', 5001, '10.9.8.7'), [place('b', 'client', 5001, '10.9.8.7')]);
    assert.equal(far.problem, undefined);
    assert.match(far.warning!, /same address and port/);
  });

  it('refuses an address that cannot be correct', () => {
    for (const host of ['300.1.1.1', '192.168.1', '5']) assert.match(checkPlace(place('a', 'client', 5001, host), []).problem!, /not a correct IP address/);
    assert.match(checkPlace(place('a', 'client', 5001, '0.0.0.0'), []).problem!, /only for a TCP server/);
    for (const host of ['192.168.1.20', 'lis-server.local', '::1']) assert.deepEqual(checkPlace(place('a', 'client', 5001, host), []), {});
  });

  it('says why a server cannot wait, and finds the next free port', async () => {
    const server = net.createServer().listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as net.AddressInfo;
    assert.match(await portProblem('127.0.0.1', port), /Another program on this computer uses port/);
    assert.ok(await freePort(port) > port);
    await new Promise(resolve => server.close(resolve));
    assert.equal(await portProblem('127.0.0.1', port), '');
    assert.match(await portProblem('192.0.2.1', port), /not an address of this computer/);
  });
});
