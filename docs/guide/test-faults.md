# Test faults on purpose

A good connection also works when something goes wrong. This page shows how to make a fault, and what the other side must do.

The choice is below the message. A choice that makes a fault has its own color, so you do not forget it.

<video controls muted playsinline preload="metadata" width="100%" poster="../../assets/videos/fault-poster.jpg" aria-label="Video: send a message with a wrong checksum">
  <source src="../../assets/videos/fault.mp4" type="video/mp4">
</video>

## Faults of an analyzer

Choose one of these beside **Send**, then select **Send**.

| Choice | What it tests | The LIS must |
|---|---|---|
| **Send normally** | The usual conversation | Save the result one time |
| **In small pieces, slowly** | A slow network | Save the result one time |
| **Two times** | The same message again | Not make two results |
| **One wrong checksum, then correct** | A damaged message. Only for ASTM with checksum. | Refuse the wrong part, and accept the correct one |
| **One wrong frame number, then correct** | A part of the message that got lost. Only for ASTM. | Refuse the wrong part, and accept the correct one |
| **Close the connection in the middle** | A power cut or a broken cable | Not save half of a result, and accept the next connection |

## Faults of a host

Choose one of these below the received message. It stays until you change it, also after a restart.

| Choice | What it tests | The analyzer must |
|---|---|---|
| **Accept correct messages** | The usual conversation | Show that the result was sent |
| **Refuse one time, then accept** | A short problem in the LIS | Send the refused part again |
| **Refuse everything** | A LIS that accepts nothing | Stop, and show an error |
| **Answer 5 seconds late** | A slow LIS | Wait |
| **Do not answer** | A LIS that hangs | Stop waiting after some time, and show an error |
| **Close the connection** | A LIS that stops in the middle | Connect again, and send the result again |

When the test is finished, choose **Send normally** or **Accept correct messages** again.
