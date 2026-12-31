# Install AckNak

AckNak runs on Windows, Mac and Linux, and it needs no internet connection after the installation.

Download the file for your computer from the [releases page](https://github.com/deforay/acknak/releases). The files are below **Assets**.

=== "Windows"

    | File name ends with | Use it when |
    |---|---|
    | `-setup.exe` | You want to install AckNak |
    | `-portable.exe` | You want to start AckNak without an installation, for example from a USB stick |

    1. Open the file.
    2. If Windows shows **Windows protected your PC**, select **More info**.
    3. Select **Run anyway**.

=== "Mac"

    | File name ends with | Use it when |
    |---|---|
    | `-mac-arm64.dmg` | Your Mac has an Apple chip (M1 or newer) |
    | `-mac-x64.dmg` | Your Mac has an Intel processor |

    1. Open the file.
    2. Drag AckNak into the folder **Applications**.
    3. Open AckNak from **Applications**. The Mac refuses to open it the first time.
    4. Open **System Settings**, then **Privacy & Security**.
    5. Select **Open Anyway** beside the message about AckNak.

=== "Linux"

    The file ends with `.deb`. It is for Ubuntu and Debian on a computer with an Intel or AMD processor.

    Run this command in the folder of the file:

    ```bash
    sudo apt install ./AckNak-*.deb
    ```

!!! note "Why does my computer show a warning?"

    The AckNak files are not signed with a paid certificate. Windows and Mac show a warning for every such program. Download AckNak only from the releases page above.

When AckNak opens, it shows **No Connections Yet**. Continue with [your first message](first-message.md).

## Update AckNak

Install the new version over the old one. Your connections, saved messages and saved runs stay.

To see your version, select **Options**, the gear at the top right.
