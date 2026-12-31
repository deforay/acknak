# AckNak

AckNak is an ASTM and HL7 simulator for laboratory connections. Each connection has one of two roles:

- **Analyzer:** AckNak sends results over the network to a LIS or an interface program, and shows the answers.
- **Host (LIS):** AckNak receives results from an analyzer, checks them and answers them.

Use it to test one side of a connection when the other side is not there.

The name comes from the two answers in ASTM: ACK (accepted) and NAK (refused). The icon shows `|` and `^`, the characters that separate the fields and their parts.

As analyzer, connect it only to a test installation. The receiving program saves the results as real ones.

![The AckNak window](docs/assets/images/window.png)

## What it does

- It runs several connections at the same time, each with its own role, message and conversation.
- It sends HL7, ASTM with checksums, or ASTM without checksums.
- An analyzer or a host can be a TCP client or a TCP server.
- You set the IP address and the port of each connection. AckNak refuses a port that another connection or program uses.
- A host gives test orders to an analyzer, and an analyzer asks a LIS for them. This works with ASTM, and with HL7 in the format IHE LAW.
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

The text of the user guide is in `docs/`. To see it as a site, run:

```bash
uvx --with-requirements docs/requirements-lock.txt mkdocs serve
```

## More

- [User guide](https://deforay.github.io/acknak/): installation, tasks, problems and all settings
- [CHANGELOG.md](CHANGELOG.md): what changed in each version

Do not save messages with real patient data. The files of AckNak are not encrypted.
