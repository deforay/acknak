import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { problemsIn, withoutPersonalData } from '../src/core/message';
import { INSTRUMENT_TYPES, sampleIdAfter, sampleMessage } from '../src/core/samples';
import type { MessageType } from '../src/shared';
import { astmParts, checksum, exactBytes, exactParts, hl7Parts, isFramed, visible, withoutFrames } from '../src/core/wire';

const all = (parts: { bytes: Buffer }[]) => Buffer.concat(parts.map(part => part.bytes));
const request = (changes = {}) => ({ sampleId: 'SIM-0009', count: 2, test: 'HIV viral load', result: '1250', time: new Date(2026, 0, 2, 3, 4, 5), ...changes });

describe('ASTM', () => {
  it('sends one numbered frame for each record, between ENQ and EOT', () => {
    const parts = astmParts('H|\\^&\nP|1\nL|1|N\n', { withChecksum: true });
    assert.deepEqual(parts.map(({ answer }) => answer), ['astm', 'astm', 'astm', 'astm', 'none']);
    // Counted by hand: '2P|1' + CR + ETX = 50+80+124+49+13+3 = 319 = 0x13F
    assert.equal(parts[2].bytes.toString('latin1'), '\x022P|1\r\x033F\r\n');
  });

  it('counts the bytes of accented letters in the checksum, not the letters', () => {
    assert.equal(checksum(Buffer.from('É')), ((0xc3 + 0x89) & 0xff).toString(16).toUpperCase());
  });

  it('starts again at 0 after frame 7, and sends no checksum when there is none', () => {
    const parts = astmParts(Array.from({ length: 9 }, () => 'R|1').join('\n'), { withChecksum: false });
    assert.equal(parts.slice(1, -1).map(({ bytes }) => String.fromCharCode(bytes[1])).join(''), '123456701');
    assert.equal(parts[1].bytes.toString('latin1'), '\x021R|1\r\x03\r\n');
  });

  it('cuts a long record into frames of 240 bytes, and starts the next record in a new frame', () => {
    const text = `H|\\^&\nC|1|I|${'x'.repeat(500)}|G\nL|1|N`;
    const parts = astmParts(text, { withChecksum: true });
    assert.equal(parts.length, 7);
    // STX, number, 240 bytes, ETB or ETX, checksum, CR and LF
    assert.ok(parts.every(({ bytes }) => bytes.length <= 247));
    assert.deepEqual(parts.slice(1, -1).map(({ bytes }) => bytes.at(-5)), [3, 23, 23, 3, 3]);
    assert.equal(withoutFrames(visible(all(parts))), text);
  });

  it('cuts a message into frames of 240 bytes, in its own session, as a GeneXpert does', () => {
    const text = sampleMessage('cepheid-genexpert', 'astm-checksum', request());
    const parts = astmParts(text, { withChecksum: true, fillsFrames: true });
    assert.equal(parts.filter(({ bytes }) => bytes[0] === 5).length, 2);
    assert.ok(parts.some(({ bytes }) => bytes.includes(23)));
    assert.equal(withoutFrames(visible(all(parts))), text);
  });
});

describe('HL7', () => {
  it('sends each message in its own block, and knows the ID that the answer must have', () => {
    const parts = hl7Parts('MSH|^~\\&|A||||||ORU^R01|M1|P\nOBX|1\nMSH|^~\\&|A||||||ORU^R01|M2|P\nOBX|1');
    assert.deepEqual(parts.map(({ id }) => id), ['M1', 'M2']);
    assert.equal(parts[1].bytes.toString(), '\x0bMSH|^~\\&|A||||||ORU^R01|M2|P\rOBX|1\r\x1c\r');
  });
});

describe('the message type of another instrument', () => {
  const header = (messageType: MessageType) => sampleMessage('other', 'hl7', request({ messageType })).split('\n')[0].split('|');
  it('names the type and the version as that version does', () => {
    assert.deepEqual([header('OUL^R22 2.5.1')[8], header('OUL^R22 2.5.1')[11]], ['OUL^R22^OUL_R22', '2.5.1']);
    assert.deepEqual([header('ORU^R01 2.4')[8], header('ORU^R01 2.4')[11]], ['ORU^R01^ORU_R01', '2.4']);
    assert.deepEqual([header('ORU^R01 2.3.1')[8], header('ORU^R01 2.3.1')[11]], ['ORU^R01', '2.3.1']);
  });
  it('replaces both sample IDs in an HL7 question, also a short one, and keeps the rest', () => {
    assert.equal(withoutPersonalData('MSH|^~\\&|A||||||QBP^Q11|M1|P|2.5.1\nQPD|WOS^Work Order Step^IHELAW|T1|VL-77123||||||P-7\nRCP|I'),
      'MSH|^~\\&|A||||||QBP^Q11|M1|P|2.5.1\nQPD|WOS^Work Order Step^IHELAW|T1|SIM-0001||||||SIM-0002\nRCP|I');
  });

  it('has the sample ID in the order, where the check and the cleaning find it', () => {
    const text = sampleMessage('other', 'hl7', request({ sampleId: 'LAB-77', count: 1, messageType: 'ORU^R01 2.3.1' }));
    assert.match(text, /\nOBR\|1\|\|LAB-77\|/);
    assert.deepEqual(problemsIn(text, 'hl7'), []);
    assert.doesNotMatch(withoutPersonalData(text), /LAB-77/);
  });
});

