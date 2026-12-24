# QR2Tape

QR to audio generator and reader.

Turn a link or a QR code into a real **ZX Spectrum cassette tape signal**, and load it back through a microphone or line input, the way an 8-bit home computer did.

Everything runs in one HTML file in the browser: no server, no install.

## Use it

Open `index.html` in Chrome, Edge or Firefox (from disk or from GitHub Pages).

### Save to tape
1. Type a link, or press **Read from a QR image**.
2. Choose an **Output** (for example a USB audio interface) and press **Play tape**.
3. The tape plays **10 times** by default with a **2 second gap** between copies, so a failed load just catches the next copy without rewinding. Both are adjustable.

**Short leader tone** shortens the pilot tone for quicker tests.

### Load from tape
1. Press **Start listening** and allow the microphone.
2. Choose the **Input** (microphone or USB interface).
3. Press play on the tape. **Hear the input on the speakers** is on by default.
4. When the checksums are valid, the link opens after a 3-second countdown (**Don't open it** cancels).

While audio plays or is heard, the screen draws the Spectrum's red/cyan and blue/yellow loading stripes from the actual pulse train.

## How the signal works

QR2Tape writes the standard **ZX Spectrum ROM SAVE format**, timed in Z80 T-states at 3.5 MHz:

| Pulse | T-states | Length | Tone |
|---|---:|---:|---:|
| Pilot (8063× header, 3223× data) | 2168 | 619 µs | 807 Hz |
| Sync | 667 + 735 | 191 + 210 µs | – |
| Bit 0 (two half-pulses) | 855 | 244 µs | 2047 Hz |
| Bit 1 (two half-pulses) | 1710 | 489 µs | 1023 Hz |

The file is a 19-byte header block (flag 0, type Program, name `qrcode`, autostart line 10) and a data block (flag 255), each ending with an XOR checksum. The program is a one-line BASIC listing:

```
10 PRINT "https://…"
```

So `LOAD ""` on a real Spectrum or an emulator prints the link.

The loader finds edges with a Schmitt trigger on a high-passed signal, measures the pilot tone to correct for tape-speed drift (a few percent either way is fine), then decodes the half-pulse pairs and checks the checksums.

## Tips
- With a microphone, keep the playing device close and fairly loud, in a quiet room.
- With a cable, set the output volume high and avoid clipping.
- Choosing an output device needs `setSinkId`: Chrome and Edge show device names after the microphone has been allowed once; Firefox uses its own output picker; Safari plays on the default output.

## Project layout

```
index.html        the app (built; open this)
src/page.html     page markup, styles and UI script
src/codec.js      tape encoder/decoder (Spectrum, plus Commodore 64 Kernal format)
build.py          inlines src/codec.js into src/page.html -> index.html
test/test.js      round-trip tests: node test/test.js
```

After editing anything in `src/`, run `python3 build.py`.

QR images are read with [jsQR](https://github.com/cozmo/jsQR), loaded from jsDelivr.

## License

MIT, see [LICENSE](LICENSE).
