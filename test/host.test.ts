import assert from 'node:assert/strict';
import { once } from 'node:events';
import * as net from 'node:net';
import { afterEach, describe, it } from 'node:test';
import { SimulatedHost } from '../src/core/host';
import { SimulatedInstrument } from '../src/core/instrument';
import { orderedIn, ordersFor, requestedIn, requestMessage } from '../src/core/orders';
import { INSTRUMENT_TYPES, sampleMessage } from '../src/core/samples';
import { stepOf } from '../src/core/steps';
import { astmParts, hl7Parts, linesOf } from '../src/core/wire';
import type { HowToAnswer, LogEntry, Protocol } from '../src/shared';

const closers: (() => void)[] = [];
afterEach(() => { closers.splice(0).forEach(close => close()); });
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function freePort(): Promise<number> {
  const server = net.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as net.AddressInfo;
  await new Promise(resolve => server.close(resolve));
  return port;
}

/** An AckNak host and an AckNak analyzer that are connected with each other. */
async function pair(protocol: Protocol, answer: HowToAnswer = 'normal', hostIsServer = true) {
  const port = await freePort();
  const host = new SimulatedHost({ reconnectMs: 20, lateMs: 120 });
  const analyzer = new SimulatedInstrument({ answerMs: 400, reconnectMs: 20, pieceMs: 0, settleMs: 20, againMs: 40 });
  closers.push(() => host.stop(), () => analyzer.stop());
  host.protocol = protocol;
  host.answer = answer;
  const received: string[] = [];
  const log: LogEntry[] = [];
  host.on('message', text => received.push(text));
  host.on('log', entry => log.push(entry));
  const address = { host: '127.0.0.1', port };
  host.start({ ...address, mode: hostIsServer ? 'server' : 'client' });
  analyzer.start({ ...address, mode: hostIsServer ? 'client' : 'server' });
  const ready = async () => { while (host.state !== 'connected' || analyzer.state !== 'connected') await pause(5); };
  await ready();
  return { host, analyzer, received, log, ready };
}

const ASTM = 'H|\\^&|||x\nP|1\nO|1|S1\nR|1|^^^HIV|1250\nL|1|N';
const HL7 = 'MSH|^~\\&|A|B|C|D|20260101||OUL^R22|M1|P|2.5.1\nSPM|1|S1\nOBX|1|ST|T||5';
const partsOf = (protocol: Protocol, text = protocol === 'hl7' ? HL7 : ASTM) =>
  protocol === 'hl7' ? hl7Parts(text) : astmParts(text, { withChecksum: protocol === 'astm-checksum' });
const PROTOCOLS: Protocol[] = ['hl7', 'astm-checksum', 'astm-nonchecksum'];

