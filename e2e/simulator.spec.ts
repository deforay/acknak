import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as net from 'node:net';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

let app: ElectronApplication;
let page: Page;
let profile: string;
let tools: net.Server[] = [];

/** An installed AckNak to test, or nothing to test the build in this folder. */
const installed = process.env.ACKNAK_PROGRAM;

async function open(): Promise<void> {
  // Without null, the test tool replaces the colors that the program chose
  app = await electron.launch({ colorScheme: null, executablePath: installed, args: [...(installed ? [] : [path.join(__dirname, '..')]), `--user-data-dir=${profile}`], env: { ...process.env, ACKNAK_IN_BACKGROUND: '1' } as Record<string, string> });
  page = await app.firstWindow();
}
/** A tool that accepts every HL7 message. */
async function tool(): Promise<{ port: number; received: string[] }> {
  const received: string[] = [];
  const server = net.createServer(socket => socket.on('error', () => {}).on('data', data => {
    received.push(data.toString());
    socket.write(`\x0bMSH|^~\\&|T\rMSA|AA|${data.toString().split('|')[9]}\r\x1c\r`);
  }));
  tools.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return { port: (server.address() as net.AddressInfo).port, received };
}
interface Settings { role?: 'Analyzer' | 'Host (LIS)'; mode?: 'TCP Client' | 'TCP Server'; protocol?: string }
async function add(name: string, type: string, port: number, { role = 'Analyzer', mode, protocol }: Settings = {}): Promise<void> {
  await page.getByRole('button', { name: 'Add Connection' }).filter({ visible: true }).first().click();
  await page.getByRole('radio', { name: role }).check();
  if (mode) await page.getByRole('radio', { name: mode }).check();
  if (role === 'Analyzer') await page.getByLabel('Analyzer type').selectOption(type);
  if (protocol) await page.locator('#set-protocol').selectOption(protocol);
  await page.locator('#set-name').fill(name);
  await page.getByLabel('Port').fill(String(port));
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(device(name)).toHaveAttribute('aria-current', 'true');
}
const device = (name: string) => page.locator('.device').filter({ hasText: name });
const power = (name: string) => page.getByRole('switch', { name: `${name} on` }).click();
async function freePort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as net.AddressInfo;
  await new Promise(resolve => server.close(resolve));
  return port;
}
const options = () => page.getByRole('button', { name: 'Options' }).click();
const message = () => page.getByRole('textbox', { name: 'Message' });
const conversation = () => page.getByRole('list', { name: 'Conversation' });

test.beforeEach(async () => {
  profile = mkdtempSync(path.join(tmpdir(), 'acknak-'));
  await open();
});
test.afterEach(async () => {
  await app.close();
  tools.splice(0).forEach(server => server.close());
  rmSync(profile, { recursive: true, force: true });
});

