---
hide: [navigation, toc]
---
# AckNak user guide

AckNak tests the connection between a laboratory analyzer and a LIS when one of the two is not there.

It sends and receives real ASTM and HL7 messages over the network. It can act as the analyzer, as the LIS, or as both at the same time.

![The AckNak window with one analyzer and one host that are connected](assets/images/window.png)

<div class="grid cards" markdown>

-   :material-flag-outline:{ .lg .middle } __Start here__

    ---

    Install AckNak and send a message in a few minutes. You need no analyzer and no LIS.

    [:octicons-arrow-right-24: Install AckNak](guide/install.md)

    [:octicons-arrow-right-24: Send your first message](guide/first-message.md)

    [:octicons-arrow-right-24: The window](guide/window.md)

-   :material-lan-connect:{ .lg .middle } __Test a connection__

    ---

    Put AckNak in the place of the side that is missing.

    [:octicons-arrow-right-24: Test a LIS](guide/test-a-lis.md)

    [:octicons-arrow-right-24: Test an analyzer](guide/test-an-analyzer.md)

    [:octicons-arrow-right-24: Test faults on purpose](guide/test-faults.md)

-   :material-text-search:{ .lg .middle } __Work with messages__

    ---

    See what each part of a message means, or send a message of your own.

    [:octicons-arrow-right-24: Read a message](guide/read-a-message.md)

    [:octicons-arrow-right-24: Send your own message](guide/own-message.md)

    [:octicons-arrow-right-24: Save and share a run](guide/runs.md)

-   :material-lifebuoy:{ .lg .middle } __Something is wrong__

    ---

    Find what you see on the screen in a table, and what to do about it.

    [:octicons-arrow-right-24: Problems](guide/problems.md)

    [:octicons-arrow-right-24: Settings and choices](guide/settings.md)

</div>

## Words in this guide

| Word | Meaning |
|---|---|
| Analyzer | The laboratory instrument that measures samples and sends results |
| LIS | The laboratory information system that receives the results |
| Host | The side that receives the messages. AckNak uses this word when it acts as a LIS. |
| TCP client | The side that opens the connection |
| TCP server | The side that waits for the connection on a port |
| ACK | The answer "accepted" |
| NAK | The answer "refused" |
