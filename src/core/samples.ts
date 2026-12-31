import type { MessageType, Protocol } from '../shared';
import { stampOf } from './wire';

/**
 * Sample messages of real instrument types. The layout is that of the
 * instruments. All sample IDs, names, serial numbers and dates are made up.
 */
export interface SampleRequest {
  sampleId: string;
  count: number;
  test: string;
  result: string;
  /** When the test was done */
  time: Date;
  /** Only for "Other instrument" with HL7 */
  messageType?: MessageType;
}

interface Test { name: string; results: string[] }

export interface InstrumentType {
  id: string;
  name: string;
  protocols: Protocol[];
  tests: Test[];
  /** See AstmStyle */
  fillsFrames?: boolean;
  build(samples: { id: string; result: string; test: string; index: number }[], time: string, protocol: Protocol, messageType: MessageType): string[];
}

let lastMessage = 0;
const messageId = () => `SIM${Date.now()}-${++lastMessage}`;
const isNumber = (result: string) => /^\d+(\.\d+)?$/.test(result);
/** 3 digits and a power of ten, as the cobas 5800 and 6800 write a number: 36.7 is 367 and -1. */
function threeDigits(result: string): [string, number] {
  const [digits, power] = Number(result).toExponential(2).split('e');
  return [digits.replace('.', ''), Number(power) - 2];
}

const ASTM: Protocol[] = ['astm-checksum', 'astm-nonchecksum'];
const VIRAL_LOAD = 'HIV viral load';
const OPERATOR = 'TECH01';

