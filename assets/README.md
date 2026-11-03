# assets

## piano.sf2

The acoustic grand piano preset (bank 0, program 0) from **GeneralUser GS v2.0.3** by
S. Christian Collins, cut out of the full 32 MB bank with `tools/subset_sf2.py`:

```bash
curl -LO https://raw.githubusercontent.com/mrbumpy409/GeneralUser-GS/main/GeneralUser-GS.sf2
python3 tools/subset_sf2.py GeneralUser-GS.sf2 assets/piano.sf2 0:0
```

It is compiled into the program with `include_bytes!`.

GeneralUser GS License v2.0 (excerpt): "You may use GeneralUser GS without restriction for
your own music creation, private or commercial. … Please feel free to use it in your software
projects, and to modify the SoundFont bank or its packaging to suit your needs."
Full text: https://github.com/mrbumpy409/GeneralUser-GS/blob/main/documentation/LICENSE.txt
