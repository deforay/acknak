# AckNak

AckNak is an ASTM and HL7 simulator for laboratory connections. Each connection has one of two roles:

- **Analyzer:** AckNak sends results over the network to a LIS or an interface program, and shows the answers.
- **Host (LIS):** AckNak receives results from an analyzer, checks them and answers them.

Use it to test one side of a connection when the other side is not there.

The name comes from the two answers in ASTM: ACK (accepted) and NAK (refused). The icon shows `|` and `^`, the characters that separate the fields and their parts.

As analyzer, connect it only to a test installation. The receiving program saves the results as real ones.

## What it does

- It runs several connections at the same time, each with its own role, message and conversation.
- It sends HL7, ASTM with checksums, or ASTM without checksums.
- An analyzer or a host can be a TCP client or a TCP server.
- You set the IP address and the port of each connection. AckNak refuses a port that another connection or program uses.
- A host shows each received message, with all its fields explained.
- It creates sample messages for these instruments: Abbott Alinity m, Abbott m2000, Cepheid GeneXpert, Roche cobas 4800, cobas 5800, cobas 6800/8800 and COBAS TaqMan. The type "Other instrument" gives a general message.
- It sends messages that you type, paste, open from a file, or saved before.
- It explains the record and the field at the cursor.
- It shows a warning when a message looks wrong. You can still send it.
- It shows the conversation with or without control characters, and copies it as text.
- It makes a short sound when a connection starts. You can switch the sound off in **Options**, the gear at the top.
- It has light, dark and system colors. Choose them in **Options**. Light is the default. Yellow shows an analyzer, and violet shows a host.
- It saves a run: the message and the conversation. You can open the run later and send its message again.
- It replaces sample IDs, and removes names of patients and operators. Comments can still contain a name, so read the text.

It does not support serial connections (RS232).

## Read a message

Select **Read a Message** at the top to see what a message means. This needs no connection. Paste an ASTM or HL7 message, or open a file. AckNak names every record, every field and every part of a field. Select a row to find it in the text.

AckNak does not send or save the text on this screen.

## Ways to send

| Way | What it tests |
|---|---|
| Normal | The usual conversation |
| In small pieces, slowly | A slow network |
| Two times | The same message again |
| With one wrong checksum, then correct | The LIS must refuse the wrong frame (ASTM with checksum only) |
| Close the connection in the middle | A power cut or a broken cable |

## Ways to answer as a host

| Way | What it tests |
|---|---|
| Accept correct messages | The usual conversation. A wrong checksum is refused. |
| Refuse one time, then accept | The analyzer must send the refused part again |
| Refuse everything | The analyzer must stop and show an error |
| Answer 5 seconds late | A slow LIS |
| Do not answer | The analyzer must stop waiting after some time |
| Close the connection | A LIS that stops in the middle |

A host does not answer questions about test orders yet.

## Send a text exactly as it is

A pasted text can contain control characters, for example from a network recording. The program shows them by name: `<STX>`, `<ETX>`, `<CR>`. With **Send exactly as it is**, it sends every byte of this text. Without it, the program makes new frames and checksums.

## Start it from the source

You need Node.js 22 or newer.

```bash
npm install
npm start
```

`npm start` watches the source. After a change of the page, the window loads again and the connections stay. After a change of the main program, AckNak starts again.

| Command | What it does |
|---|---|
| `npm test` | Tests the messages and the connections |
| `npm run e2e` | Tests the window |
| `npm run package` | Makes an installer for this computer in `release/` |

## Versions

The version is in **Options**, the gear at the top. [CHANGELOG.md](CHANGELOG.md) lists what changed in each version.

## Where it keeps the data

The connections and saved messages are in one file on this computer, `acknak.json`, in the data folder of the program. Each saved run is one file in the folder `runs` beside it. To send a run to somebody, select **Saved Runs**, then **Show Files**, and copy its file.

The files are not encrypted. Do not save messages with real patient data.
