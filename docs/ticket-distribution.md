# Puntos de venta físicos

Ruta: `/puntos-venta`. El administrador también encuentra **Puntos de venta** en el menú de ProTickets.

## Uso

1. Entrar con una cuenta de alcance `distribution`.
2. Pulsar **Registrar entrega** y escoger evento, punto, localidad, cantidad, valor unitario y fecha.
3. Abrir una entrega para registrar cantidades adicionales vendidas o devueltas.
4. Consultar **Ventas**, filtrar por evento/local o descargar las entregas visibles como CSV compatible con Excel.

Entregar no equivale a vender ni cobrar. Las ventas físicas se reportan manualmente; no se crea un QR, no se confirma ningún pago y no se toca el stock de venta en línea. Los precios se guardan con la entrega para conservar el valor histórico aunque cambie el catálogo. Una entrega con otro precio debe registrarse por separado.

Las ventas en línea muestran exclusivamente pedidos pagados: subtotal sin servicios, número de pedidos y boletos emitidos vigentes o usados. El filtro por local físico no afecta estas cifras. Las unidades de una promoción pueden diferir del número de boletos emitidos. No se declara conciliación bancaria ni dinero recibido del punto de venta.

## Acceso y trazabilidad

La cuenta utiliza `ticketing_validators.access_scope = distribution`, con rol `ticket_distribution`. Inicio de sesión mediante el mecanismo existente `/api/ticketing/validator/login`. El administrador crea la cuenta desde `POST /api/ticketing/admin/validators` y puede desactivarla mediante `PUT /api/ticketing/admin/validators/:id`. No se incluyen cuentas ni contraseñas de producción en las semillas.

El servidor comprueba el estado de cuenta y establecimiento en cada petición. El rol no permite administrar eventos, consultar datos personales de compradores, validar QR ni aprobar transferencias. Las respuestas del módulo no se cachean.

Tablas nuevas: `ticketing_outlets`, `ticketing_deliveries`, `ticketing_delivery_movements`. La creación y los movimientos son transaccionales e idempotentes. Los saldos no pueden quedar negativos. Las anulaciones conservan autor, fecha, motivo y registro original. Una localidad utilizada se desactiva en lugar de borrarse.

Se conservan fechas UTC con presentación en America/Guayaquil. La fecha efectiva de entrega es un día calendario elegido por el usuario. Se requiere conexión; no se presenta como guardado un registro si el servidor no lo confirmó. Los reintentos de un formulario sin cambios reutilizan su identificador.

Validación: `node --test backend/test/ticketing-distribution.test.js backend/test/ticketing-transfer.test.js`, compilación frontend y flujo de ingreso/entrega/venta/CSV en navegador con datos aislados.
