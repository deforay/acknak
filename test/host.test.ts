import assert from 'node:assert/strict';
import { once } from 'node:events';
import * as net from 'node:net';
import { afterEach, describe, it } from 'node:test';
import { SimulatedHost } from '../src/core/host';
import { SimulatedInstrument } from '../src/core/instrument';
import { readHl7 } from '../src/core/hl7';
import * as hl7Orders from '../src/core/hl7-orders';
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
  host.protocol = analyzer.protocol = protocol;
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
    assert.match(answers()[0], /MSH\$\^~\\&\$ACKNAK\$\$A\$B\$\d{14}\$\$ACK\^R22\$ACK[\d-]+\$T\$2\.4/);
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
  async function withOrders(answer: HowToAnswer = 'normal', protocol: Protocol = 'astm-checksum') {
    const both = await pair(protocol, answer);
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
    for (const [protocol, size] of [['astm-checksum', 400 * 1024], ['hl7', 11 * 1024 * 1024]] as const) {
      const server = net.createServer(socket => socket.on('error', () => {}).on('data', () => socket.write('x'.repeat(size)))).listen(0, '127.0.0.1');
      await once(server, 'listening');
      const analyzer = new SimulatedInstrument({ answerMs: 5_000, reconnectMs: 5_000 });
      analyzer.protocol = protocol;
      closers.push(() => analyzer.stop(), () => server.close());
      analyzer.start({ mode: 'client', host: '127.0.0.1', port: (server.address() as net.AddressInfo).port });
      while (analyzer.state !== 'connected') await pause(5);
      assert.deepEqual(await analyzer.send(partsOf(protocol)), { ok: false, text: 'The connection closed before the LIS answered.' });
    }
  });

  describe('with HL7', () => {
    const ask = (sampleId: string, count = 1) => hl7Parts(hl7Orders.requestMessage(sampleId, count));
    const segment = (text: string, type: string) => readHl7(text)!.segments.find(([name]) => name === type)!;
    /** What one side sent, as readable text */
    const sentBy = (side: SimulatedHost | SimulatedInstrument) => {
      const sent: string[] = [];
      side.on('log', ({ kind, text }: LogEntry) => { if (kind === 'sent') sent.push(text.replace(/<\w+>\n?/g, '\n').trim()); });
      return sent;
    };

    it('answers the question first, and then sends the orders', async () => {
      const { host, analyzer, orders, said, until } = await withOrders('normal', 'hl7');
      const [byHost, byAnalyzer] = [sentBy(host), sentBy(analyzer)];
      assert.deepEqual(await analyzer.send(ask('S-1')), { ok: true, text: 'The LIS accepted the message.' });
      await until(1);
      while (host.sending) await pause(5);
      assert.deepEqual(hl7Orders.orderedIn(orders[0]), [{ sampleId: 'S-1', tests: ['HIVVL', 'HBV'] }]);
      assert.ok(said.includes('The analyzer received orders: S-1 (HIVVL, HBV).'));
      const [question, accepted] = byAnalyzer;
      const [answer, order] = byHost;
      assert.deepEqual([segment(question, 'MSH')[9], segment(answer, 'MSH')[9], segment(order, 'MSH')[9], segment(accepted, 'MSH')[9]],
        ['QBP^Q11^QBP_Q11', 'RSP^K11^RSP_K11', 'OML^O33^OML_O33', 'ORL^O34^ORL_O42']);
      assert.deepEqual([question, answer, order, accepted].map(text => segment(text, 'MSH')[21]), ['LAB-27^IHE', 'LAB-27^IHE', 'LAB-28^IHE', 'LAB-28^IHE']);
      // The answer repeats the question and names it
      assert.deepEqual(segment(answer, 'QPD'), segment(question, 'QPD'));
      assert.deepEqual(segment(answer, 'QAK'), ['QAK', segment(question, 'QPD')[2], 'OK', 'WOS^Work Order Step^IHELAW']);
      assert.equal(segment(answer, 'MSA')[2], segment(question, 'MSH')[10]);
      // Each order has its own ID, and the analyzer accepts each of them
      const ids = readHl7(order)!.segments.filter(([type]) => type === 'OBR').map(fields => fields[2]);
      assert.equal(new Set(ids).size, 2);
      assert.deepEqual(readHl7(accepted)!.segments.filter(([type]) => type === 'ORC').map(fields => [fields[1], fields[2], fields[5]]), ids.map(id => ['OK', id, 'SC']));
    });

    it('says that a sample has no order', async () => {
      const { host, analyzer, orders, said, until } = await withOrders('normal', 'hl7');
      const byAnalyzer = sentBy(analyzer);
      await analyzer.send(ask('S-9'));
      await until(1);
      while (host.sending) await pause(5);
      assert.deepEqual([segment(orders[0], 'ORC')[1], segment(orders[0], 'SAC')[3], segment(orders[0], 'SPM')[11]], ['DC', 'S-9', 'U']);
      assert.ok(said.includes('The LIS has no order for this sample.'));
      assert.doesNotMatch(byAnalyzer[1], /^(SPM|ORC)/m);
    });

    it('takes orders while the analyzer still asks for more samples or sends results', async () => {
      const { host, analyzer, orders, received, until } = await withOrders('normal', 'hl7');
      assert.deepEqual(await analyzer.send(ask('S-1', 3)), { ok: true, text: 'The LIS accepted all 3 messages.' });
      await until(3);
      const outcomes = await Promise.all([host.sendOrders(), analyzer.send(partsOf('hl7'))]);
      assert.deepEqual(outcomes.map(({ text }) => text), ['The analyzer accepted all 2 messages.', 'The LIS accepted the message.']);
      assert.equal(received.at(-1), HL7);
      assert.deepEqual(orders.flatMap(hl7Orders.orderedIn).map(({ sampleId }) => sampleId), ['S-1', 'S-2', 'S-1', 'S-2']);
    });

    it('reads the question of a cobas 4800 and of a cobas 6800, and answers in their version', () => {
      const orders = [{ sampleId: 'S-1', tests: ['HIV'] }];
      const questions = [
        'MSH|^~\\&|cobas 4800 software|LAB|LIS|LIS|20260613120846+0100||QBP^Q11^QBP_Q11|M1|P|2.5.1|||ER|AL||UNICODE UTF-8|||LAB-27^IHE\nQPD|WOS^Work Order Step^IHELAW|M1-WOS|S-1\nRCP|I||R^^HL70394',
        'MSH|^~\\&|COBAS6800/8800||LIS||20260308152752||QBP^Q11|M2|P|2.5||||||ASCII\nQPD|WOS^Work Order Step^IHE_LABTF||S-1|||'
      ];
      const answers = questions.map(question => {
        const asked = hl7Orders.requestedIn(question)!;
        return hl7Orders.orderMessage(ordersFor(orders, asked), asked);
      });
      assert.deepEqual(answers.map(hl7Orders.orderedIn), [orders, orders]);
      assert.deepEqual(answers.map(text => segment(text, 'MSH')[12]), ['2.5.1', '2.5']);
    });

    it('gives all orders, and names the place of a sample that it does not know', () => {
      const question = (query: string) => hl7Orders.requestedIn(`MSH|^~\\&|||||||QBP^Q11|M1|P|2.5.1\nQPD|${query}`)!;
      assert.equal(ordersFor([{ sampleId: 'S-1', tests: ['A'] }], question('WOS_ALL^Work Order Step All^IHELAW|T1')).length, 1);
      const none = (query: string) => segment(hl7Orders.orderMessage([], question(query)), 'SAC');
      assert.equal(none('WOS_ALL^Work Order Step All^IHELAW|T1')[3], '""');
      const rack = none('WOS_BY_RACK^Work Order Step by Rack^IHELAW|T1||R7|3||||P-1');
      assert.deepEqual([rack[3], rack[4], rack[10], rack[11]], ['', 'P-1', 'R7', '3']);
      assert.equal(hl7Orders.requestedIn(HL7), null);
    });

    it('sends a test code with its name and coding system as it is', () => {
      const text = hl7Orders.orderMessage([{ sampleId: 'S-1', tests: ['70241-5^HIV^LN', 'HBV'] }]);
      assert.deepEqual(readHl7(text)!.segments.filter(([type]) => type === 'OBR').map(fields => fields[4]), ['70241-5^HIV^LN', 'HBV^HBV^99ACK']);
      assert.deepEqual(hl7Orders.orderedIn(text), [{ sampleId: 'S-1', tests: ['70241-5', 'HBV'] }]);
    });

    it('sends no orders when it refuses the question or does not answer', async () => {
      for (const answer of ['refuse', 'silent'] as const) {
        const { host, analyzer, orders } = await withOrders(answer, 'hl7');
        const byHost = sentBy(host);
        assert.equal((await analyzer.send(ask('S-1'))).ok, false);
        await pause(30);
        assert.deepEqual(orders, []);
        if (answer === 'refuse') assert.deepEqual([segment(byHost[0], 'MSA')[1], segment(byHost[0], 'ERR')[4], segment(byHost[0], 'QAK')[2]], ['AR', 'E', 'AR']);
        else assert.deepEqual(byHost, []);
      }
    });

    it('says when an analyzer cannot do a test, and does not answer a late answer', async () => {
      const { host, log } = await pair('hl7');
      host.stop();
      host.orders = [{ sampleId: 'S-1', tests: ['X'] }];
      const seen: string[] = [];
      const client = net.createServer(socket => socket.on('error', () => {}).on('data', data => {
        seen.push(data.toString());
        socket.write(`\x0bMSH|^~\\&|T|||||||ORL^O34\rMSA|AA|${data.toString().split('|')[9]}\rORC|UA|1|||CA\r\x1c\r`);
        // The same answer again, when nobody waits for it
        setTimeout(() => socket.write('\x0bMSH|^~\\&|T|||||||ORL^O34\rMSA|AA|old\r\x1c\r'), 30);
      })).listen(0, '127.0.0.1');
      await once(client, 'listening');
      closers.push(() => client.close());
      host.start({ mode: 'client', host: '127.0.0.1', port: (client.address() as net.AddressInfo).port });
      while (host.state !== 'connected') await pause(5);
      assert.equal((await host.sendOrders()).ok, true);
      assert.ok(log.some(({ kind, text }) => kind === 'problem' && text === 'The analyzer cannot do all of the tests (UA).'));
      await pause(80);
      assert.equal(seen.length, 1);
    });
  });
});
