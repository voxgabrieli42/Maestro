# Maestro
A tool for learning transcriptions, and developing sharper ears with performance analysis, create a user, and gain points for accuracy. Access massive repository of solos to work with.

## Qué hay ahora

La primera pieza de Maestro es **Partitura Viva**, la app que escucha un instrumento y escribe la partitura en vivo. Todavía no existen las cuentas de usuario, los puntos por precisión, el análisis de la interpretación ni el repositorio de solos.

## Partitura Viva

Escucha un instrumento melódico y escribe en vivo la partitura. Todo el análisis ocurre en el dispositivo, sin Internet.

- `src/core/` motor común: `pitch.ts` (altura, YIN), `segmenter.ts` (notas, lengua o ligado), `rhythm.ts` (pulso y figuras, búsqueda por haz), `key.ts`, `score.ts` (el escriba), `export.ts` (MusicXML, MIDI, PDF, WAV).
- `src/ui/` grabado musical en Canvas con la fuente Bravura (licencia OFL) e interfaz.
- `desktop/` envoltorio Electron para Linux y Windows. `android/` envoltorio nativo mínimo (WebView). iOS puede usar el mismo `dist/web` dentro de un WKWebView; hace falta un Mac con Xcode.

### Compilar
```
npm install && npm run build && npm test
rm -rf desktop/web && cp -r dist/web desktop/
cd desktop && npx electron-builder --linux
npx electron-builder --win --x64
cd .. && ANDROID_JAR=… KEYSTORE=… KSPASS=… ./android/build.sh
```
La prueba con sonido usa las muestras del paquete npm `tonejs-instrument-saxophone-mp3` (`SAX_DIR`) y ffmpeg.
Las actualizaciones de Android deben firmarse con la misma clave.
