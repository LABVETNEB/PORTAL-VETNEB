# SEC-18 — límites al crear el bucket de Storage

## Cambio

`ensureStorageBucketExists` crea el bucket con `fileSizeLimit` (igual a `MAX_UPLOAD_FILE_SIZE_MB`) y
`allowedMimeTypes` (los tipos de informe, que incluyen los de avatar). La validación de la aplicación no
cambia.

## Alcance

Sólo afecta a un bucket **nuevo**. El bucket `reports` existente sigue sin límites: aplicarlos es una
operación R3 [MANUAL-NICO] y no se hizo. Si luego se sube `MAX_UPLOAD_FILE_SIZE_MB`, el límite del bucket
creado no se actualiza solo y hay que ajustarlo en Storage.

## Rollback

Revertir el commit. Un bucket ya creado conserva sus límites.
