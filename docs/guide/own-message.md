# Send your own message

This page shows how to send a message that you typed, copied or saved, instead of one that AckNak made.

You need an analyzer connection. To add one, see [Test a LIS](test-a-lis.md#add-the-analyzer).

## Put the message into AckNak

| You have | Do this |
|---|---|
| A text | Select the black area, delete the old text, and paste yours |
| A file | Select **Open**, then **Open File** |
| A message that you saved before | Select **Open**, then select its name |

Write one record on each line. AckNak adds the frames, the checksums and the line ends when it sends.

## Remove patient data

1. Select the three dots above the message.
2. Select **Remove Patient Data**. AckNak replaces the sample IDs, and removes the names of patients and operators.
3. Read the text. A comment can still contain a name.

## Send every character as it is

A recording from the network can contain control characters. AckNak shows them by name, for example `<STX>`, `<ETX>` and `<CR>`.

For such a text, AckNak shows the choice **Send exactly as it is**:

- With this choice, AckNak sends every character of your text and changes nothing.
- Without it, AckNak makes new frames and checksums.

## Keep the message

1. Select the three dots above the message.
2. Select **Save Message**.
3. Enter a name.

A saved message with the same name is replaced.
