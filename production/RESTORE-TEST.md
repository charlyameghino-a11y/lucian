# Prueba automática de restauración

`test-restore.sh` crea una base origen efímera, aplica la migración, inserta datos relacionados, genera un archivo custom de `pg_dump`, valida la lista y el SHA-256, restaura en otra base vacía y verifica esquema, restricciones, datos, eventos y la función `claim_next_message`.

La prueba nunca toca la base configurada para la aplicación. Utiliza por defecto:

- `lucian_restore_source`
- `lucian_restore_target`

Ejecución local contra un PostgreSQL de pruebas:

```bash
PGHOST=127.0.0.1 PGPORT=5432 PGUSER=lucian PGPASSWORD=test-password sh test-restore.sh
```

Resultado esperado:

```text
RESTORE_TEST_OK companies=1 contacts=1 messages=1 events=1 functions=1
```
