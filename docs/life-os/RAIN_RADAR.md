# Rain radar

The board's rain comes from three sources, strongest first:

1. **You**: Device Studio, "Weather at the board": "It is raining", "Heavy rain", "Not raining" (60 minutes).
2. **Radar**: a fresh picture from the Bureau of Meteorology's Berrimah radar (Darwin), looked at over your place.
3. **Forecast**: Open-Meteo, this hour's own row (see [Device contract](DEVICE_CONTRACT.md)).

## How the radar part works

    every 5 min (after an answer to the board)
      app ──anonymous FTP──► ftp.bom.gov.au/anon/gen/radar
           1. name list:  IDR634.T.*.png      (newest picture name)
           2. new picture? download it (about 2 KB, 512 x 512, 4-bit colours)
      decode ► find the pixel above Darwin ► look at a 4 km x 4 km window
      echoes: pale blue and blue = light, teal to red = heavy
      light needs 3+ echo pixels, heavy needs 2+ strong ones (one speck is noise)
      ► none / light / heavy  ► the board's `rain`

The picture centre is the radar at Berrimah, north is up, the 64 km picture is 512 pixels for 128 km, so 4 pixels per kilometre. Darwin city is about 9 km west-south-west of the radar. This mapping was checked against the Bureau's own location layer (the airport dot lands within 2 pixels).

## Honest limits

- A radar sees rain in the air, not a rain gauge. Rain can fall in a cloud and evaporate before the ground, and the radar can have noise near the centre.
- A picture is made every 5 to 6 minutes and shows the past. Only pictures 20 minutes old or less are used; otherwise the forecast is used and Device Studio says "latest picture is N minutes old".
- It is the Darwin radar only. A place more than 55 km from Berrimah is out of range and uses the forecast.
- On 18 December 2026 the Berrimah pictures stopped at 00:19 UTC (09:49 Darwin) while other radars kept updating, so the radar was used only when pictures were fresh. Radars have outages; the fallback is built for that.
- Thunder cannot be heard by a radar: the forecast's thunderstorm flag is kept only when the radar also shows heavy rain.

## Privacy and terms

- Anonymous login, made-up password. No name, e-mail, token or place leaves the app; the picture is the whole square.
- Plain FTP: public data only, no secrets on that connection.
- Nothing is saved to disk. Pictures are © Bureau of Meteorology; Device Studio shows the credit. We do not republish the pictures.
- The Bureau's terms page could not be read by automated tools; the use follows its default copyright notice. Email regulations@bom.gov.au to confirm automated personal use if you want certainty.
- `LIFEOS_RADAR=off` in `.env.local` switches it off.

## Tests

`tests/unit/radar.test.ts`: PNG decoding (with and without filters, bad files), the pixel mapping, echo classes, noise, range, freshness, a fake FTP server on this computer (login, list, download, size cap, refused transfer, bad data port, odd arguments), the service (fresh, dry, old, rate limit, outage, broken file, odd names, off), and the order you > radar > forecast. Tests never call the internet.
