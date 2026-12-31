# AckNak

AckNak is an ASTM and HL7 instrument simulator. It plays laboratory instruments. It sends ASTM and HL7 results over the network to a LIS or an interface program, and shows the answers. Use it to test a connection without a real instrument.

The name comes from the two answers in ASTM: ACK (accepted) and NAK (refused). The icon shows `|` and `^`, the characters that separate the fields and their parts.

Connect it only to a test installation. The receiving program saves the results as real ones.

## What it does

- It simulates several instruments at the same time, each with its own connection, message and log.
- It sends HL7, ASTM with checksums, or ASTM without checksums.
- It connects as TCP client, or waits as TCP server.
- It creates sample messages for these instruments: Abbott Alinity m, Abbott m2000, Cepheid GeneXpert, Roche cobas 4800, cobas 5800, cobas 6800/8800 and COBAS TaqMan. The type "Other instrument" gives a general message.
- It sends messages that you type, paste, open from a file, or saved before.
- It explains the record and the field at the cursor.
- It shows a warning when a message looks wrong. You can still send it.
- It shows the conversation with or without control characters, and copies it as text.
- It saves a run: the message that was sent and the conversation. You can open the run later and send its message again.
- It replaces sample IDs, and removes names of patients and operators. Comments can still contain a name, so read the text.

It does not support serial connections (RS232).

## Ways to send

| Way | What it tests |
|---|---|
| Normal | The usual conversation |
| In small pieces, slowly | A slow network |
| Two times | The same message again |
| With one wrong checksum, then correct | The LIS must refuse the wrong frame (ASTM with checksum only) |
| Close the connection in the middle | A power cut or a broken cable |

## Send a text exactly as it is

A pasted text can contain control characters, for example from a network recording. The program shows them by name: `<STX>`, `<ETX>`, `<CR>`. With **Send exactly as it is**, it sends every byte of this text. Without it, the program makes new frames and checksums.

## Start it from the source

You need Node.js 22 or newer.

```bash
npm install
npm start
```

| Command | What it does |
|---|---|
| `npm test` | Tests the messages and the connections |
| `npm run e2e` | Tests the window |
| `npm run package` | Makes an installer for this computer in `release/` |

## Where it keeps the data

The instruments and saved messages are in one file on this computer, `acknak.json`, in the data folder of the program. Each saved run is one file in the folder `runs` beside it. To send a run to somebody, select **Saved Runs**, then **Show Files**, and copy its file.

The files are not encrypted. Do not save messages with real patient data.
