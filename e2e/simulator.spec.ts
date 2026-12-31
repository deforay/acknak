import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as net from 'node:net';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

let app: ElectronApplication;
let page: Page;
let profile: string;
let tools: net.Server[] = [];

async function open(): Promise<void> {
  app = await electron.launch({ args: [path.join(__dirname, '..'), `--user-data-dir=${profile}`], env: { ...process.env, ACKNAK_IN_BACKGROUND: '1' } as Record<string, string> });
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
async function add(name: string, type: string, port: number): Promise<void> {
  await page.getByRole('button', { name: 'Add Instrument' }).filter({ visible: true }).first().click();
  await page.getByLabel('Instrument type').selectOption(type);
  await page.getByLabel('Name', { exact: true }).filter({ visible: true }).fill(name);
  await page.getByLabel('Port').fill(String(port));
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('#name')).toHaveText(name);
}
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
  await expect(page.getByRole('heading', { name: 'No Instruments Yet' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start All' })).toBeDisabled();
  const [first, second] = [await tool(), await tool()];
  await add('Cobas A', 'roche-cobas-4800', first.port);
  await expect(message()).toHaveValue(/SIM-0001&ROCHE/);
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  await add('Alinity B', 'abbott-alinity-m', second.port);
  await message().fill((await message().inputValue()).replaceAll('SIM-0001', 'MY-OWN-1'));

  await page.getByRole('button', { name: 'Start All' }).click();
  await expect(page.locator('.card.connected')).toHaveCount(2);
  await page.getByRole('button', { name: 'Send All' }).click();
  await expect(conversation()).toContainText('The LIS accepted the message.');
  expect(second.received.join('')).toContain('MY-OWN-1');
  await page.getByRole('button', { name: 'Cobas A' }).click();
  await expect(conversation()).toContainText('The LIS accepted the message.');
  expect(first.received.join('')).toContain('SIM-0001&ROCHE');

  await app.close();
  await open();
  await page.getByRole('button', { name: 'Alinity B' }).click();
  await expect(message()).toHaveValue(/MY-OWN-1/);
  await expect(page.locator('#state')).toHaveText('Stopped');
});

test('a pasted message is checked, cleaned, saved, and sent as it is', async () => {
  const { port, received } = await tool();
  await add('Test', 'other', port);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('#state')).toHaveText('Connected');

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

  await page.getByRole('button', { name: 'Remove Patient Data' }).click();
  await expect(message()).not.toHaveValue(/Doe|REAL123|<VT>/);
  await expect(message()).toHaveValue(/SIM-0001/);
  await page.getByRole('button', { name: 'Save Message' }).click();
  await page.locator('#ask-name').fill('My case');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await message().fill('');
  await page.getByLabel('Saved messages').selectOption('');
  await page.getByLabel('Saved messages').selectOption('My case');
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
  await cursor('1250', 2);
  await expect(page.locator('#field-text')).toContainText('OBX Test result');
  await expect(page.locator('#field-text')).toContainText('OBX-5 Result value: 1250');
  await message().press('End');
  await expect(page.locator('#field-text')).toContainText('OBX-11 Result status: F (final)');
  await page.getByRole('button', { name: 'All Fields' }).click();
  await page.getByRole('button', { name: /OBX-3/ }).click();
  await expect(page.locator('#field-text')).toContainText('OBX-3 Test (observation ID)');
  await expect(page.locator('#field-text')).toContainText('Part 1 (Code): HIV');
  await cursor('S-77');
  await expect(page.locator('#field-text')).toContainText('SPM-2 Sample ID: S-77');
});

test('hides control characters, copies the log, and saves a run that is there after a restart', async () => {
  // The clipboard of the person who runs the tests stays as it is
  await app.evaluate(({ clipboard }) => { clipboard.writeText = copied => { (globalThis as any).copied = copied; }; });
  const copied = () => app.evaluate(() => (globalThis as any).copied as string);
  const { port } = await tool();
  await add('Test', 'other', port);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(conversation()).toContainText('The LIS accepted the message.');
  await expect(conversation().getByText('<VT>').first()).toBeVisible();
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect.poll(copied).toContain('<VT>MSH|');

  await page.getByRole('button', { name: 'Control Characters' }).click();
  await expect(conversation().getByText('<VT>').first()).toBeHidden();
  await page.getByRole('button', { name: /Copy|Copied/ }).click();
  await expect.poll(copied).not.toContain('<VT>');
  expect(await copied()).toContain('-> MSH|');
  expect(await copied()).toContain('SIM-0001');

  // The run keeps the message that was sent, not the one that is open now
  await message().fill('changed later');
  await page.getByRole('button', { name: 'Save Run' }).click();
  await page.getByLabel('Name', { exact: true }).filter({ visible: true }).fill('First run');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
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
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const sendAll = async () => {
    received.length = 0;
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => received.at(-1)).toBe('\x04');
    return received.join('');
  };
  expect(await sendAll()).toMatch(/\x03[0-9A-F]{2}\r\n/);
  await page.locator('#checksum').selectOption('Without');
  await expect(page.locator('#address')).toContainText('ASTM without checksum');
  const plain = await sendAll();
  expect(plain).toMatch(/\x03\r\n/);
  expect(plain).not.toMatch(/\x03[0-9A-F]{2}/);
});

test('a damaged settings file does not stop the start, and is kept', async () => {
  await app.close();
  writeFileSync(path.join(profile, 'acknak.json'), '{"instruments": [');
  await open();
  await expect(page.getByRole('heading', { name: 'No Instruments Yet' })).toBeVisible();
  expect(readFileSync(path.join(profile, 'acknak.json.damaged'), 'utf8')).toBe('{"instruments": [');
});
