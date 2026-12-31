# Changelog

Versions follow [Semantic Versioning](https://semver.org). Before 1.0.0, a new middle number can also change how something works.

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
