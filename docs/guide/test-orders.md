# Give and ask for test orders

A test order tells the analyzer which tests to do for a sample. This page shows how to test both sides. AckNak exchanges test orders with ASTM only.

To see it first, select **Try an Example** in an empty AckNak. The example host has an order for the sample `SIM-0001`.

## Give orders to an analyzer

1. Select the card of the host.
2. Select **Orders** above the black area.
3. Enter the **Sample ID**.
4. Enter the **Test codes**. Put a comma between two codes. The analyzer must know these codes.
5. Select **Add**.
6. Scan the sample at the analyzer, or let the analyzer ask for its orders.

The conversation shows **The analyzer asks for the tests of ...**, and the host sends the orders. If the sample is not in the list, the host answers that it has no order.

To change an order, select it in the list, change the test codes, and select **Add**.

Some analyzers do not ask. For these, select **Orders**, then **Send Orders**. The host sends the complete list.

## Ask a LIS for orders

1. Select the card of the analyzer.
2. Select **Create**.
3. Select **Asks for Orders**.
4. Enter the **First sample ID**. The LIS must have an order for this sample.
5. Select **Create Message**.
6. Select **Send**.

The conversation shows the answer:

| You see | Meaning |
|---|---|
| **The analyzer received orders: ...** | The LIS sent the tests for the sample. |
| **The LIS has no order for this sample.** | The LIS does not know the sample, or it has no open test. |
| Nothing after **The LIS accepted all parts of the message.** | The LIS took the question and did not answer it. Check whether it supports questions. |

## When both sides send at the same moment

ASTM lets only one side send at a time. If both start together, the analyzer goes first. AckNak follows this rule on both sides, and the conversation says so.
