# Configuración de notificaciones de CI

## 1. Correo automático mediante Resend

El job `ci-email-alert` se ejecuta al terminar los trabajos `test`, `restore`, `docker` y `security`. Si uno falla o se cancela, envía un correo mediante Resend.

Configurar estos secretos en **Settings > Secrets and variables > Actions > Repository secrets**:

- `CI_RESEND_API_KEY`: clave `re_...` con permiso de envío.
- `CI_ALERT_FROM`: remitente de un dominio verificado, por ejemplo `Lucian CI <ci@ejemplo.com>`.
- `CI_ALERT_TO`: dirección que recibirá las alertas.

El workflow no imprime los secretos. Si falta cualquiera, el job falla con un mensaje de configuración y no intenta enviar.

El correo incluye repositorio, rama o referencia, commit, actor, resultado de cada job y enlace directo a la ejecución.

## 2. Notificaciones nativas de GitHub Actions

En GitHub, abrir **Settings > Notifications**. En **System > Actions**, seleccionar **Email** y, si se desea reducir ruido, **Only notify for failed workflows**. También hay que observar el repositorio para recibir las actualizaciones configuradas.

## 3. Incidencias persistentes del restore

Cuando `restore` falla, `restore-alert` crea o actualiza una incidencia con la etiqueta `restore-failure`. Cuando una ejecución posterior se recupera, comenta el resultado correcto y cierra la incidencia.

## 4. Prueba controlada

1. Configurar los tres secretos.
2. Ejecutar manualmente `Production CI` desde **Actions > Production CI > Run workflow**.
3. Para probar el canal de correo sin romper código, usar temporalmente un destinatario de pruebas y provocar el fallo en una rama de prueba, nunca en `main`.
4. Confirmar que el mensaje enlaza a la ejecución correcta.
5. Revertir el fallo y verificar que el workflow vuelve a verde.

## 5. Rotación y seguridad

- Rotar `CI_RESEND_API_KEY` si se expone o deja de ser necesaria.
- Mantener `CI_ALERT_FROM` y `CI_ALERT_TO` como secretos para evitar exponer direcciones.
- Limitar la clave de Resend al uso estrictamente necesario.
- Revisar periódicamente las ejecuciones y las incidencias `restore-failure`.
