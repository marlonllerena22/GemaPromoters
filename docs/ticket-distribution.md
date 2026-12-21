# Puntos de venta físicos

Ruta: `/puntos-venta`. El administrador también encuentra **Puntos de venta** en el menú de ProTickets.

## Uso

1. Entrar con una cuenta de alcance `distribution`. La pantalla Inicio permite ir a Ticketmas (pedir/recibir), registrar entregas o consultar ventas, con selección visual de evento.
2. Pulsar **Registrar entrega** y escoger evento, punto, localidad, cantidad, valor unitario y fecha.
3. Abrir una entrega para registrar cantidades adicionales vendidas o devueltas.
4. Consultar **Ventas**, filtrar por evento/local o descargar las entregas visibles como CSV compatible con Excel.

El selector muestra afiches de eventos publicados, con ventas habilitadas y no marcados como pasados, cuya fecha sea hoy o futura en Ecuador. Los totales del módulo también se limitan a estos eventos. Se conservan los registros anteriores sin borrarlos. El cupo de venta en línea no limita las entregas físicas.

Los puntos anunciados de Rata Blanca (4), José Andrëa Guayaquil (2) y Vallenato con Amor (1) se precargan por evento, sin inventar entregas o cantidades. Las direcciones faltantes se muestran por confirmar. La tabla `ticketing_event_outlets` relaciona los puntos con sus eventos; también se conservan las relaciones de entregas anteriores. Los nombres solo se escriben al agregar un punto nuevo.

Al elegir un evento, las localidades se presentan como tarjetas con sus precios actuales. Se preselecciona la primera y el precio unitario se puede ajustar para esa entrega; el catálogo público no cambia.

Entregar no equivale a vender ni cobrar. Las ventas físicas se reportan manualmente; no se crea un QR, no se confirma ningún pago y no se toca el stock de venta en línea. Los precios se guardan con la entrega para conservar el valor histórico aunque cambie el catálogo. Una entrega con otro precio debe registrarse por separado.

Las ventas en línea muestran exclusivamente pedidos pagados: subtotal sin servicios, número de pedidos y boletos emitidos vigentes o usados. El filtro por local físico no afecta estas cifras. Las unidades de una promoción pueden diferir del número de boletos emitidos. No se declara conciliación bancaria ni dinero recibido del punto de venta.

## Acceso y trazabilidad

La cuenta utiliza `ticketing_validators.access_scope = distribution`, con rol `ticket_distribution`. Inicio de sesión mediante el mecanismo existente `/api/ticketing/validator/login`. El administrador crea la cuenta desde `POST /api/ticketing/admin/validators` y puede desactivarla mediante `PUT /api/ticketing/admin/validators/:id`. No se incluyen cuentas ni contraseñas de producción en las semillas.

El servidor comprueba el estado de cuenta y establecimiento en cada petición. El rol no permite administrar eventos, consultar datos personales de compradores, validar QR ni aprobar transferencias. Las respuestas del módulo no se cachean.

Tablas nuevas: `ticketing_outlets`, `ticketing_deliveries`, `ticketing_delivery_movements`. La creación y los movimientos son transaccionales e idempotentes. Los saldos no pueden quedar negativos. Las anulaciones conservan autor, fecha, motivo y registro original. Una localidad utilizada se desactiva en lugar de borrarse.

Se conservan fechas UTC con presentación en America/Guayaquil. La fecha efectiva de entrega es un día calendario elegido por el usuario. Se requiere conexión; no se presenta como guardado un registro si el servidor no lo confirmó. Los reintentos de un formulario sin cambios reutilizan su identificador.

Validación: `node --test backend/test/ticketing-distribution.test.js backend/test/ticketing-transfer.test.js`, compilación frontend y flujo de ingreso/entrega/venta/CSV en navegador con datos aislados.

## Planificación y recepción de entradas físicas

La pestaña **Ticketmas** permite elegir un evento actual, definir opcionalmente el total físico por localidad y registrar solicitudes parciales. Sin total previsto se pueden registrar solicitudes, recepciones y entregas; el total puede añadirse después. No se envían mensajes ni pedidos automáticamente a Ticketmas. Los totales físicos son independientes del stock en línea y no se precargan con cantidades inventadas.

- Flujo: total previsto → solicitado → recibido → enviado a locales.
- Cada solicitud tiene fecha, cantidad, nota y recepción acumulada editable. Una recepción parcial mantiene el resto pendiente.
- Disponible en manos = recibido − entregas activas + devoluciones activas. Si faltan recepciones históricas se avisa; no se convierte un saldo negativo en stock disponible.
- Los totales previstos no pueden bajar de lo solicitado o de lo distribuido neto. Si hay un total previsto, las solicitudes no pueden superarlo. Sin total definido no se aplica ese límite; cada solicitud mantiene el límite de 100000 entradas.
- Ediciones de planes y recepciones usan versión para evitar sobrescribir cambios simultáneos. Nuevas solicitudes usan clave de idempotencia. Correcciones y anulaciones conservan auditoría.
- Numeración opcional desplegable en recepciones y entregas: uno o más tramos, ceros iniciales conservados y cantidad exacta validada. La validación evita solapamientos dentro del registro; no certifica que la numeración sea única entre todas las solicitudes o locales. No genera QR ni cambia los escaneos.
- Color físico editable por localidad/evento, visible en el catálogo del módulo, solicitudes y entregas. No modifica el diseño de boletos online ni los colores del escáner.
- La exportación CSV de entregas incluye la numeración.

Tablas: `ticketing_physical_plans`, `ticketing_supply_batches`, `ticketing_supply_audit`, `ticketing_physical_colors`. Implementación: `ticketing-distribution-supply.js`, `ticketing-physical-ranges.js`, `TicketDistributionSupply.jsx`. Se conservan las localidades con registros físicos al desactivarlas.