describe('AckNak as host', () => {
  it('receives the sample messages of every type, as server and as client', async () => {
    await Promise.all(PROTOCOLS.flatMap(protocol => [true, false].map(async hostIsServer => {
      const { analyzer, received } = await pair(protocol, 'normal', hostIsServer);
      for (const type of INSTRUMENT_TYPES.filter(({ protocols }) => protocols.includes(protocol))) {
        const text = sampleMessage(type.id, protocol, { sampleId: 'É-1', count: 1, test: type.tests[0].name, result: type.tests[0].results[0], time: new Date() });
        const parts = protocol === 'hl7' ? hl7Parts(text) : astmParts(text, { withChecksum: protocol === 'astm-checksum', fillsFrames: type.fillsFrames });
        for (const how of ['normal', 'pieces'] as const) {
          received.length = 0;
          assert.equal((await analyzer.send(parts, how)).ok, true, type.id);
          await pause(15);
          assert.deepEqual(received.map(linesOf), [linesOf(text)], type.id);
        }
      }
    })));
  });

  it('refuses a wrong checksum, and takes the correct frame after it', async () => {
    const { analyzer, received, log } = await pair('astm-checksum');
    assert.equal((await analyzer.send(partsOf('astm-checksum'), 'checksum')).ok, true);
    await pause(15);
    assert.deepEqual(received, [ASTM]);
    assert.match(log.find(({ kind }) => kind === 'problem')!.text, /^The checksum is \w\w, but \w\w is correct\.$/);
  });

  it('refuses a wrong frame number, and takes the correct frame after it', async () => {
    for (const protocol of ['astm-checksum', 'astm-nonchecksum'] as const) {
      const { analyzer, received, log } = await pair(protocol);
      assert.equal((await analyzer.send(partsOf(protocol), 'number')).ok, true);
      await pause(15);
      assert.deepEqual(received, [ASTM]);
      assert.equal(log.find(({ kind }) => kind === 'problem')!.text, 'The frame number is 4, but 1 is correct.');
    }
  });

  it('names the event of an HL7 message in the answer, as the message does', async () => {
    const { analyzer, log } = await pair('hl7');
    for (const type of ['ORU^R01', 'OUL^R22^OUL_R22', 'ORU']) await analyzer.send(partsOf('hl7', HL7.replace('OUL^R22', type)));
    assert.deepEqual(log.filter(({ kind }) => kind === 'sent').map(({ text }) => text.split('|')[8]), ['ACK^R01', 'ACK^R22^ACK', 'ACK']);
  });

  it('refuses one time, or always', async () => {
    for (const protocol of PROTOCOLS) {
      const one = await pair(protocol, 'refuse-once');
      const first = await one.analyzer.send(partsOf(protocol));
      // ASTM sends the refused frame again. An HL7 message is sent again by a person.
      assert.equal(first.ok, protocol !== 'hl7');
      if (protocol === 'hl7') assert.equal((await one.analyzer.send(partsOf(protocol))).ok, true);
      await pause(15);
      assert.equal(one.received.length, 1);

      const always = await pair(protocol, 'refuse');
      assert.equal((await always.analyzer.send(partsOf(protocol))).ok, false);
      await pause(15);
      assert.deepEqual(always.received, []);
    }
  });

  it('answers late, never, or closes the connection', async () => {
    for (const protocol of ['hl7', 'astm-checksum'] as const) {
      const late = await pair(protocol, 'late');
      const start = Date.now();
      assert.equal((await late.analyzer.send(partsOf(protocol))).ok, true);
      assert.ok(Date.now() - start >= 115);
      const silent = await pair(protocol, 'silent');
      assert.match((await silent.analyzer.send(partsOf(protocol))).text, /did not answer/);
      const close = await pair(protocol, 'close');
      assert.match((await close.analyzer.send(partsOf(protocol))).text, /connection closed/);
      close.host.answer = 'normal';
      await close.ready();
      assert.equal((await close.analyzer.send(partsOf(protocol))).ok, true);
    }
  });

  it('forgets half a message when the connection breaks', async () => {
    for (const protocol of PROTOCOLS) {
      const { analyzer, received, log, ready } = await pair(protocol);
      await analyzer.send(partsOf(protocol), 'stop');
      await pause(30);
      await ready();
      assert.ok(log.some(({ text }) => /in the middle of a message/.test(text)), protocol);
      assert.deepEqual(await analyzer.send(partsOf(protocol)), { ok: true, text: protocol === 'hl7' ? 'The LIS accepted the message.' : 'The LIS accepted all parts of the message.' });
      await pause(15);
      assert.deepEqual(received, [protocol === 'hl7' ? HL7 : ASTM]);
    }
  });

  it('drops a message without an end, and reads the next one', async () => {
    const { analyzer, received, log } = await pair('hl7');
    const [part] = partsOf('hl7');
    const twice = Buffer.concat([part.bytes.subarray(0, 40), part.bytes]);
    assert.equal((await analyzer.send([{ ...part, bytes: twice }])).ok, true);
    await pause(15);
    assert.deepEqual(received, [HL7]);
    assert.ok(log.some(({ text }) => /has no end/.test(text)));
  });

  it('stays fast and small when a sender sends far too much', async () => {
    // Slow reading takes minutes here, and the time limit of the tests stops it
    stepOf(Buffer.alloc(2_000_000, 0x0b));
    const hl7 = await pair('hl7');
    await hl7.analyzer.send([{ bytes: Buffer.alloc(11 * 1024 * 1024, 0x0b), answer: 'hl7' }]);
    while (!hl7.log.some(({ text }) => /longer than 10 MB/.test(text))) await pause(10);
    // One message in many correct frames
    const astm = await pair('astm-nonchecksum');
    const frame = (number: number) => ({ bytes: Buffer.from(`\x02${number % 8}${'x'.repeat(1024 * 1024)}\x17\r\n`), answer: 'astm' as const });
    await astm.analyzer.send([{ bytes: Buffer.from([5]), answer: 'astm' }, ...Array.from({ length: 11 }, (_, index) => frame(index + 1))]);
    while (!astm.log.some(({ text }) => /longer than 10 MB/.test(text))) await pause(10);
    assert.deepEqual([hl7.received, astm.received], [[], []]);
  });

  it('counts a frame one time when it comes again', async () => {
    const { analyzer, received } = await pair('astm-checksum');
    const parts = partsOf('astm-checksum');
    await analyzer.send([...parts.slice(0, 4), parts[3], ...parts.slice(4)]);
    await pause(15);
    assert.deepEqual(received, [ASTM]);
  });

  it('says when the analyzer uses the other protocol', async () => {
    const hl7 = await pair('hl7');
    await hl7.analyzer.send(partsOf('astm-checksum'));
    assert.equal(hl7.log.find(({ text }) => text === 'This looks like ASTM, but this host uses HL7.')?.suggested, 'astm-checksum');
    const astm = await pair('astm-checksum');
    await astm.analyzer.send(partsOf('hl7'));
    assert.equal(astm.log.find(({ text }) => text === 'This looks like HL7, but this host uses ASTM.')?.suggested, 'hl7');
    assert.deepEqual([hl7.received, astm.received], [[], []]);
  });

  it('answers with the separators of the message, and refuses a message without MSH', async () => {
    const { analyzer, log } = await pair('hl7');
    const answers = () => log.filter(({ kind }) => kind === 'sent').map(({ text }) => text);
    await analyzer.send(hl7Parts('MSH$^~\\&$A$B$C$D$2026$$OUL^R22$M7$T$2.4\nOBX$1'));
    assert.match(answers()[0], /MSH\$\^~\\&\$ACKNAK\$\$A\$B\$\d{14}\$\$ACK\^R22\$ACK\d+\$T\$2\.4/);
    assert.match(answers()[0], /MSA\$AA\$M7/);
    await analyzer.send([{ bytes: Buffer.from('\x0bPID|1\r\x1c\r'), answer: 'hl7' }]);
    assert.match(answers()[1], /MSA\|AR/);
  });
});

