# Secretos requeridos

Crear estos archivos localmente. No subir sus valores a Git.

- `postgres_password.txt`
- `database_url.txt`, por ejemplo `postgresql://lucian:CLAVE@postgres:5432/lucian`
- `lucian_internal_token.txt`
- `resend_api_key.txt`
- `resend_webhook_secret.txt`, debe comenzar con `whsec_`
- `n8n_encryption_key.txt`

El endpoint público de Resend será `https://<LUCIAN_DOMAIN>/webhooks/resend`.