test('two instruments send at the same time, and everything is still there after a restart', async () => {
  await expect(page.getByRole('heading', { name: 'No Connections Yet' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start All' })).toHaveCount(0);
  const [first, second] = [await tool(), await tool()];
  await add('Cobas A', 'roche-cobas-4800', first.port);
  await expect(message()).toHaveValue(/SIM-0001&ROCHE/);
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  await add('Alinity B', 'abbott-alinity-m', second.port);
  await message().fill((await message().inputValue()).replaceAll('SIM-0001', 'MY-OWN-1'));

  await page.getByRole('button', { name: 'Start All' }).click();
  await expect(page.locator('.device.connected')).toHaveCount(2);
  await page.getByRole('button', { name: 'Send All' }).click();
  await expect(conversation()).toContainText('The LIS accepted the message.');
  expect(second.received.join('')).toContain('MY-OWN-1');
  await page.getByRole('button', { name: /^Cobas A/ }).click();
  await expect(conversation()).toContainText('The LIS accepted the message.');
  expect(first.received.join('')).toContain('SIM-0001&ROCHE');

  await app.close();
  await open();
  await page.getByRole('button', { name: /^Alinity B/ }).click();
  await expect(message()).toHaveValue(/MY-OWN-1/);
  await expect(device('Alinity B')).toContainText('Off');
});

test('a pasted message is checked, cleaned, saved, and sent as it is', async () => {
  const { port, received } = await tool();
  await add('Test', 'other', port);
  await power('Test');
  await expect(device('Test')).toContainText('Connected');

  await message().fill('H|\\^&|||x\nL|1');
  await expect(page.locator('#problems')).toContainText('This looks like an ASTM message');

  const framed = '\x0bMSH|^~\\&|A|B|C|D|20260101||OUL^R22|M7|P|2.5.1\rPID|1||9||Doe^Jane\rSPM|1|REAL123\rOBX|1|ST|T||5\r\x1c\r';
  await message().fill('');
  await message().evaluate((field, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    field.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, framed);
  await expect(message()).toHaveValue(/^<VT>MSH.*<CR>\nPID/);
  await expect(page.getByLabel('Send exactly as it is')).toBeChecked();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(conversation()).toContainText('The LIS accepted the message.');
  expect(received.join('')).toBe(framed);

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Remove Patient Data' }).click();
  await expect(message()).not.toHaveValue(/Doe|REAL123|<VT>/);
  await expect(message()).toHaveValue(/SIM-0001/);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Save Message' }).click();
  await page.locator('#ask-name').fill('My case');
  await page.locator('#ask-ok').click();
  await expect(page.locator('#ask')).toBeHidden();
  await message().fill('');
  await page.getByRole('button', { name: 'Open' }).click();
  await page.getByRole('button', { name: 'My case', exact: true }).click();
  await expect(message()).toHaveValue(/SIM-0001/);
  expect(readFileSync(path.join(profile, 'acknak.json'), 'utf8')).toContain('My case');
});

test('names the record and the field at the cursor', async () => {
  await add('Test', 'other', 5001);
  await message().fill('MSH|^~\\&|A|B\nSPM|1|S-77\nOBX|1|ST|HIV^HIV load|1|1250|cp/mL|||||F');
  const cursor = (place: string, extra = 0) => message().evaluate((field: HTMLTextAreaElement, at) => {
    field.focus();
    field.setSelectionRange(field.value.indexOf(at.place) + at.extra, field.value.indexOf(at.place) + at.extra);
  }, { place, extra });
  const current = () => page.locator('#fields [aria-current=true]');
  await cursor('1250', 2);
  await expect(page.locator('#field-now')).toContainText('Test result, OBX-5 Result value');
  await expect(current()).toHaveText('OBX-5 Result value1250');
  for (let count = 0; count < 4; count++) await message().press('ArrowRight');
  await expect(current()).toHaveText('OBX-6 Unitscp/mL');
  await page.getByRole('button', { name: /OBX-3/ }).click();
  await expect(page.locator('#field-now')).toContainText('OBX-3 Test (observation ID)');
  await expect(page.locator('#field-now')).toContainText('Part 1 (Code): HIV');
  // Without the rows, the message gets their space, and the bar still names the field
  const height = () => page.locator('#bench .screen').evaluate(screen => screen.clientHeight);
  // The warnings below the message come a moment later, and they take space too
  await expect(page.locator('#problems li').first()).toBeVisible();
  const before = await height();
  await page.getByRole('button', { name: /^Hide the fields/ }).click();
  await expect(page.locator('#fields')).toBeHidden();
  // A small window shows two rows, not three
  expect(await height()).toBeGreaterThan(before + 50);
  await page.getByRole('button', { name: 'Show the fields' }).click();
  await cursor('S-77');
  await expect(current()).toHaveText('SPM-2 Sample IDS-77');
});

test('hides control characters, copies the log, and saves a run that is there after a restart', async () => {
  // The clipboard of the person who runs the tests stays as it is
  await app.evaluate(({ clipboard }) => { clipboard.writeText = copied => { (globalThis as any).copied = copied; }; });
  const copied = () => app.evaluate(() => (globalThis as any).copied as string);
  const { port } = await tool();
  await add('Test', 'other', port);
  await power('Test');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(conversation()).toContainText('The LIS accepted the message.');
  await expect(conversation().getByText('<VT>').first()).toBeVisible();
  await page.locator('#copy').click();
  await expect.poll(copied).toContain('<VT>MSH|');

  await page.getByRole('button', { name: 'Control Characters' }).click();
  await expect(conversation().getByText('<VT>').first()).toBeHidden();
  await page.locator('#copy').click();
  await expect.poll(copied).not.toContain('<VT>');
  expect(await copied()).toContain('-> MSH|');
  expect(await copied()).toContain('SIM-0001');

  // The run keeps the message that was sent, not the one that is open now
  await message().fill('changed later');
  await page.getByRole('button', { name: 'Save Run' }).click();
  await page.locator('#ask-name').fill('First run');
  await page.locator('#ask-ok').click();
  await expect(page.locator('#ask')).toBeHidden();

  await app.close();
  await open();
  await expect(page.getByRole('button', { name: 'Control Characters' })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Saved Runs' }).click();
  await expect(page.getByRole('button', { name: /First run/ })).toBeVisible();
  await expect(page.locator('#run-entries')).toContainText('The LIS accepted the message.');
  await page.getByRole('button', { name: 'Use This Message' }).click();
  await expect(message()).toHaveValue(/SIM-0001/);
  await page.getByRole('button', { name: 'Saved Runs' }).click();
  await page.locator('#remove-run').click();
  await page.locator('#ask-ok').click();
  await expect(page.locator('#no-runs')).toBeVisible();
});

test('sends ASTM with a checksum, and then without one', async () => {
  const received: string[] = [];
  const server = net.createServer(socket => socket.on('error', () => {}).on('data', data => {
    received.push(data.toString());
    if (data.toString() !== '\x04') socket.write('\x06');
  }));
  tools.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  await add('Test', 'abbott-m2000', (server.address() as net.AddressInfo).port);
  await power('Test');
  const sendAll = async () => {
    received.length = 0;
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => received.at(-1)).toBe('\x04');
    return received.join('');
  };
  expect(await sendAll()).toMatch(/\x03[0-9A-F]{2}\r\n/);
  await page.getByLabel('Checksum', { exact: true }).selectOption('Without checksum');
  const plain = await sendAll();
  expect(plain).toMatch(/\x03\r\n/);
  expect(plain).not.toMatch(/\x03[0-9A-F]{2}/);
});

test('a damaged settings file does not stop the start, and is kept', async () => {
  await app.close();
  writeFileSync(path.join(profile, 'acknak.json'), '{"instruments": [');
  await open();
  await expect(page.getByRole('heading', { name: 'No Connections Yet' })).toBeVisible();
  expect(readFileSync(path.join(profile, 'acknak.json.damaged'), 'utf8')).toBe('{"instruments": [');
});

test('an analyzer and a host talk to each other, each as TCP client and as TCP server', async () => {
  for (const [number, hostMode] of (['TCP Server', 'TCP Client'] as const).entries()) {
    const port = await freePort();
    const [host, analyzer] = [`LIS ${number}`, `Machine ${number}`];
    await add(host, '', port, { role: 'Host (LIS)', mode: hostMode, protocol: 'astm-checksum' });
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeHidden();
    await power(host);
    await add(analyzer, 'abbott-m2000', port, { mode: hostMode === 'TCP Server' ? 'TCP Client' : 'TCP Server' });
    await power(analyzer);
    await expect(device(host)).toContainText('Connected');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(conversation()).toContainText('The LIS accepted all parts of the message.');
    await page.getByRole('button', { name: new RegExp(`^${host}`) }).click();
    await expect(page.getByRole('textbox', { name: 'Message' })).toHaveValue(/^H\|[^]*SIM-0001[^]*\nL\|1/);
    await expect(conversation()).toContainText('The host received a message.');
  }
  // The page has the color of the selected role
  const band = () => page.evaluate(() => getComputedStyle(document.body).borderTopColor);
  await expect.poll(band).toBe('rgb(184, 161, 255)');
  await page.getByRole('button', { name: /^Machine 1/ }).click();
  await expect.poll(band).toBe('rgb(255, 201, 31)');
  await page.getByRole('button', { name: /^LIS 1/ }).click();
  // The answer changes at once, without a new start
  await page.getByLabel('How to answer').selectOption('Refuse everything');
  await page.getByRole('button', { name: /^Machine 1/ }).click();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(conversation()).toContainText('The LIS refused the same part 6 times (NAK).');
});

test('the example works with one click, also when its usual port is used', async () => {
  const other = net.createServer();
  tools.push(other);
  // An error means that another program has the port already, which is as good
  await new Promise<void>(resolve => other.once('error', () => resolve()).listen(5001, '127.0.0.1', resolve));
  await page.getByRole('button', { name: 'Try an Example' }).click();
  await expect(page.locator('.device.connected')).toHaveCount(2);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(conversation()).toContainText('The LIS accepted all parts of the message.');
});

test('is light until the person chooses dark or system, and remembers the choice', async () => {
  const colors = () => page.evaluate(() => [document.body, document.querySelector('#add-first')!].map(part => getComputedStyle(part).backgroundColor));
  const [light, dark] = [['rgb(215, 215, 215)', 'rgb(255, 201, 31)'], ['rgb(41, 41, 41)', 'rgb(243, 205, 85)']];
  await options();
  await expect(page.getByRole('radio', { name: 'Light' })).toBeChecked();
  expect(await colors()).toEqual(light);
  await page.getByRole('radio', { name: 'Dark' }).check();
  await expect.poll(colors).toEqual(dark);
  await app.close();
  await open();
  await options();
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
  expect(await colors()).toEqual(dark);
  await page.getByRole('radio', { name: /System/ }).check();
  await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('system');
});

test('connections from version 0.1 are still there, as analyzers', async () => {
  await app.close();
  const old = { id: 'a', name: 'Old one', type: 'other', protocol: 'hl7', mode: 'client', host: '127.0.0.1', port: 5001, message: 'MSH|^~\\&|A', exact: false };
  writeFileSync(path.join(profile, 'acknak.json'), JSON.stringify({ instruments: [old], messages: [] }));
  await open();
  await expect(device('Old one')).toContainText('Analyzer');
  await expect(message()).toHaveValue('MSH|^~\\&|A');
});

test('makes one sound when a connection starts, and none when the sound is off', async () => {
  await page.evaluate(() => {
    const start = OscillatorNode.prototype.start;
    (window as any).sounds = 0;
    OscillatorNode.prototype.start = function (when) { (window as any).sounds++; start.call(this, when); };
  });
  const sounds = () => page.evaluate(() => (window as any).sounds);
  // As on a slow computer: the clock goes one second forward at each look
  await page.evaluate(() => { let late = 0; const now = performance.now.bind(performance); performance.now = () => now() + 1000 * ++late; });
  await page.getByRole('button', { name: 'Try an Example' }).click();
  await expect(page.locator('.device.connected')).toHaveCount(2);
  expect(await sounds()).toBe(1);
  await options();
  await page.getByRole('button', { name: 'Connection sound' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Stop All' }).click();
  await expect(page.locator('.device.stopped')).toHaveCount(2);
  await page.getByRole('button', { name: 'Start All' }).click();
  await expect(page.locator('.device.connected')).toHaveCount(2);
  expect(await sounds()).toBe(1);
  await app.close();
  await open();
  await options();
  await expect(page.getByRole('button', { name: 'Connection sound' })).toHaveAttribute('aria-pressed', 'false');
});

test('refuses a used port and a wrong address, and accepts them after a change', async () => {
  const [port, { port: used }] = [await freePort(), await tool()];
  await add('First', '', port, { role: 'Host (LIS)' });
  await expect(device('First')).toContainText(`127.0.0.1:${port}`);
  await page.getByRole('button', { name: 'Add Connection' }).first().click();
  await page.getByRole('radio', { name: 'Host (LIS)' }).check();
  await page.locator('#set-name').fill('Second');
  const save = () => page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByLabel('Port').fill(String(port));
  await save();
  await expect(page.getByRole('alert')).toContainText(`First waits on port ${port} already.`);
  await page.getByLabel('Port').fill(String(used));
  await expect(page.getByRole('alert')).toBeHidden();
  await save();
  await expect(page.getByRole('alert')).toContainText('Another program on this computer uses port');
  await page.getByLabel('Port').fill(String(await freePort()));
  await page.locator('#set-host').fill('300.1.1.1');
  await save();
  await expect(page.getByRole('alert')).toContainText('300.1.1.1 is not a correct IP address');
  await expect(page.locator('.device')).toHaveCount(1);
  await page.locator('#set-host').fill('0.0.0.0');
  await save();
  await expect(device('Second')).toContainText('0.0.0.0:');

  // A running connection can be saved again with its own port
  await power('Second');
  await expect(device('Second')).toContainText('Waiting');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('#set-save').click();
  await expect(page.locator('#settings')).toBeHidden();
  await expect(device('Second')).toContainText('Waiting');
});

test('explains a whole message on its own screen, without a connection', async () => {
  await page.getByRole('radio', { name: 'Read a Message' }).check();
  await expect(page.getByRole('button', { name: 'Add Connection' })).toHaveCount(0);
  const reader = () => page.getByRole('textbox', { name: 'Message to read' });
  const input = reader();
  await input.fill('H|\\^&|||x\nO|1|S-77||^^^HIV\nR|1|^^^HIV^LOT9|1250|cp/mL||||F\nL|1|N');
  const records = page.locator('#read-records > li');
  await expect(records).toHaveCount(4);
  await expect(records.nth(2)).toContainText('Test result');
  await expect(records.nth(2)).toContainText('LOT9');
  await expect(records.nth(2).getByRole('button', { name: /R\.9/ })).toContainText('final');

  // A row leads to the text, and the cursor in the text leads to the row
  await page.getByRole('button', { name: /R\.4/ }).click();
  expect(await input.evaluate((area: HTMLTextAreaElement) => area.value.slice(area.selectionStart, area.selectionStart + 4))).toBe('1250');
  await input.evaluate((area: HTMLTextAreaElement) => { const place = area.value.indexOf('S-77') + 2; area.setSelectionRange(place, place); });
  await expect(page.locator('#read-records [aria-current]')).toContainText('O.3');
  await page.getByRole('button', { name: 'Show Empty Fields' }).click();
  await expect(page.getByRole('button', { name: /R\.6/ })).toContainText('empty');

  await input.fill('no message');
  await expect(page.getByRole('heading', { name: 'Paste a Message' })).toBeVisible();
  // The text is not saved
  await app.close();
  expect(existsSync(path.join(profile, 'acknak.json')) ? readFileSync(path.join(profile, 'acknak.json'), 'utf8') : '').not.toContain('S-77');
  await open();
  await add('Test', 'other', 5001);
  await expect(message()).toHaveValue(/SIM-0001/);
  await page.getByRole('button', { name: 'Explain the whole message' }).click();
  await expect(reader()).toHaveValue(/SIM-0001/);
  await expect(page.locator('#read-records > li').first()).toContainText('Message header');
  await page.getByRole('radio', { name: 'Connections' }).check();
  await expect(message()).toHaveValue(/SIM-0001/);
});

test('a host gives the test orders that an analyzer asks for, and keeps them after a restart', async () => {
  await page.getByRole('button', { name: 'Try an Example' }).click();
  await expect(page.locator('.device.connected')).toHaveCount(2);
  await device('Test LIS').getByRole('button', { name: 'Test LIS', exact: true }).click();
  await page.getByRole('button', { name: 'Orders', exact: true }).click();
  await page.getByLabel('Sample ID', { exact: true }).fill('S-77');
  await page.getByLabel('Test codes').fill('HIVVL, HBV');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Test orders' }).getByRole('listitem')).toHaveCount(2);
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  await device('Abbott m2000').getByRole('button', { name: 'Abbott m2000', exact: true }).click();
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.getByRole('radio', { name: 'Asks for Orders' }).check();
  await expect(page.getByLabel('Result', { exact: true })).toBeHidden();
  await page.getByLabel('First sample ID').fill('S-77');
  await page.getByRole('button', { name: 'Create Message' }).click();
  await expect(message()).toHaveValue(/Q\|1\|\^S-77\|/);
  await expect(page.locator('#problems li')).toHaveCount(0);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(conversation()).toContainText('The analyzer received orders: S-77 (HIVVL, HBV).');
  // The question stays on the screen, ready to send again
  await expect(message()).toHaveValue(/Q\|1\|\^S-77\|/);

  await app.close();
  await open();
  await device('Test LIS').getByRole('button', { name: 'Test LIS', exact: true }).click();
  await page.getByRole('button', { name: 'Orders', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Test orders' })).toContainText('S-77');
  await expect(page.getByRole('button', { name: 'Send Orders' })).toBeDisabled();
});

test('a host with HL7 answers the question of an analyzer with the test orders', async () => {
  const port = await freePort();
  await add('Host', '', port, { role: 'Host (LIS)', protocol: 'hl7' });
  await power('Host');
  await page.getByRole('button', { name: 'Orders', exact: true }).click();
  await page.getByLabel('Sample ID', { exact: true }).fill('S-88');
  await page.getByLabel('Test codes').fill('70241-5^HIV^LN, HBV');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Test orders' })).toContainText('S-88');
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  await add('Alinity', 'abbott-alinity-m', port);
  await power('Alinity');
  await expect(page.locator('.device.connected')).toHaveCount(2);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.getByRole('radio', { name: 'Asks for Orders' }).check();
  await expect(page.locator('#kind-help')).toContainText('QBP^Q11');
  await page.getByLabel('First sample ID').fill('S-88');
  await page.getByRole('button', { name: 'Create Message' }).click();
  await expect(message()).toHaveValue(/QPD\|WOS\^Work Order Step\^IHELAW\|[^|]+\|S-88\n/);
  await expect(page.locator('#problems li')).toHaveCount(0);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(conversation()).toContainText('The analyzer received orders: S-88 (70241-5, HBV).');

  await device('Host').getByRole('button', { name: 'Host', exact: true }).click();
  await expect(conversation()).toContainText('The analyzer accepted the message.');
});

test('another instrument sends the older HL7 type, and a host changes to it with one click', async () => {
  const port = await freePort();
  await add('Host', '', port, { role: 'Host (LIS)', protocol: 'astm-checksum' });
  await power('Host');
  await page.getByRole('button', { name: 'Add Connection' }).click();
  await expect(page.getByLabel('Message type')).toBeHidden();
  await page.getByLabel('Analyzer type').selectOption('other');
  await page.getByLabel('Message type').selectOption('ORU^R01 2.3.1');
  await page.locator('#set-name').fill('Old Analyzer');
  await page.getByLabel('Port').fill(String(port));
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(message()).toHaveValue(/ORU\^R01\|SIM[^|]+\|P\|2\.3\.1/);
  await expect(page.locator('#problems li')).toHaveCount(0);
  await power('Old Analyzer');
  await expect(page.locator('.device.connected')).toHaveCount(2);
  await page.getByRole('button', { name: 'Send', exact: true }).click();

  await device('Host').getByRole('button', { name: 'Host', exact: true }).click();
  await page.getByRole('button', { name: 'Change to HL7' }).click();
  await expect(device('Host')).toContainText('HL7');
  // The first message got no answer, so a new connection sends it again
  await power('Old Analyzer');
  await expect(device('Old Analyzer')).toContainText('Off');
  await power('Old Analyzer');
  await expect(page.locator('.device.connected')).toHaveCount(2);
  await device('Old Analyzer').getByRole('button', { name: 'Old Analyzer', exact: true }).click();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(conversation()).toContainText('The LIS accepted the message.');
  await expect(conversation()).toContainText('ACK^R01');
});
