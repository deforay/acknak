# Test an analyzer

This page shows how to receive results from a real analyzer when the LIS is not ready. AckNak acts as the LIS, which it calls a host.

You need these facts about the analyzer:

- whether it is a TCP client or a TCP server. Most analyzers are TCP clients.
- its protocol: HL7, ASTM with checksum, or ASTM without checksum

## Add the host

1. Select the **+** after the last connection. If you have no connections yet, select **Add Connection**.
2. Below **AckNak acts as**, select **Host (LIS)**.
3. Choose the **Protocol** of the analyzer.
4. Below **AckNak connects as**, select the opposite of the analyzer:

    | The analyzer is a | Select | Enter |
    |---|---|---|
    | TCP client | **TCP Server** | `0.0.0.0` and a free port |
    | TCP server | **TCP Client** | The IP address and the port of the analyzer |

5. With **TCP Server**, read the line below the address. It shows the IP address of this computer. The analyzer needs this address and the port.
6. Select **Add**.

## Receive a result

1. Switch the host on with the switch on its card. The card shows **Waiting**.
2. Enter the address and the port in the settings of the analyzer. The card shows **Connected** when the analyzer connects.
3. Send a result from the analyzer.

The conversation shows **The host received a message.** The message is in the black area. Click on a field to see what it means.

!!! note "The firewall can ask"

    Windows and Mac can ask whether AckNak may accept connections from the network. Allow it, or the analyzer cannot connect.

The host reads the version and the type of an HL7 message from the message, so you do not set them.

To tell the analyzer which tests to do, see [Give and ask for test orders](test-orders.md).

## Protect patients

A real analyzer can send real patient data. AckNak keeps received messages only until you close it.

Do not save or share such a message as it is. To remove the patient data first:

1. Copy the received text.
2. Paste it into the black area of an analyzer connection.
3. Select the three dots above it.
4. Select **Remove Patient Data**.
5. Read the text. A comment can still contain a name.
