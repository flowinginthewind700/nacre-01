# NACRE 01 — local edition

A pixel-faithful local edition of the NACRE 01 interactive experience: a
pearl-white electric hypercar on a dark studio floor. Drag the copper vane (or
the bottom slider) to scatter the body into white and copper particles; reverse
the motion to bring it back together in real time.

Live demo: <https://flowinginthewind700.github.io/nacre-01/> (deployed by
GitHub Actions on every push to `main`).

Prepared from the original page at <https://nacre-01.laweryhan.chatgpt.site/>
with Craft Anything (Deep mode). The original page's exact HTML, CSS and
JavaScript are packaged unchanged as a small Vite project, so the rendered
result is identical to the original rather than an approximation. The hosting
provider's analytics beacon is the only thing removed.

## Layout

- `index.html` — the original page markup and metadata.
- `public/app.js` — the original application bundle (Three.js + scene code), verbatim.
- `public/style.css` — the original stylesheet, verbatim (fonts embedded).
- `public/favicon.ico` — site icon.

## Run it

From this folder:

```sh
npm install     # once
npm run dev     # local dev server (prints the URL, usually http://localhost:5173)
```

## Production build

```sh
npm run build   # outputs static files to dist/
npm run preview # serves the production build locally
```

The `dist/` folder is fully static and can be hosted on any static file server.

## Notes

- The full 3D experience needs WebGL2. Browsers without it get a matching
  static-poster fallback with the same layout and controls.
- Views: Exterior (drag to dissolve), Anatomy (components and exploded view),
  Dynamics (launch, torque split, aero). Scroll or pinch to zoom, drag to orbit.

## License

The project packaging is under the [MIT license](LICENSE). The bundled fonts,
Geist and Instrument Serif, are under the SIL Open Font License 1.1 (see
`licenses/`). The application source and imagery originate from the original
NACRE 01 page.