export const INSTRUMENT_TYPES: InstrumentType[] = [
  {
    id: 'abbott-alinity-m', name: 'Abbott Alinity m', protocols: ['hl7'],
    tests: [{ name: VIRAL_LOAD, results: ['Not Detected', '< 20', '32', '161,152'] }],
    build: (samples, time) => samples.flatMap(({ id, result }) => {
      const found = result !== 'Not Detected';
      const obx = (set: number, type: string, name: string, sub: string, value: string, unit = '') =>
        `OBX|${set}|${type}|${name}|${sub}|${value}|${unit}||""|||F|||||${OPERATOR}~operator||Alinity m^Abbott~M00001^Abbott|${time}||||||||||RSLT`;
      return [
        String.raw`MSH|^~\&|||||${time}||OUL^R22^OUL_R22|${messageId()}|P|2.5.1|||NE|AL||UNICODE UTF-8|||LAB-29^IHE`,
        'SPM|1|||PLAS^Plasma^HL70487|||||||P^Patient^HL70369',
        `SAC|||${id}|||||||A000001|7||||2^Position^99ABT`,
        'OBR||""||1006^HIV-1^99ABT', 'ORC|SC||||CM',
        obx(1, 'ST', '1006^HIV-1^99ABT', '', result, found ? '^Copies/mL' : ''),
        'INV|3001-AMP_KIT_REAGENT^^99ABT|NA^Not applicable^HL70383|SR^Single Test Reagent^HL70384|03117^^99ABT',
        obx(2, 'ST', '1006.I^HIV-1^99ABT', '', !found ? 'Target Not Detected' : result.startsWith('<') ? 'Detected <LLOQ' : 'Detected')
      ];
    })
  },
  {
    id: 'abbott-m2000', name: 'Abbott m2000', protocols: ASTM,
    tests: [{ name: VIRAL_LOAD, results: ['Not detected', '< 40', '1250', '86321', 'Failed'] }],
    build: (samples, time) => samples.flatMap(({ id, result, index }) => {
      const test = '^^^HIV0.6ml^HIV0.6ml';
      const well = `${'ABCDEFGH'[Math.floor(index / 12) % 8]}${index % 12 + 1}`;
      const record = (set: number, kind: string, value: string, unit: string) =>
        `R|${set}|${test}^100001^10000001^^${kind}|${value}|${unit}||||F||${OPERATOR}||${time}|275000001`;
      return [
        String.raw`H|\^&|||m2000^8.1.9.0^275000001^H1P1O1R1C1L1|||||||P|1|${time}`, 'P|1',
        `O|1|${id}|${id}^SIMRUN^${well}|${test}|||||||||||||||||||||${result === 'Failed' ? 'X' : 'F'}`,
        ...(result === 'Failed'
          ? ['C|1|I|4442 : Internal control cycle number is too high. Valid range is [19.19, 23.19].|I']
          : [
            record(1, 'F', result, 'Copies / mL'),
            record(2, 'I', result === 'Not detected' ? 'Target not detected' : 'Detected', ''),
            record(3, 'P', result === 'Not detected' ? '-1.00' : '28.93', 'cycle number')
          ]),
        'L|1'
      ];
    })
  },
  {
    id: 'cepheid-genexpert', name: 'Cepheid GeneXpert', protocols: ASTM, fillsFrames: true,
    tests: [
      { name: VIRAL_LOAD, results: ['NOT DETECTED', '1234.56', 'ERROR', 'INVALID'] },
      { name: 'HIV qualitative', results: ['NOT DETECTED', 'DETECTED', 'ERROR', 'INVALID'] },
      { name: 'TB (MTB/RIF Ultra)', results: ['NOT DETECTED', 'DETECTED', 'ERROR', 'INVALID'] }
    ],
    build: (samples, time) => samples.flatMap(({ id, result, test }) => {
      const viralLoad = test === VIRAL_LOAD;
      const assay = viralLoad ? 'HIV-1_VL 2 2' : test.startsWith('TB') ? 'MTB-RIF_ULTRA 2' : 'HIV-1_QUAL 2';
      const analyte = test.startsWith('TB') ? 'MTB' : 'HIV-1';
      const name = viralLoad ? `^^^${assay}^Xpert_HIV-1 Viral Load^2^^`
        : `^${assay}^^^${analyte === 'MTB' ? 'Xpert MTB-RIF Ultra^4^MTB^' : 'Xpert_HIV-1 Qual^2^HIV-1^'}`;
      const value = isNumber(result) ? `^${result}` : `${result}^`;
      const failed = result === 'ERROR' || result === 'INVALID';
      return [
        String.raw`H|@^\|GXM-00000000001||SIMULATOR^GeneXpert^6.2|||||Simulator||P|1394-97|${time}`,
        `P|1|||${id}|^^^^|||||||||||||||||||||||||||||`,
        `O|1|${id}||^^^${assay}|R|${time}|||||||||ORH||||||||||F`,
        `R|1|${name}|${value}|${viralLoad ? 'copies/mL|40.00 to 10000000.00|A' : '||'}||F||${OPERATOR}|${time}|${time}|Cepheid-SIM0001^100001^100002^1000000001^10001^20301231|`,
        ...(failed ? [`C|1|I|Error^2097^Operation terminated^Error 2097: Assay-Specific Termination Error #2: 46, 7, 1, 0^${time}|N`] : []),
        `R|2|^^^${assay}^^^${analyte}^|${failed ? 'NO RESULT^' : result === 'NOT DETECTED' ? 'NEG^' : 'POS^'}|||`,
        `R|3|^^^${assay}^^^${analyte}^Ct|${failed || result === 'NOT DETECTED' ? '^0.0' : '^26.4'}|||`,
        'L|1|N'
      ];
    })
  },
  {
    id: 'roche-cobas-4800', name: 'Roche cobas 4800', protocols: ['hl7'],
    tests: [
      { name: VIRAL_LOAD, results: ['Target Not Detected', '< Titer min', '3.26E+05 cp/mL', '> Titer max', 'Invalid', 'Failed'] },
      { name: 'HIV qualitative', results: ['Not Detected', 'Detected', 'Invalid', 'Failed'] }
    ],
    // One message carries the whole run
    build: (samples, time) => [
      String.raw`MSH|^~\&|cobas 4800 software 2.3.0.1905^56450_00001^M|SIMULATOR|LIS|LIS Facility|${time}||OUL^R22^OUL_R22|${messageId()}|P|2.5.1|||ER|AL||UNICODE UTF-8|||LAB-29^IHE`,
      ...samples.flatMap(({ id, result, test, index }) => {
        const assay = test === VIRAL_LOAD ? '0BHIV1' : '0BHIV1QUAL';
        const device = `${OPERATOR}||C4800^Roche~56450_00001^Roche|${time}`;
        return [
          `SPM|${index + 1}|${id}&ROCHE||""|||||||Q^^HL70369`, `SAC|||${id}`,
          `OBR||""||${assay}^${assay}^99ROC||${time}`, 'ORC|SC||||CM',
          `OBX|1|DR|RunTimeRange^Run Execution Time Range^99ROC^S_OTHER^Other_Supplemental^IHELAW|1.0|${time}^${time}|||""|||F|||||${device}`,
          `OBX|2|ST|${assay}^${assay}^99ROC|1.1|${result}|${result.endsWith('cp/mL') ? '1/mL^^UCUM' : ''}||Full^^99ROC|||${result === 'Failed' ? 'X' : 'F'}|||||${device}`,
          `NTE|1||${result === 'Failed' ? 'F;X2,X3' : 'F;NONE'}`
        ];
      })
    ]
  },
  {
    id: 'roche-cobas-5800', name: 'Roche cobas 5800', protocols: ['hl7'],
    tests: [{ name: VIRAL_LOAD, results: ['Target Not Detected', '36.7', '1250', 'Failed'] }],
    build: (samples, time) => samples.flatMap(({ id, result, index }) => {
      const flag = 'P02T^Clot has been detected while aspirating/mixing sample in sample tube. Sample not transferred^99ROC';
      const [digits, power] = isNumber(result) ? threeDigits(result) : ['', 0];
      const value = result === 'Failed' ? `||||${flag}~${flag}|||X|||||`
        : isNumber(result) ? `${digits}|10*${power}.{copies}/mL^^UCUM||VAL^^99ROC|||F|||||${OPERATOR}` : `${result}|^^UCUM||ND^^99ROC|||F|||||${OPERATOR}`;
      const type = result === 'Failed' ? '' : isNumber(result) ? 'NM' : 'ST';
      return [
        String.raw`MSH|^~\&|X800 DM||HOST||${time}||OUL^R22^OUL_R22|${messageId()}|P|2.5.1|||NE|AL||UNICODE UTF-8|||LAB-29^IHE`,
        `SPM|1|${id}&ROCHE||PLAS^plasma^HL70487|||||||P^^HL70369`, `SAC|||${id}|||||||S08|${index + 1}`,
        'OBR||||70241-5^HIV^LN', 'ORC|SC||||CM',
        `OBX|1|${type}|HIV^HIV^99ROC|1|${value}||c5800^Roche~c5800.0001^Roche|${time}||SIMRUN||||||||RSLT`
      ];
    })
  },
  {
    id: 'roche-cobas-6800', name: 'Roche cobas 6800/8800', protocols: ['hl7'],
    tests: [{ name: VIRAL_LOAD, results: ['Target Not Detected', '< Titer min', '76.3', '2260000', 'Invalid'] }],
    build: (samples, time) => samples.flatMap(({ id, result }) => {
      const invalid = result === 'Invalid';
      const status = invalid ? 'X' : 'F';
      const obx = (set: number, type: string, name: string, sub: string, value: string, unit: string, flag: string) =>
        `OBX|${set}|${type}|${name}|${sub}|${value}|${unit}||${flag}|||${status}|||||${OPERATOR}||C6800/8800^Roche^^|${time}`;
      const [digits, power] = isNumber(result) ? threeDigits(result) : ['', 0];
      return [
        String.raw`MSH|^~\&|COBAS6800/8800||LIS||${time}||OUL^R22|${messageId()}|P|2.5||||||ASCII`,
        `SPM||${id}||PLAS^plasma^HL70487|||||||P`, 'OBR|1|||70241-5^HIV^LN|||||||A',
        isNumber(result) ? obx(1, 'NM', 'HIV^HIV^99ROC', '', digits, `10*${power}.{Copies}/mL^^UCUM`, '')
          : invalid ? obx(1, '', 'HIV^HIV^99ROC', '', '', '', 'P02T')
            : obx(1, 'ST', 'HIV^HIV^99ROC', '', 'ValueNotSet', '', result === 'Target Not Detected' ? 'ND' : 'BT'),
        'TCD|70241-5^HIV^LN|^1^:^0',
        obx(2, 'ST', '70241-5^HIV^LN', '1/2', isNumber(result) ? 'Titer' : result, '', '""')
      ];
    })
  },
  {
    id: 'roche-cobas-taqman', name: 'Roche COBAS TaqMan', protocols: ASTM,
    tests: [{ name: VIRAL_LOAD, results: ['Target Not Detected', '2.52E+3 (3.40)', '1035.95864507225'] }],
    build: (samples, time) => samples.flatMap(({ id, result }) => [
      String.raw`H|\^&|||ALTM0000001^Roche^AMPLILINK^3.3.7.1201^Roche ASTM+^TM0000001^192.0.2.10||||||||1|${time}`, 'P|1',
      `O|1|${id}|${id}|^^^ALL||${time}|||||A`,
      `R|1|^^^HI2CAP96|${result}|${result === 'Target Not Detected' ? '' : 'cp/mL'}|20^10000000^TiterRanges|N||V||${OPERATOR}|${time}|${time}|Cobas TaqMan`,
      'C|1||Accepted|G', 'C|2|I|TM40^ STEP_CORR-2|I', 'L|1|N'
    ])
  },
  {
    id: 'other', name: 'Other instrument', protocols: ['hl7', ...ASTM],
    tests: [{ name: VIRAL_LOAD, results: ['Not Detected', '1250', 'Failed'] }],
    build: (samples, time, protocol, messageType) => samples.flatMap(({ id, result }) => {
      const [type, version] = messageType.split(' ');
      const isOrderResult = type === 'ORU^R01';
      // Version 2.3.1 has no name for the structure of a message
      const structure = version === '2.3.1' ? '' : `^${type.replace('^', '_')}`;
      return protocol === 'hl7' ? [
        String.raw`MSH|^~\&|SIMULATOR|LAB|LIS|LAB|${time}||${type}${structure}|${messageId()}|P|${version}|||NE|AL||UNICODE UTF-8`,
        ...(isOrderResult ? ['PID|1', `OBR|1||${id}|HIVVL^HIV-1 Viral Load|||${time}`] : [`SPM|1|${id}||PLAS`, 'OBR|1|||HIVVL^HIV-1 Viral Load']),
        `OBX|1|ST|HIVVL^HIV-1 Viral Load|1|${result}|${isNumber(result) ? 'copies/mL' : ''}|||||F|||${isOrderResult ? time : ''}||${OPERATOR}|||${time}`
      ]
      : [
        String.raw`H|\^&|||SIMULATOR^1.0|||||||P|1|${time}`, 'P|1', `O|1|${id}||^^^HIVVL|R||||||||||||||||||||F`,
        `R|1|^^^HIVVL|${result}|${isNumber(result) ? 'copies/mL' : ''}||||F||${OPERATOR}||${time}`, 'L|1|N'
      ];
    })
  }
];

/** SIM-0001 gives SIM-0002, SIM-0003 and so on. */
export function sampleIdAfter(first: string, steps: number): string {
  const [, start, digits] = /^(.*?)(\d*)$/s.exec(first)!;
  if (steps === 0) return first;
  return digits ? start + String(BigInt(digits) + BigInt(steps)).padStart(digits.length, '0') : `${first}-${steps + 1}`;
}

export function sampleMessage(typeId: string, protocol: Protocol, request: SampleRequest): string {
  const type = INSTRUMENT_TYPES.find(({ id }) => id === typeId);
  if (!type) throw new Error('Unknown instrument type');
  const count = Math.max(1, Math.min(200, Math.trunc(request.count) || 1));
  const samples = Array.from({ length: count }, (_, index) => ({
    id: sampleIdAfter(request.sampleId, index), result: request.result, test: request.test, index
  }));
  return type.build(samples, stampOf(request.time), protocol, request.messageType ?? 'OUL^R22 2.5.1').join('\n');
}
