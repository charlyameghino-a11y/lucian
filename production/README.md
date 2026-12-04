# Adaptador PostgreSQL y API interna de Lucian

Este directorio añade una API de automatización separada al Lucian heredado. Permite migrar el plano comercial a PostgreSQL sin romper inmediatamente el almacén JSON que todavía usa la interfaz existente.

## Arranque

```bash
cd production
npm install
DATABASE_URL='postgresql://...' \
LUCIAN_INTERNAL_TOKEN='cambiar' \
node internal-api.mjs
```

La API escucha en `3100` por defecto. En Docker debe publicarse solo en la red interna.

## Endpoints

- `GET /health/live`
- `GET /health/ready`
- `POST /internal/research/jobs/claim`
- `POST /internal/research/jobs/:id/complete`
- `POST /internal/messages/claim`
- `POST /internal/messages/:id/preflight`
- `POST /internal/messages/:id/submitted`
- `POST /internal/messages/:id/failed`
- `POST /internal/email-events`
- `POST /internal/inbound-replies`
- `GET /internal/followups/due`
- `POST /internal/automation-errors`

Todos los endpoints `/internal/*` requieren `Authorization: Bearer <LUCIAN_INTERNAL_TOKEN>`.

## Límite deliberado

Esta rama no elimina todavía `lib/store.mjs`. El servidor actual depende ampliamente de colecciones JSON. La transición segura es:

1. levantar PostgreSQL y las migraciones;
2. ejecutar esta API en paralelo;
3. migrar contactos, campañas, mensajes y eventos;
4. cambiar cada módulo del servidor para leer PostgreSQL;
5. retirar el almacén JSON cuando las pruebas de equivalencia sean verdes.
