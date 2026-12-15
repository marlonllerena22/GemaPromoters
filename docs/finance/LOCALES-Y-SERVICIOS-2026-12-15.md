# Locales y comisiones de servicios — 15 de diciembre de 2026

## Reportes

La entrada de gerencia muestra los cuatro locales en una comparación, con diario,
semanal y mensual; ventas, resultado o formas de pago. Abrir y volver de un local
conserva fecha y período. El semanal permite descontar gastos y desplegar los siete
días. El mensual conserva la exportación PDF y los reportes detallados existentes.
Al girar un teléfono horizontalmente se abre la vista amplia con el comparador
completo. El botón de contraer permite volver a la navegación habitual.

Los datos faltantes se muestran con guion; los totales parciales lo indican.
La sección de facturación distingue falta de recepción histórica, última venta,
productos/vendedora incompletos, comprobante ausente y cobros inconsistentes.
Recepción de ventas no equivale a cobertura completa. Los campos de gerencia y
facturación se omiten de la respuesta a empleadas.

No cambian las reglas de negocio: costo Producalza solo en resultado mensual;
comisión diaria calculada por par; pago de comisión retroactivo al alcanzar el
umbral mensual. Las entregas de caja no se deducen como gastos.

## Facturación

Diagnóstico del servidor del 15/12 04:57 UTC: 259 ventas AlfaBusiness aceptadas,
130 Bosque, 78 Norte, 51 Sur y ninguna Valle. Registros posteriores al 11/12
muestran rechazos autenticados por local no reconocido y estado ambiguo.
Ejemplo reciente de local no reconocido: venta 1253, 14/12 23:12 UTC.
Los registros anteriores no incluían el valor del local rechazado; por eso no se
puede atribuir ese ID a Valle con certeza sin el comprobante del origen.

Se acepta un nombre descriptivo desconocido cuando viene un unit_id válido. Se
siguen rechazando IDs desconocidos, locales reconocidos contradictorios y estados
financieros ambiguos. Pruebas de los cuatro locales conservan producto, talla,
vendedora, factura, cobros e idempotencia. Nuevos rechazos autenticados registran
solo campos de ruta/estado, sin comprador ni datos de cobro.

Pendiente externo: recibir/reintentar ventas de Valle para comprobar el caso real
y recuperar las rechazadas. Finanzas es receptor; no tiene credenciales de lectura
de AlfaBusiness ni puede ejecutar su comando `finance:sync-sales`.

## Comisión de IESS y servicios básicos

Regla confirmada por el propietario: total de 31 centavos por pago bancario desde
el 15/12/2026. Se reconoce por solicitud IESS, categoría de servicio básico o texto
inequívoco del banco. No se aplica por crear una solicitud, por un ingreso, por
gasto en efectivo/tarjeta de crédito, ni por un servicio profesional genérico.

Se guarda separada del principal y de la comisión interbancaria. La fecha/hora
del principal se conserva para respetar saldos manuales. Las comisiones oficiales
ya registradas se reutilizan, incluyendo 27 + 4 centavos; correos/notificaciones
posteriores corroboran la misma comisión. Si varios pagos son indistinguibles,
se exige revisión antes de asociar. Una comisión interbancaria existente no se
complementa automáticamente con otra de servicio.

Al iniciar se revisan pagos ya asentados desde la fecha efectiva, de forma
idempotente, sin aplicar pagos pendientes ni modificar fechas anteriores.

## Validación

- `npm run finance:test`: 355 pruebas antes del último ajuste acotado del
  clasificador; suite específica de comisiones revalidada después.
- Build de producción de frontend.
- `node backend/scripts/finance-retail-ux-check.mjs`: 10 vistas y recorridos de
  diario/semanal/mensual, PDF, navegación y permisos. Sin desbordamiento horizontal
  ni infracciones axe WCAG A/AA. Comparación completa en 390×844 y 844×390.
- Pruebas con SQLite en memoria; no se generaron ventas ni pagos ficticios en
  producción.
