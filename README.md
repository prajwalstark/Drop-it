# Drop-it

Send files of any size straight from your browser to someone else's. No account and no upload.

## Run it

Needs Node 20 or newer. There is nothing to install.

```bash
npm start
```

Open http://localhost:3000. `npm test` checks the server, the encryption and the welcome film. `npm run test:browser` sends a PIN-locked file from one Chrome window to another, breaks the connection halfway and checks the welcome page; it needs Node 22 or newer and Chrome.

## How it works

1. The sender's page makes a random secret and puts it in the link after `#`. Browsers never send that part to a server.
2. `server.js` passes the WebRTC handshake between the two browsers. The handshake is encrypted with the link's secret, plus the PIN if there is one, so the server can't read it or tamper with it.
3. The browsers connect directly and the file goes over WebRTC data channels, encrypted with DTLS. The browsers choose the DTLS version: 1.3 when both support it.
4. A service worker turns the incoming data into a normal download, so large files go to disk and not into memory.

The link is also shown as a QR code, so a phone can open it with its camera. `public/qr.js` draws it on the page, with no library.

With a PIN, the sender's page refuses everyone after 10 wrong tries until the sender makes a new PIN.

Phones pause a page when you switch apps, which cuts the connection. The receiver then waits up to five minutes, connects again and carries on from the last byte it got, into the same download. A page that closes tells the server, so the receiver knows at once that the sender has left.

## The stamp

The sender's city and country are printed on the plane. The first guess comes from the time zone. "Use my location" asks the browser for the position and finds the nearest city on the device itself, using the city list in `public/cities.txt`. The exact position is never stored or sent. The city goes only to people who are let in, over the encrypted connection, and never through the server. It can be changed or removed.

## The 3D scene

- `public/welcome.js` is the film on the welcome page: which shot comes when, and where the flocks fly. It is drawn live, not a video file. `/#send` skips it, and so do links to files.
- `public/scene.js` runs the scene, `public/paper.js` folds the sheet, `public/globe.js` builds the Earth and `public/place.js` finds the city.
- `public/three.js` holds only the parts of [three.js](https://threejs.org) that the scene uses. After using a new `THREE.` name, run `sh three-build.sh`.
- `data/build.mjs` makes `public/world.json` and `public/cities.txt` from [Natural Earth](https://www.naturalearthdata.com) (public domain), [GeoNames](https://www.geonames.org) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) and the tz database (public domain). The GeoNames licence needs its credit on the site: it is under the box where you type a city.

## Put it online

- It needs **HTTPS**. Browsers turn off the encryption and download features on plain HTTP, except on localhost.
- It needs a host that keeps **one Node process** running. Static hosting and serverless functions won't work.
- `PORT` sets the port (3000 by default).
- `ICE_SERVERS` sets the STUN and TURN servers, as a JSON list. The default only has public STUN servers from Cloudflare and Google, which see the IP addresses of people who connect.

Some company, school and mobile networks block direct connections. Those people need a TURN relay, which passes the encrypted data along without being able to read it:

```bash
ICE_SERVERS='[{"urls":"stun:stun.cloudflare.com:3478"},{"urls":"turn:turn.example.com:3478","username":"user","credential":"password"}]' npm start
```

Everyone who opens the page can see these TURN credentials, so use ones with a usage limit.

## The demo video

`video/` is a [Remotion](https://www.remotion.dev) project that makes `public/demo.mp4` and its poster. It uses the same paper, planes and globe as the site. The site doesn't need it to run.

```bash
cd video && npm install && npm run dev
```

`npm run build` and `npm run poster` replace the files in `public/`. If you move a scene, update the `data-at` times in `public/index.html` too. Browsers keep the video for a day, so raise the number after `demo.mp4?` and `demo.jpg?` there as well.
