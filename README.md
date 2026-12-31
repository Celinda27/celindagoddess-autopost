# celindagoddess-autopost

Publica en Instagram (@celindagoddess) la publicación que toque cada día, hacia las 10:17 de Bogotá.

- Cada publicación es una carpeta `posts/<fecha>-<nombre>/` con `caption.md` y `slide-1.jpg`, `slide-2.jpg`...
- Sale como máximo una por día: la más antigua con fecha de hoy o anterior.
- `status.json` indica que ya se intentó publicar. Una carpeta que lo tiene no se vuelve a publicar.

**Token:** Settings > Secrets and variables > Actions > Secrets > `IG_ACCESS_TOKEN`. Nunca en un archivo.

**Encender o apagar:** variable `LIVE` en la pestaña Variables. Solo publica si vale `true`; si no, corre en modo de prueba.

**Este repositorio es público:** las publicaciones futuras se pueden ver aquí antes de salir.
