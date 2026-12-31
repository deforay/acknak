import assert from 'node:assert/strict';
import { once } from 'node:events';
import * as net from 'node:net';
import { afterEach, describe, it } from 'node:test';
import { SimulatedInstrument } from '../src/core/instrument';
import { astmParts, hl7Parts } from '../src/core/wire';
import type { ConnectionState, LogEntry, Protocol } from '../src/shared';

const ASTM = astmParts('H|\\^&\nO|1|S1\nR|1|x|5\nL|1', { withChecksum: true });
const HL7 = hl7Parts('MSH|^~\\&|A||||||OUL^R22|M1|P\nOBX|1');
const closers: (() => void)[] = [];
afterEach(() => { closers.splice(0).forEach(close => close()); });

/** A tool that answers as `reply` says. An undefined reply is no answer. */
async function tool(reply: (data: string, count: number) => string | undefined) {
  const seen: string[] = [];
  const server = net.createServer(socket => {
    socket.on('error', () => {});
    socket.on('data', data => {
      seen.push(data.toString('latin1'));
      const answer = reply(data.toString('latin1'), seen.length);
      if (answer !== undefined) socket.write(answer, 'latin1');
    });
    closers.push(() => socket.destroy());
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  closers.push(() => server.close());
  return { seen, port: (server.address() as net.AddressInfo).port };
}

async function until(instrument: SimulatedInstrument, state: ConnectionState) {
  while (instrument.state !== state) await once(instrument, 'state');
}

async function connected(port: number, times = {}, protocol: Protocol = 'hl7') {
  const instrument = new SimulatedInstrument({ answerMs: 300, reconnectMs: 30, pieceMs: 0, ...times });
  instrument.protocol = protocol;
  const log: LogEntry[] = [];
  instrument.on('log', entry => log.push(entry));
  closers.push(() => instrument.stop());
  instrument.start({ mode: 'client', host: '127.0.0.1', port });
  await until(instrument, 'connected');
  return { instrument, log };
}

const answerAstm = (data: string) => data === '\x04' ? undefined : '\x06';
const answerHl7 = (code: string, id = 'M1') => () => `\x0bMSH|^~\\&|T\rMSA|${code}|${id}\r\x1c\r`;

describe('a simulated instrument', () => {
  it('sends an ASTM message part by part', async () => {
    const { port, seen } = await tool(answerAstm);
    const { instrument } = await connected(port, {}, 'astm-checksum');
    assert.deepEqual(await instrument.send(ASTM), { ok: true, text: 'The LIS accepted all parts of the message.' });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(seen, ASTM.map(({ bytes }) => bytes.toString('latin1')));
  });

  it('sends a part again after NAK, and stops after 6 times', async () => {
    const once = await tool((data, count) => data === '\x04' ? undefined : count === 2 ? '\x15' : '\x06');
    const first = await connected(once.port, {}, 'astm-checksum');
    assert.equal((await first.instrument.send(ASTM)).ok, true);
    assert.equal(once.seen[1], once.seen[2]);

    const always = await tool(data => data === '\x05' ? '\x06' : '\x15');
    const second = await connected(always.port, {}, 'astm-checksum');
    assert.match((await second.instrument.send(ASTM)).text, /refused the same part 6 times/);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual([always.seen.length, always.seen.at(-1)], [8, '\x04']);
  });

  it('sends one wrong checksum, and says when the LIS accepts it', async () => {
    const strict = await tool((data, count) => data === '\x04' ? undefined : count === 2 ? '\x15' : '\x06');
    const first = await connected(strict.port, {}, 'astm-checksum');
    assert.equal((await first.instrument.send(ASTM, 'checksum')).ok, true);
    assert.notEqual(strict.seen[1], strict.seen[2]);

    const loose = await tool(answerAstm);
    const second = await connected(loose.port, {}, 'astm-checksum');
    assert.deepEqual(await second.instrument.send(ASTM, 'checksum'), { ok: false, text: 'The LIS accepted a frame with a wrong checksum.' });
  });

  it('does not count a late answer to EOT for the next part', async () => {
    // Accepts all, but refuses the wrong frame, and answers EOT late
    let wrong = false;
    const server = net.createServer(socket => socket.on('error', () => {}).on('data', data => {
      const text = data.toString('latin1');
      if (text === '\x04') { setTimeout(() => socket.write('\x06'), 40); return; }
      const refused = wrong && text[0] === '\x02';
      if (refused) wrong = false;
      socket.write(refused ? '\x15' : '\x06');
    })).listen(0, '127.0.0.1');
    await once(server, 'listening');
    closers.push(() => server.close());
    const { instrument } = await connected((server.address() as net.AddressInfo).port, {}, 'astm-checksum');
    assert.equal((await instrument.send(ASTM)).ok, true);
    wrong = true;
    assert.deepEqual(await instrument.send(ASTM, 'checksum'), { ok: true, text: 'The LIS accepted all parts of the message.' });
  });

  it('reads the HL7 answer: accepted, refused, or for another message', async () => {
    const results = await Promise.all([answerHl7('AA'), answerHl7('AR'), answerHl7('AA', 'M9')].map(async reply => {
      const { port } = await tool(reply);
      return (await connected(port)).instrument.send(HL7);
    }));
    assert.deepEqual(results.map(({ text }) => text), [
      'The LIS accepted the message.', 'The LIS did not accept the message (AR).', 'The answer is for another message: M9 and not M1.'
    ]);
  });

  it('says that no answer came, and can send again after it', async () => {
    let silent = true;
    const { port } = await tool(() => silent ? undefined : answerHl7('AA')());
    const { instrument } = await connected(port);
    assert.match((await instrument.send(HL7)).text, /did not answer in 0.3 seconds/);
    silent = false;
    assert.equal((await instrument.send(HL7)).ok, true);
  });

  it('sends in small pieces, and two times', async () => {
    let received = '';
    const { port } = await tool(data => { received += data; return data.includes('\x1c') ? answerHl7('AA')() : undefined; });
    const { instrument } = await connected(port, { pieceMs: 2 });
    assert.equal((await instrument.send(HL7, 'pieces')).ok, true);
    assert.equal((await instrument.send(HL7, 'twice')).ok, true);
    assert.equal(received, HL7[0].bytes.toString().repeat(3));
  });

  it('closes the connection in the middle, connects again, and refuses to send while it is not connected', async () => {
    const { port, seen } = await tool(answerAstm);
    const { instrument } = await connected(port, {}, 'astm-checksum');
    assert.equal((await instrument.send(ASTM, 'stop')).ok, true);
    assert.equal(instrument.state, 'waiting');
    assert.equal((await instrument.send(ASTM)).text, 'The analyzer is not connected.');
    assert.ok(!seen.includes('\x04'));
    await until(instrument, 'connected');
    assert.equal((await instrument.send(ASTM)).ok, true);
  });

  it('tells one time that no program answers, and connects when the LIS starts', async () => {
    const free = await tool(answerAstm);
    closers.splice(0).forEach(close => close());
    await new Promise(resolve => setTimeout(resolve, 20));
    const instrument = new SimulatedInstrument({ reconnectMs: 10 });
    closers.push(() => instrument.stop());
    const log: LogEntry[] = [];
    instrument.on('log', entry => log.push(entry));
    instrument.start({ mode: 'client', host: '127.0.0.1', port: free.port });
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.equal(log.filter(({ kind }) => kind === 'problem').length, 1);
    const server = net.createServer(socket => closers.push(() => socket.destroy())).listen(free.port, '127.0.0.1');
    closers.push(() => server.close());
    await until(instrument, 'connected');
  });

  it('waits for the LIS as a server, and says when the port is used', async () => {
    const { port } = await tool(answerAstm);
    const instrument = new SimulatedInstrument();
    instrument.protocol = 'astm-checksum';
    closers.push(() => instrument.stop());
    const log: LogEntry[] = [];
    instrument.on('log', entry => log.push(entry));
    instrument.start({ mode: 'server', host: '127.0.0.1', port });
    await until(instrument, 'stopped');
    assert.match(log.at(-1)!.text, /is used by another program/);

    closers.splice(0, 2).forEach(close => close());
    closers.push(() => instrument.stop());
    await new Promise(resolve => setTimeout(resolve, 20));
    instrument.start({ mode: 'server', host: '127.0.0.1', port });
    await new Promise(resolve => setTimeout(resolve, 20));
    const client = net.connect(port, '127.0.0.1');
    client.on('data', data => { const answer = answerAstm(data.toString('latin1')); if (answer) client.write(answer); });
    closers.push(() => client.destroy());
    await until(instrument, 'connected');
    assert.equal((await instrument.send(ASTM)).ok, true);
    client.destroy();
    await until(instrument, 'waiting');
  });

  it('runs ten instruments at the same time, each with its own answers', async () => {
    const { port } = await tool(data => `\x0bMSA|AA|${/MSH.*?\|(M\d+)\|/.exec(data)![1]}\r\x1c\r`);
    const outcomes = await Promise.all(Array.from({ length: 10 }, async (_, index) => {
      const { instrument } = await connected(port);
      return instrument.send(hl7Parts(`MSH|^~\\&|A||||||OUL^R22|M${index}|P`));
    }));
    assert.ok(outcomes.every(({ ok }) => ok));
  });
});
