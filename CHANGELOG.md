# Changelog

Versions follow [Semantic Versioning](https://semver.org). Before 1.0.0, a new middle number can also change how something works.

## Unreleased

- Test orders with HL7, in the format IHE LAW. A host answers the question of an analyzer (`QBP^Q11`) with its orders (`OML^O33`). It can also send the orders without a question.
- An HL7 analyzer can ask for orders and accept them.
- With HL7, both sides can send at the same time. Before, AckNak ignored a message that came while it waited for an answer.
- A test code can have a name and a coding system, for example `70241-5^HIV^LN`.
- **Remove Patient Data** also replaces the sample ID in an HL7 question.
- The conversation and the field panel explain the new HL7 messages.

## 0.5.0

- Test orders with ASTM. A host has a list of **Orders**. It answers an analyzer that asks for the tests of a sample, and it can also send the orders without a question.
- An analyzer can ask for orders: select **Create**, then **Asks for Orders**.
- **Message type** for the analyzer type "Other instrument": `OUL^R22` with HL7 2.5.1, or `ORU^R01` with HL7 2.3.1, 2.4 or 2.5.1.
- When a message has the other protocol, the conversation has a button that changes the host to it.
- The host refuses an ASTM frame with a wrong number. The analyzer has a new choice, **One wrong frame number, then correct**.
- Long ASTM records are cut into frames of 240 characters.
- The answer to an HL7 message names its event, such as `ACK^R01`.
- A very long answer without an end does not stop AckNak any more.
- A connection that you switch off while it sends shows **Off**, and not **Cannot start**.

## 0.4.0

- Calmer window. Only **Send** is a raised button, and the message has more space.
- Colors, sound and version are in **Options**, the gear at the top.
- **Save Message** and **Remove Patient Data** are in the menu with three dots, above the message.
- **Connection Settings** is on the card of the connection. The **+** after the last card adds a connection.
- **Start All** and **Stop All** show with two or more connections, and **Send All** with two or more analyzers.
- **Show Empty Fields** is only on the screen **Read a Message**.
- A choice that makes a fault on purpose, such as a wrong checksum, has its own color.
- AckNak makes one sound for one connection, also on a slow computer.
- A host reads very long messages faster.

## 0.3.0

- New screen **Read a Message**. It explains every record and field of a pasted message, without a connection.
- A host drops a message without an end and reads the next one. It closes the connection when a message is longer than 10 MB.
- New icon colors: slate and yellow.

## 0.2.0

- AckNak can act as a host (LIS). It receives ASTM and HL7 messages, checks them and answers them.
- A host can refuse a message, answer late, not answer, or close the connection, to test how an analyzer reacts.
- Every connection can be an analyzer or a host, and a TCP client or a TCP server.
- A short sound tells that a connection started. It can be switched off.
- The settings refuse a wrong IP address and a port that is used already. Each device shows its address and port.
- One bar names the field at the cursor. The rows with all fields can be hidden, for more space for the message.
- The conversation says in plain words what was sent and received.
- New look, with light, dark and system colors. Light is the default. Yellow shows an analyzer, and violet shows a host.
- The program shows its version.

## 0.1.0

- First version. Several simulated analyzers send ASTM and HL7 messages at the same time.
