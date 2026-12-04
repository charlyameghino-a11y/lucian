# Revisión de seguridad de la capa de producción

## Controles implementados
- Verificación HMAC-SHA256 de eventos Resend sobre el cuerpo HTTP crudo.
- Validación de `svix-id`, `svix-timestamp` y `svix-signature`.
- Ventana de cinco minutos contra replay.
- Comparación temporalmente segura.
- Deduplicación por proveedor e identificador del evento.
- Bearer interno comparado con `timingSafeEqual`.
- PostgreSQL no publicado y red `backend` interna.
- API interna sin puerto público.
- Caddy expone solo `/webhooks/resend` para Lucian.
- Contenedores propios read-only, tmpfs y `no-new-privileges`.
- Workflows n8n importados desactivados.

## Riesgos abiertos antes de producción
1. **n8n expuesto públicamente:** limitar acceso al editor con VPN, allowlist o autenticación adicional del proxy. El webhook de n8n puede permanecer público en un host separado.
2. **Secretos personalizados en variables de n8n:** `LUCIAN_INTERNAL_TOKEN` y `RESEND_API_KEY` se inyectan como entorno porque los workflows usan `$env`. Migrarlos a credenciales n8n cifradas y eliminar estos valores de `.env`.
3. **Workflow 03 heredado:** el receptor canónico de Resend es `resend-webhook-server.mjs`; no activar `03-eventos-entregabilidad.json` como endpoint alternativo porque no verifica la firma cruda.
4. **Sin rate limiting en Caddy:** aplicar límites en firewall/proxy o un WAF para el endpoint público, sin bloquear reintentos legítimos.
5. **No hay mTLS entre n8n y la API interna:** la red interna y el Bearer reducen exposición, pero una futura segmentación debería incorporar identidad de servicio.
6. **Datos sensibles en payloads:** `raw_payload` y `message_events.payload` pueden contener datos personales. Definir retención, acceso, cifrado de backups y borrado verificable.
7. **Supply chain:** las imágenes están fijadas por etiqueta, no por digest. Fijar imágenes por digest tras validar la plataforma objetivo.
8. **Migración única no reversible:** añadir herramienta de migraciones con tabla de historial y estrategia de rollback.
9. **Backups:** esta versión de Compose no incluye aún backup/restore automatizado y probado.
10. **Autorización funcional:** el token interno concede acceso total a todos los endpoints. Separar permisos por servicio cuando crezca la superficie.

## Puertas de producción
- CI verde, incluido CodeQL y `npm audit`.
- Prueba de firma válida, firma alterada y replay.
- Prueba real de webhook Resend en staging.
- n8n editor no accesible anónimamente.
- SPF, DKIM y DMARC verificados.
- Restauración de backup demostrada.
- Revisión manual de datos personales y retención.
