# Correo de vouchers — Sebastián’s

Conexión separada `gmail:sebastians-bosque`, permitida exclusivamente para
`sebastiansbosque@gmail.com`, local `marjorie-bosque`. La conexión bancaria
original mantiene su clave `gmail` y sus reglas de actualización de saldos.

El propietario inicia desde:
`/finanzas/conexiones?correo=sebastians-bosque`.
Debe abrir en Chrome, iniciar sesión en Gema y pulsar «Conectar correo de
Sebastián’s». Google requiere la autorización personal de solo lectura. No se
solicita contraseña a Gema ni se activa hasta completar ese consentimiento.

OAuth usa el cliente y callback existentes, estado aleatorio de diez minutos,
PKCE y propósito del correo cifrado en el estado. Verifica el perfil retornado,
guarda el refresh token separado y cifrado, consume el estado una sola vez y
mantiene compatibilidad con estados bancarios iniciados antes del despliegue.

Tras autorizar inicia una lectura, seguida por revisiones cada dos minutos.
Busca mensajes de vouchers, cierres y liquidaciones de los últimos 45 días y
continúa incrementalmente, con paginación persistente y deduplicación por mensaje
y adjunto. Recoge remitente, asunto, autenticación, texto y PDF (hasta 8 MB por
archivo y 12 PDF por mensaje), todos cifrados. No sigue enlaces externos ni
descarga otros tipos de adjunto. Solo Marlon puede consultar o descargar estos
documentos. Desconectar detiene nuevas lecturas; conserva el historial.

Esta etapa conecta y recopila, **no contabiliza**. El cruce automático venta/voucher,
las reglas por emisor/plazo/cierre y la conciliación de liquidaciones requieren
revisar muestras reales después de la autorización. Un voucher recibido no es
un depósito bancario confirmado.

Verificación: tests OAuth de identidad incorrecta, aislamiento de tokens,
permisos, estado consumido, compatibilidad anterior; sync PDF cifrado,
idempotencia, desconexión durante lectura y archivo inválido. Prueba de UI móvil
y enlace a Google simulado con correo y scope correctos, sin accesibilidad axe
pendiente ni desbordamiento horizontal. Ninguna autorización real ni mensaje
ficticio se insertó en producción.
