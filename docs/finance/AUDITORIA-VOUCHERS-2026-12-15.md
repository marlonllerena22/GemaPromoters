# Diagnóstico de vouchers y cobertura de locales — 15/12/2026

## Alcance comprobado

Google autorizó `gmail:sebastians-bosque` a las 14:23 UTC. La conexión lee sin
modificar Gmail. La revisión privada de las 14:27 UTC examinó los primeros 60
PDF recuperados, correspondientes al 6–14 de diciembre (hora Ecuador), junto a
48 ventas de Bosque del período. El historial de 45 días seguía importándose:
a las 14:29 UTC había 80 PDF. No se afirma cobertura histórica completa.

Los 60 mensajes tenían remitente Datafast y DKIM alineado/DMARC pass en el
encabezado recibido por Gmail. Los 60 PDF permitieron extracción de texto; no
había hashes duplicados. Se inspeccionó además visualmente un voucher diferido.

## Tipos y campos

- 28 comprobantes de venta corriente.
- 14 comprobantes diferidos: nueve de 3 meses, dos de 6 y tres de 12.
- 18 cierres de lote distintos. Son resúmenes de ventas ya documentadas, no
  ventas adicionales ni comprobantes de acreditación bancaria.
- Adquirentes en los 42 vouchers: Diners Club (21), Pacificard (19), Banco
  Guayaquil (2). Marca y adquirente son campos distintos. El adquirente no
  identifica necesariamente el emisor de la tarjeta ni la cuenta de destino.
- Se leen comercio, terminal, fecha/hora, lote, referencia, aprobación, moneda,
  importe base de operación, marca, modalidad y plazo cuando está declarado.
- Los vouchers diferidos separan `VR. TOTAL`, interés y `GRAN TOTAL`. El interés
  financiado al comprador no es venta adicional ni comisión del comercio.
- No se observó desglose de comisión comercial/retenciones/neto depositado ni
  fecha cierta de abono en esta muestra. No se puede inferir débito/crédito en
  todos los casos solo por la marca o por ser corriente.

## Simulación de asociación, sin escritura contable

Cruce por local, fecha y suma del cobro en tarjeta de la factura:

- 32 de 42 vouchers encontraron una sola venta candidata. Ninguna de esas
  candidatas se repetía entre los vouchers. Es evidencia candidata, no una
  conciliación bancaria final ni prueba de completitud de la facturación.
- 7 vouchers tuvieron varias ventas candidatas por importes repetidos.
- 3 no encontraron venta en tarjeta del mismo día e importe.

Dos de los últimos casos tienen ventas del mismo importe registradas como
efectivo: venta 1146 / factura 000000345 del 07/12 y venta 1221 / factura
000000363 del 12/12, ambas por USD 147. Es necesario verificar su forma de pago;
no se cambió a tarjeta solo por coincidir importe y fecha. El tercer voucher
sin candidato era de USD 74 del 06/12.

La carga normalizada actual conserva día y `source_updated_at`, pero no una
hora de cobro fiable ni referencia de autorización compartida. No usar la fecha
de actualización como hora de venta. Para cruces inequívocos de importes
repetidos se debe conservar y recibir la hora real y, cuando exista, referencia
del cobro/autorización. Debe admitirse pago mixto, varios cobros y anulaciones.

## Automatización recomendada

1. Clasificar documentos autenticados y verificar códigos comercio/terminal.
2. Extraer datos con reglas por formato; IA solo para formatos no reconocidos.
3. Deduplicar por comercio, terminal, lote, referencia, aprobación y fecha,
   corroborando importe/tipo; el hash detecta copia idéntica pero no reenvíos
   regenerados. No deduplicar únicamente por valor.
4. Asociar candidatos únicos con reglas explícitas y mostrar discrepancias.
5. Asociar cierre de lote a sus vouchers; nunca sumarlo como nueva venta.
6. Calcular fecha de abono estimada desde cierre según adquirente/plan y
   contrato; mostrar como estimación. Un plazo de cuotas del cliente no equivale
   al calendario de pago al comercio.
7. Confirmar comisión, retenciones y neto con liquidación; acreditar fondos solo
   al conciliar movimiento bancario, evitando duplicar registros existentes.

Fuente de reglas generales, consultada 15/12/2026:
https://www.datafast.com.ec/Soporte/PreguntasFrecuentes
La guía distingue adquirente, marca, plazos posteriores al cierre y retenciones.
Sus plazos no sustituyen el contrato particular ni una liquidación real.

## Un correo para los cuatro locales

Se recomienda una bandeja dedicada común a vouchers y cierres, separando local
por combinación MID/TID. Dirección y nombre son ayudas, no clave única. Se debe
verificar un documento de cada terminal antes de habilitar la asignación.
Hoy solo está conectada la bandeja de Sebastián's; Norte/Sur/Valle todavía no
reciben vouchers por correo según el propietario. La bandeja y `unit_id` fijos
actuales deben ampliarse antes de tratarla como bandeja común: nunca atribuir
todo correo recibido a Bosque automáticamente.

## Valle: bloqueo comprobado

Estado de producción a las 14:27 UTC: Norte 78 ventas, Sur 51, Bosque 130,
Valle 0. Desde el despliegue que corrigió el alias de nombre descriptivo no se
registró otro envío AlfaBusiness hasta las 14:27 UTC. La prueba de los cuatro
locales con `unit_id` canónico pasó, incluidos idempotencia y detalle de venta.

Para validar el caso real, el emisor debe reenviar una factura de Valle como
`unit_id: marjorie-valle` al endpoint existente y devolver ID origen, HTTP y
respuesta. Si no queda aceptada, revisar su JSON exacto y respuesta; después
recuperar el histórico con los mismos IDs. Finanzas no tiene credenciales para
ejecutar `finance:sync-sales` en AlfaBusiness. No se crearon facturas de prueba
en producción ni se atribuyeron rechazos anteriores a Valle sin evidencia.

## Cambios técnicos de esta revisión

Diagnóstico acotado mediante trabajo cifrado, temporal, de una ejecución, sin
ruta pública. Exportación cifrada y comprimida, extracción PDF y muestras
limitadas. Marcador de diagnóstico aparte del libro contable. Cinco pruebas del
correo/diagnóstico y la prueba de los cuatro locales pasaron. Despliegue
`4d583f3` confirmado activo; variable temporal vaciada para el próximo inicio.

El cruce y la liquidación automáticos siguen pendientes; esta revisión no altera
ventas, caja, saldos bancarios, comisiones ni fondos históricos.
