import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { explain, explainAll } from '../src/core/fields';
import { INSTRUMENT_TYPES, sampleMessage } from '../src/core/samples';
import { astmParts, visible } from '../src/core/wire';

/** The ID, name and value of the field at the first place of `at`. */
function field(text: string, at: string, extra = 0) {
  const found = explain(text, text.indexOf(at) + extra)!;
  const { id, name, value, meaning } = found.fields[found.field];
  return [id, name, value, meaning, found.part];
}

const HL7 = 'MSH|^~\\&|cobas|LAB|LIS|X|20260102030405||OUL^R22^OUL_R22|M1|P|2.5.1\nSPM|1|S1&ROCHE||PLAS^plasma^HL70487\nOBX|1|ST|HIV^HIV load||1250|cp/mL|||||F|||||A~TECH^role||C5800|20260102030405';
const ASTM = 'H|\\^&|||m2000^8.1|||||||P|1|20260102\nP|1\nO|1|S1||^^^HIV|||||||||||||||||||||F\nR|1|^^^HIV^x|< 40|cp/mL||||V||TECH\nL|1|N';

describe('the field at the cursor', () => {
  it('HL7: counts the separator as MSH-1, and names parts and repetitions', () => {
    assert.deepEqual(field(HL7, '^~'), ['MSH-2', 'Encoding characters', '^~\\&', '', '']);
    assert.deepEqual(field(HL7, 'M1'), ['MSH-10', 'Message control ID', 'M1', '', '']);
    assert.deepEqual(field(HL7, 'R22'), ['MSH-9', 'Message type', 'OUL^R22^OUL_R22', '', 'Part 2 (Trigger event): R22']);
    assert.deepEqual(field(HL7, '2026'), ['MSH-7', 'Time of message', '20260102030405', '2026-01-02 03:04:05', '']);
    assert.deepEqual(field(HL7, 'S1&'), ['SPM-2', 'Sample ID', 'S1&ROCHE', '', '']);
    assert.deepEqual(field(HL7, '|F', 1), ['OBX-11', 'Result status', 'F', 'final', '']);
    assert.deepEqual(field(HL7, 'role'), ['OBX-16', 'Operator (responsible observer)', 'A~TECH^role', '', 'Part 2 of repetition 2: role']);
  });

  it('ASTM: counts the record type as field 1', () => {
    assert.deepEqual(field(ASTM, 'S1'), ['O.3', 'Sample ID', 'S1', '', '']);
    assert.deepEqual(field(ASTM, 'F\nR'), ['O.26', 'Report type', 'F', 'final results', '']);
    assert.deepEqual(field(ASTM, '< 40', 4), ['R.4', 'Result value', '< 40', '', '']);
    assert.deepEqual(field(ASTM, 'HIV^x'), ['R.3', 'Test (universal test ID)', '^^^HIV^x', '', 'Part 4 (Test code of the manufacturer): HIV']);
    assert.deepEqual(field(ASTM, '|V|', 1), ['R.9', 'Result status', 'V', 'verified by an operator', '']);
  });

  it('names an empty field, and the field where a line ends', () => {
    assert.deepEqual(field(HL7, '||1250', 1), ['OBX-4', 'Observation sub-ID', '', '', '']);
    assert.deepEqual(field('P|1|', '', 4), ['P.3', 'Patient ID of the practice', '', '', '']);
  });

  it('uses the separators that the message names, as the GeneXpert has others', () => {
    const text = 'H|@^\\|GXM\nR|1|a@b^c|5';
    assert.equal(field(text, 'c')[4], 'Part 2 (Reserved) of repetition 2: c');
  });

  it('finds the same fields in a message with frames, also when a frame cuts a field', () => {
    const type = INSTRUMENT_TYPES.find(({ id }) => id === 'cepheid-genexpert')!;
    const plain = sampleMessage(type.id, 'astm-checksum', { sampleId: 'S1', count: 1, test: type.tests[0].name, result: '1234.56', time: new Date() });
    for (const frameSize of [240, 97, 31]) {
      const framed = visible(Buffer.concat(astmParts(plain, { withChecksum: true, fillsFrames: true, frameSize }).map(({ bytes }) => bytes)));
      const names = (text: string) => [...new Set(Array.from(text, (_, place) => {
        const found = explain(text, place);
        return found && `${found.fields[found.field].id}=${found.fields[found.field].value}`;
      }))].filter(Boolean);
      assert.deepEqual(names(framed), names(plain));
    }
  });

  it('knows every record and field of the sample messages', () => {
    for (const type of INSTRUMENT_TYPES) for (const protocol of type.protocols) for (const test of type.tests) {
      const text = sampleMessage(type.id, protocol, { sampleId: 'S1', count: 1, test: test.name, result: test.results[0], time: new Date() });
      let place = 0;
      for (const line of text.split('\n')) {
        const found = explain(text, place)!;
        assert.notEqual(found.recordName, 'Not a known record', line);
        const strange = found.fields.filter(({ name, value }) => value && name === 'Not a standard field').map(({ id }) => id);
        assert.deepEqual(strange, [], line);
        place += line.length + 1;
      }
    }
  });

  it('explains every record, with the same result as at the cursor', () => {
    for (const text of [HL7, ASTM, `${HL7}\n\n  ${ASTM}`, visible(Buffer.concat(astmParts(ASTM, { withChecksum: true, fillsFrames: true, frameSize: 30 }).map(({ bytes }) => bytes)))]) {
      const records = explainAll(text);
      assert.deepEqual(records.map(({ record }) => record).join(' ').replace('MSH SPM OBX H', 'H').replace('MSH SPM OBX', 'all'), text.startsWith('MSH') && !text.includes('H|\\') ? 'all' : 'H P O R L');
      for (const { fields } of records) for (const [index, { place, value }] of fields.entries()) {
        const found = explain(text, place)!;
        assert.deepEqual([found.field, found.fields[index].value], [index, value]);
      }
    }
    const [, , obx] = explainAll(HL7);
    assert.deepEqual(obx.fields[3].parts.map(({ label, value }) => [label, value]), [['Part 1 (Code)', 'HIV'], ['Part 2 (Text)', 'HIV load']]);
    assert.deepEqual(explainAll('no message here'), []);
  });

  it('says nothing about a text that is no record', () => {
    assert.equal(explain('hello world', 3), null);
    assert.equal(explain('', 0), null);
  });

  it('explains a cursor place in a run of 200 samples without a delay', () => {
    const text = sampleMessage('roche-cobas-4800', 'hl7', { sampleId: 'S1', count: 200, test: 'HIV viral load', result: 'Invalid', time: new Date() });
    const start = performance.now();
    for (let count = 0; count < 5; count++) explain(text, text.length - 5);
    assert.ok((performance.now() - start) / 5 < 100, `${(performance.now() - start) / 5} ms`);
  });
});
