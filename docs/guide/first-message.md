# Send your first message

In this lesson, we send a result from a simulated analyzer to a simulated LIS. AckNak plays both sides, so you need nothing else.

<video controls muted playsinline preload="metadata" width="100%" poster="../../assets/videos/first-poster.jpg" aria-label="Video: send your first message">
  <source src="../../assets/videos/first.mp4" type="video/mp4">
</video>

1. Open AckNak and select **Try an Example**.

    AckNak adds two connections: the analyzer **Abbott m2000** and the host **Test LIS**. After a moment, both show a green dot and **Connected**.

    ![Two cards, both connected, and a message that is ready to send](../assets/images/example.png)

    Notice the black area. It already contains a message with one result.

2. Select **Send**.

    The conversation on the right fills with lines. The last line is **The LIS accepted all parts of the message.**

    ![The conversation after the message was sent](../assets/images/window.png)

    Notice that each line says in plain words what happened. After each part that the analyzer sends, the LIS answers **ACK Accepted**.

3. Select the card **Test LIS**.

    The window turns violet, because you now look at the side of the LIS. The black area shows the message that it received.

4. Click on a word in the message.

    The bar below the message names the field, for example **Result value**.

    ![The received message on the side of the LIS](../assets/images/host.png)

You sent a message, saw the answers to it, and read it on the other side. To do the same with a real system, continue with [Test a LIS](test-a-lis.md) or [Test an analyzer](test-an-analyzer.md).