describe('a text that is sent exactly as it is', () => {
  for (const type of INSTRUMENT_TYPES) {
    for (const protocol of type.protocols) {
      it(`keeps every byte of ${type.name}, ${protocol}, after it was shown on the screen`, () => {
        const text = sampleMessage(type.id, protocol, request({ test: type.tests[0].name, result: 'É 1' }));
        const parts = protocol === 'hl7' ? hl7Parts(text) : astmParts(text, { withChecksum: protocol === 'astm-checksum', fillsFrames: type.fillsFrames });
        const shown = visible(all(parts));
        assert.ok(isFramed(shown));
        assert.deepEqual(exactBytes(shown), all(parts));
        assert.deepEqual(exactParts(shown, protocol), parts.map(part => ({ ...part, ...(part.id ? {} : {}) })));
        assert.equal(withoutFrames(shown), text);
      });
    }
  }

  it('sends a broken text too, without waiting for an answer that cannot come', () => {
    assert.deepEqual(exactParts('<ENQ><STX>1H|', 'astm-checksum').map(({ answer }) => answer), ['astm', 'none']);
    assert.deepEqual(exactParts('<VT>MSH|^~\\&', 'hl7').map(({ answer }) => answer), ['none']);
  });
});

describe('sample messages', () => {
  for (const type of INSTRUMENT_TYPES) {
    it(`${type.name}: every test and result makes a message without a warning`, () => {
      for (const protocol of type.protocols) for (const test of type.tests) for (const result of test.results) {
        const text = sampleMessage(type.id, protocol, request({ test: test.name, result }));
        const problems = problemsIn(text, protocol);
        assert.deepEqual(problems, result === 'Failed' && type.id === 'abbott-m2000' ? ['The message has no result (R record).'] : []);
        assert.ok(text.includes('SIM-0009') && text.includes('SIM-0010') && text.includes('20260102030405'));
      }
    });
  }

  it('counts the sample ID up', () => {
    assert.deepEqual([0, 1].map(steps => sampleIdAfter('VL099', steps)), ['VL099', 'VL100']);
    assert.equal(sampleIdAfter('ABC', 1), 'ABC-2');
  });
});

describe('warnings', () => {
  it('names what is missing, and a message of the other protocol', () => {
    assert.deepEqual(problemsIn('MSH|^~\\&|A||||||OUL^R22|M1|P\nSPM|1||', 'hl7'), ['No sample ID found (SPM-2, SAC-3 or OBR-3).', 'The message has no result (OBX).']);
    assert.match(problemsIn('H|\\^&\nL|1', 'hl7')[0], /ASTM message/);
    assert.match(problemsIn('MSH|^~\\&|', 'astm-checksum')[0], /HL7 message/);
    assert.deepEqual(problemsIn('H|\\^&\nO|1||\nR|1|x|5\nL|1', 'astm-checksum'), ['An O record has no sample ID.']);
  });
});

describe('removing patient data', () => {
  it('HL7: replaces the sample ID everywhere, and removes patient and operator', () => {
    const cleaned = withoutPersonalData([
      'MSH|^~\\&|cobas|Real Hospital|LIS||20260101||OUL^R22|M1|P|2.5.1', 'PID|1||P-77||Doe^Jane||19800101|F', 'SPM|1|VL123456&ROCHE||PLAS', 'SAC|||VL123456',
      'OBX|1|ST|HIV||1250|cp/mL|||||F|||||jane.doe~operator', 'NTE|1||Repeat of VL123456'
    ].join('\n'));
    assert.doesNotMatch(cleaned, /VL123456|Doe|Jane|jane|1980|P-77|Hospital/);
    assert.match(cleaned, /^SPM\|1\|SIM-0001&ROCHE\|\|PLAS$/m);
    assert.match(cleaned, /^SAC\|\|\|SIM-0001$/m);
    assert.match(cleaned, /Repeat of SIM-0001/);
    assert.match(cleaned, /\|1250\|cp\/mL\|/);
    assert.deepEqual(problemsIn(cleaned, 'hl7'), []);
  });

  it('ASTM: the same, and a short number as sample ID does not change other numbers', () => {
    const cleaned = withoutPersonalData('H|\\^&|||m2000^8.1|||||||P|1|20260101\nP|1|77|||Doe^Jane||19800101|F\nO|1|344|344^RUN^A1|^^^HIV\nR|1|^^^HIV|344|cp/mL||||F||Jane\nL|1');
    assert.equal(cleaned, 'H|\\^&|||m2000^8.1|||||||P|1|20260101\nP|1|||||||\nO|1|SIM-0001|SIM-0001^RUN^A1|^^^HIV\nR|1|^^^HIV|344|cp/mL||||F||\nL|1');
  });
});
