# Settings and choices

This page lists every setting of AckNak.

## Connection settings

| Setting | Meaning | At first |
|---|---|---|
| **AckNak acts as** | **Analyzer** sends results. **Host (LIS)** receives them. | Analyzer |
| **Analyzer type** | The kind of messages that **Create** makes | Abbott Alinity m |
| **Name** | The name on the card | The analyzer type, or Test LIS |
| **Protocol** | HL7, ASTM with checksum, or ASTM without checksum | The first protocol of the analyzer type |
| **Message type** | Only for "Other instrument" with HL7. `OUL^R22` is for newer analyzers, and `ORU^R01` for older ones. It works for the next message that you create. | `OUL^R22`, HL7 2.5.1 |
| **AckNak connects as** | **TCP Client** opens the connection. **TCP Server** waits for it. | TCP client for an analyzer, TCP server for a host |
| **Address of the LIS** or **Address of the analyzer** | For a TCP client: the IP address or name of the other computer | `127.0.0.1` |
| **Wait on address** | For a TCP server: `127.0.0.1` accepts only this computer, `0.0.0.0` accepts every computer | `127.0.0.1` |
| **Port** | A number from 1 to 65535 | 5001, or one more than your highest port |

AckNak does not support serial connections (RS232).

## Analyzer types

| Type | Protocol |
|---|---|
| Abbott Alinity m | HL7 |
| Abbott m2000 | ASTM |
| Cepheid GeneXpert | ASTM |
| Roche cobas 4800 | HL7 |
| Roche cobas 5800 | HL7 |
| Roche cobas 6800/8800 | HL7 |
| Roche COBAS TaqMan | ASTM |
| Other instrument | HL7 or ASTM |

## Create a message

| Setting | Meaning | At first |
|---|---|---|
| **The analyzer** | **Sends Results** or **Asks for Orders**. Only with ASTM. | Sends Results |
| **Test** | Shows when the analyzer type has more than one test | The first test |
| **Result** | Choose a result from the list, or type your own | The first result |
| **First sample ID** | With more than one sample, AckNak counts up from here | `SIM-0001` |
| **Samples** | 1 to 200 | 1 |
| **Test time** | Empty means now | Empty |

## Options

| Option | Choices | At first |
|---|---|---|
| Colors | Light, dark, or the same as this computer | Light |
| Sound | A short sound when a connection starts | On |

## Limits

| Limit | Value |
|---|---|
| Size of a file that you open | 5 MB |
| Size of a message that a host receives | 10 MB |
| Received messages that a host keeps | The last 50, until you close AckNak |
| Lines in a conversation | The last 500, until you close AckNak |
| Time that an analyzer waits for an answer | 30 seconds |
| Time before a TCP client tries again | 2 seconds |

## Where AckNak keeps its data

Connections and saved messages are in the file `acknak.json`. Saved runs are in the folder `runs` beside it.

| System | Folder |
|---|---|
| Windows | `%APPDATA%\AckNak` |
| Mac | `~/Library/Application Support/AckNak` |
| Linux | `~/.config/AckNak` |

The files are not encrypted. AckNak sends nothing to the internet.
