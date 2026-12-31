# Problems

Find what you see on the screen, and do what the table says. The reason is on the card or in the conversation.

## The connection does not start

| You see | Do this |
|---|---|
| **Waiting** does not change, and AckNak is a TCP client | Check that the LIS or analyzer runs, and that the address and port are correct. |
| **Waiting** does not change, and AckNak is a TCP server | Check the address and port in the other program. For another computer, the address in AckNak must be `0.0.0.0`. Allow AckNak in the firewall. |
| **No program answers on this address and port. AckNak tries again.** | Start the other program, or correct the port. |
| **Port ... is used by another program or connection** | Close the other program, or choose another port. |
| **Another program on this computer uses port ... already.** | Choose another port. |
| **... is not an address of this computer.** | Choose an address from the list in the field, or `0.0.0.0`. |
| **This computer does not allow port ...** | Choose a port above 1024. |

One side must be a TCP client and the other side a TCP server. Two clients never find each other.

## The LIS does not accept the message

| You see | Do this |
|---|---|
| **The LIS refused this part (NAK).** | Check the choice of checksum: both sides must use the same. |
| **The LIS refused the same part 6 times (NAK).** | The LIS does not accept this message. Check the protocol, and look at the errors in the LIS. |
| **The LIS did not answer in 30 seconds.** | Check the protocol: a LIS for HL7 does not answer ASTM. |
| The LIS accepted the message, but shows no result | Check that the sample ID and the name of the test exist in the LIS. |

## The host does not accept the message

| You see | Do this |
|---|---|
| **This looks like ASTM, but this host uses HL7.** | Select **Change to ASTM** below this line, and send the message again. |
| **This looks like HL7, but this host uses ASTM.** | Select **Change to HL7** below this line, and send the message again. |
| **The frame number is ..., but ... is correct.** | The analyzer does not count its frames as ASTM asks. Save the run, and ask the maker of the analyzer. |
| **The checksum is ..., but ... is correct.** | If the analyzer sends no checksums, choose **Without checksum**. |
| **This text came without a frame (STX to ETX), so the host does not read it.** | The analyzer does not use the usual ASTM frames. Save the run, and ask the maker of the analyzer. |
| **The message does not start with MSH.** | The text is not a complete HL7 message. |
| **The message is longer than 10 MB. AckNak closes the connection.** | Send fewer results in one message. |
| **A new connection replaces the one before** | A host takes one connection at a time. Add one host with its own port for each analyzer. |

## Something else

If AckNak shows something that is not here, [write to us on GitHub](https://github.com/deforay/acknak/issues). Remove patient data from pictures and texts first.
