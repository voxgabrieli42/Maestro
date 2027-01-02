# Maestro
A tool for learning transcriptions, and developing sharper ears with performance analysis, create a user, and gain points for accuracy. Access massive repository of solos to work with.

## Qué hay ahora

La primera pieza de Maestro es **Partitura Viva**, la app que escucha un instrumento y escribe la partitura en vivo. Incluye un **modo de práctica**: eliges un solo, lo tocas y recibes puntos por las notas y el ritmo. Todavía no existen las cuentas de usuario ni el gran repositorio de solos.

## Partitura Viva

Escucha un instrumento melódico y escribe en vivo la partitura. Todo el análisis ocurre en el dispositivo, sin Internet.

- `src/core/` motor común: `pitch.ts` (altura, YIN), `segmenter.ts` (notas, lengua o ligado), `rhythm.ts` (pulso y figuras, búsqueda por haz), `key.ts`, `score.ts` (el escriba), `export.ts` (MusicXML, MIDI, PDF, WAV).
- `src/ui/` grabado musical en Canvas con la fuente Bravura (licencia OFL) e interfaz.
- `desktop/` envoltorio Electron para Linux y Windows. `android/` envoltorio nativo mínimo (WebView). iOS puede usar el mismo `dist/web` dentro de un WKWebView; hace falta un Mac con Xcode.

### Modo de práctica
- Hasta 1000 puntos por solo: 600 por las notas y 400 por el ritmo. Las notas de más restan. No juzga la duración, la dinámica ni la articulación.
- Con metrónomo se compara con el clic, descontando un retraso constante de hasta 0,2 s del equipo. Sin metrónomo, el pulso se deduce de lo que se toca.
- Los puntos y los solos añadidos se guardan solo en el aparato (`localStorage`).
- `src/core/practice.ts` compara y puntúa, `solos.ts` contiene los solos incluidos (dominio público y estudios propios) y `musicxml.ts` abre solos en MusicXML sin comprimir (primera voz, un solo compás, sin repeticiones).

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
