# Partitura Viva

Escucha un instrumento melódico y escribe en vivo la partitura. Todo el análisis ocurre en el dispositivo, sin Internet.

- `src/core/` motor común: `pitch.ts` (altura, YIN), `segmenter.ts` (notas, lengua o ligado), `rhythm.ts` (pulso y figuras, búsqueda por haz), `key.ts`, `score.ts` (el escriba), `export.ts` (MusicXML, MIDI, PDF, WAV).
- `src/ui/` grabado musical en Canvas con la fuente Bravura (licencia OFL) e interfaz.
- `desktop/` envoltorio Electron para Linux y Windows. `android/` envoltorio nativo mínimo (WebView). iOS puede usar el mismo `dist/web` dentro de un WKWebView; hace falta un Mac con Xcode.

## Compilar
```
npm install && npm run build && npm test
rm -rf desktop/web && cp -r dist/web desktop/
cd desktop && npx electron-builder --linux
npx electron-builder --win nsis portable --x64      # desde Linux necesita wine y wine32
cd .. && ANDROID_JAR=… KEYSTORE=… KSPASS=… ./android/build.sh
```
La prueba con sonido usa las muestras del paquete npm `tonejs-instrument-saxophone-mp3` (`SAX_DIR`) y ffmpeg.
Las actualizaciones de Android deben firmarse con la misma clave.
