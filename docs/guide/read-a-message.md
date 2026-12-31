# Read a message

This page shows how to find out what a message means. You need no connection, and AckNak does not send or save the text.

<video controls muted playsinline preload="metadata" width="100%" poster="../../assets/videos/read-poster.jpg" aria-label="Video: read a message">
  <source src="../../assets/videos/read.mp4" type="video/mp4">
</video>

1. Select **Read a Message** at the top.
2. Paste an ASTM or HL7 message on the left. For a file, select **Open File**.

AckNak recognizes the protocol. On the right, it explains every record and every field.

![A message on the left, and the meaning of each field on the right](../assets/images/read.png)

| To do this | Do that |
|---|---|
| Find a field in the text | Select its row on the right |
| Find out what a part of the text means | Click on it in the text |
| See the fields without a value | Select **Show Empty Fields** |

A field can have several parts. For example, `HIVVL^HIV viral load^L` has a code, a text and a coding system. AckNak shows each part on its own line.

If the message has a fault that AckNak knows, a warning shows below the text.

To read a message from the **Connections** screen in the same way, select the button with lines and a magnifying glass on the bar below the message.