describe('the steps in plain words', () => {
  const step = (text: string) => stepOf(Buffer.from(text));
  it('names control characters, frames and HL7 messages', () => {
    assert.equal(step('\x05'), 'ENQ Can I send?');
    assert.equal(step('\x15'), 'NAK Refused');
    assert.equal(step('\x024R|1|^^^HIV|1250\r\x03A1\r\n'), '4 Test result 1250');
    assert.equal(step('\x022ml|40\r\x0312\r\n'), '2 Next part of the message');
    assert.equal(step(`\x0b${HL7.replaceAll('\n', '\r')}\r\x1c\r`), 'Results, ID M1');
    assert.equal(step('\x0bMSH|^~\\&\rMSA|AR|M1\r\x1c\r'), 'AR Answer: refused');
    assert.equal(step('\x024R|1|half'), '');
  });
});

describe('test orders', () => {
  const request = (sampleId: string, count = 1) => astmParts(requestMessage(sampleId, count), { withChecksum: true });
  /** A connected pair that keeps what the analyzer receives */
  async function withOrders(answer: HowToAnswer = 'normal') {
    const both = await pair('astm-checksum', answer);
    both.analyzer.protocol = 'astm-checksum';
    both.host.orders = [{ sampleId: 'S-1', tests: ['HIVVL', 'HBV'] }, { sampleId: 'S-2', tests: ['HCV'] }];
    const orders: string[] = [];
    const said: string[] = [];
    both.analyzer.on('message', text => orders.push(text));
    both.analyzer.on('log', ({ text }) => said.push(text));
    const until = async (count: number) => { while (orders.length < count) await pause(5); };
    return { ...both, orders, said, until };
  }

  it('answers the question for one sample, for a range and for all samples', async () => {
    const { analyzer, orders, said, until } = await withOrders();
    assert.equal((await analyzer.send(request('S-1'))).ok, true);
    await until(1);
    assert.deepEqual(orderedIn(orders[0]), [{ sampleId: 'S-1', tests: ['HIVVL', 'HBV'] }]);
    assert.match(orders[0], /\nL\|1\|F$/);
    assert.ok(said.includes('The analyzer received orders: S-1 (HIVVL, HBV).'));
    await analyzer.send(request('S-1', 3), 'normal', true);
    await until(2);
    assert.deepEqual(orderedIn(orders[1]).map(({ sampleId }) => sampleId), ['S-1', 'S-2']);
    await analyzer.send(astmParts('H|\\^&\nQ|1|ALL\nL|1', { withChecksum: true }), 'normal', true);
    await until(3);
    assert.equal(orderedIn(orders[2]).length, 2);
  });

  it('says that a sample has no order', async () => {
    const { analyzer, orders, said, until } = await withOrders();
    await analyzer.send(request('S-9'));
    await until(1);
    assert.deepEqual(orderedIn(orders[0]), []);
    assert.ok(said.includes('The LIS has no order for this sample.'));
  });

  it('sends orders without a question, and still receives results after it', async () => {
    const { host, analyzer, orders, received, until } = await withOrders();
    assert.deepEqual(await host.sendOrders(), { ok: true, text: 'The analyzer accepted all parts of the message.' });
    await until(1);
    assert.equal(orderedIn(orders[0]).length, 2);
    assert.equal((await analyzer.send(partsOf('astm-checksum'))).ok, true);
    await pause(15);
    assert.deepEqual(received, [ASTM]);
  });

  it('lets the analyzer go first when both send at the same moment', async () => {
    const { host, analyzer, orders, received, until } = await withOrders();
    const outcomes = await Promise.all([host.sendOrders(), analyzer.send(partsOf('astm-checksum'))]);
    assert.deepEqual(outcomes.map(({ ok }) => ok), [true, true]);
    await until(1);
    assert.deepEqual(received, [ASTM]);
    assert.equal(orders.length, 1);
  });

  it('finds the sample ID where different instruments write it', () => {
    const orders = [{ sampleId: 'S-1', tests: ['A'] }];
    for (const [header, field] of [['H|\\^&', '^S-1'], ['H|\\^&', 'S-1'], ['H|\\^&', 'PAT^S-1^3^12'], ['H|\\^&', '^^S-1^1^2'], ['H|@^\\', 'X@^S-1']]) {
      assert.deepEqual(ordersFor(orders, requestedIn(`${header}|||x\nQ|1|${field}||^^^ALL`)!), orders, field);
    }
    assert.equal(requestedIn(ASTM), null);
  });

  it('reads very many orders for one sample quickly', () => {
    const text = 'H|\\^&\n' + 'O|1|S-1||^^^A\n'.repeat(60_000);
    const start = performance.now();
    assert.equal(orderedIn(text)[0].tests.length, 60_000);
    // Copying the list again for each record takes many seconds
    assert.ok(performance.now() - start < 2_000);
  });

  it('closes the connection when an answer has no end', async () => {
    const server = net.createServer(socket => socket.on('error', () => {}).on('data', () => socket.write('x'.repeat(400 * 1024)))).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const analyzer = new SimulatedInstrument({ answerMs: 1_500, reconnectMs: 5_000 });
    closers.push(() => analyzer.stop(), () => server.close());
    analyzer.start({ mode: 'client', host: '127.0.0.1', port: (server.address() as net.AddressInfo).port });
    while (analyzer.state !== 'connected') await pause(5);
    assert.deepEqual(await analyzer.send(partsOf('hl7')), { ok: false, text: 'The connection closed before the LIS answered.' });
  });
});
