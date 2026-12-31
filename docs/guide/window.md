# The window

The window has the connections at the top, the message on the left and the conversation on the right.

![The AckNak window](../assets/images/window.png)

## At the top

| Part | What it does |
|---|---|
| **Connections** | Shows your analyzers and hosts |
| **Read a Message** | [Explains a message](read-a-message.md) without a connection |
| **Start All**, **Stop All** | Switches all connections on or off. Shows with two or more connections. |
| **Send All** | Sends the message of each connected analyzer. Shows with two or more analyzers. |
| **Options**, the gear | Light, dark or system colors, the sound, and the version |

## The connections

Each connection has a card. Select a card to see its message and its conversation.

| On the card | Meaning |
|---|---|
| Microscope, yellow | AckNak acts as an analyzer |
| Two boxes, violet | AckNak acts as a host (LIS) |
| Switch | Starts and stops the connection |
| Gear | Opens the settings of this connection |
| Grey dot, **Off** | The connection is stopped |
| Orange dot, **Waiting** | The other side is not connected yet |
| Green dot, **Connected** | Both sides are connected |
| Red dot, **Cannot start** | Something is wrong. The conversation shows the reason. |

The **+** after the last card adds a connection.

## The message

The black area contains the message. For an analyzer, you can change the text. For a host, it shows what the host received, and you can choose an older message above it.

The bar below the message explains the field at the cursor. The arrow on the right of the bar hides the rows, for more space for the message.

Below the bar, AckNak warns you when a message looks wrong. You can still send it.

## The conversation

The conversation shows everything that was sent and received, with the time. AckNak keeps the last 500 lines of each connection until you close it.

| Button | What it does |
|---|---|
| **¶** | Shows or hides control characters, frame numbers and checksums |
| **Saved Runs** | Opens the runs that you saved |
| **Save Run** | [Saves the message and the conversation](runs.md) |
| Two pages | Copies the conversation as text |
| Broom | Clears the conversation |
