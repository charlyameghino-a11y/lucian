# Alertas de restauración

El workflow `Production CI` crea o actualiza una incidencia con la etiqueta `restore-failure` cuando el trabajo `restore` falla.

La incidencia incluye:
- rama o referencia;
- commit;
- ejecución fallida;
- enlace a GitHub Actions;
- actor que inició la ejecución.

Cuando una ejecución posterior de `restore` finaliza correctamente, el workflow comenta la recuperación y cierra las incidencias abiertas con esa etiqueta.

GitHub también envía sus notificaciones normales de Actions según las preferencias de la cuenta. La incidencia garantiza una señal persistente en el repositorio.
