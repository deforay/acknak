# Test a LIS

This page shows how to send results to a LIS or an interface program when the real analyzer is not there.

<video controls muted playsinline preload="metadata" width="100%" poster="../../assets/videos/lis-poster.jpg" aria-label="Video: add an analyzer and send a result to a LIS">
  <source src="../../assets/videos/lis.mp4" type="video/mp4">
</video>

!!! warning "Use a test installation"

    The LIS cannot see that the results come from a simulator. It saves them as real results. Never connect AckNak to the LIS that a laboratory works with.

You need these facts about the LIS:

- its IP address and its port
- whether it is a TCP server or a TCP client
- its protocol: HL7, ASTM with checksum, or ASTM without checksum

## Add the analyzer

1. Select the **+** after the last connection. If you have no connections yet, select **Add Connection**.
2. Below **AckNak acts as**, select **Analyzer**.
3. Choose the **Analyzer type**. For an analyzer that is not in the list, choose **Other instrument**.
4. Choose the **Protocol**.
5. Below **AckNak connects as**, select the opposite of the LIS:

    | The LIS is a | Select | Enter |
    |---|---|---|
    | TCP server | **TCP Client** | The IP address and the port of the LIS |
    | TCP client | **TCP Server** | `0.0.0.0` and a free port. Then enter the IP address of this computer and the port in the LIS. |

6. Select **Add**.

If the LIS runs on the same computer, use the address `127.0.0.1`.

## Send a result

1. Switch the connection on with the switch on its card. Wait until the card shows **Connected**.
2. Select **Create**.
3. Choose the test and the result.
4. Enter the **First sample ID**. To find the result in the LIS, use a sample that exists there.
5. Select **Create Message**.
6. Select **Send**.

## Check the result

The conversation ends with one of these lines:

| Protocol | The LIS accepted the message |
|---|---|
| ASTM | **The LIS accepted all parts of the message.** |
| HL7 | **The LIS accepted the message.** |

Then look for the sample in the LIS. An accepted message is not always a saved result: the LIS can accept a message and still not know the sample.

If something else happens, see [Problems](problems.md).
