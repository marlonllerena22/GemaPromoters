# Espacio de trabajo y ajuste rápido de saldos

## Problemas abordados

- El inicio mezclaba solicitudes de salida, depósitos de entrada, cuentas, avisos de conexión y gestión de locales.
- Cuentas obligaba a recorrer comisiones, Diners y previsiones antes de encontrar una cuenta bancaria.
- El botón central llevaba directamente a la conversación sin explicar las tareas disponibles.
- La selección del comprobante de un pago no permitía buscar solicitudes y ofrecía una acción de ingreso en ese mismo flujo.
- Los accesos de gerencia aparecían antes del saludo y las acciones principales de Morelia.

## Comportamiento

Inicio separa «Por pagar» de «Por confirmar», muestra cuatro pendientes inicialmente y permite desplegar el resto. Cada petición conserva solicitante, monto y acceso directo al comprobante. Los avisos de conectividad siguen visibles y advierten que los saldos pueden estar desactualizados.

«Registrar» ofrece tareas explícitas. La búsqueda de pagos acepta persona, monto o motivo. Próximos compromisos presenta cada obligación y dirige a su tipo correspondiente. El menú agrupa trabajo diario, dinero, locales/reportes y herramientas después de aplicar los permisos.

Cuentas ofrece «Actualizar saldo» y «Generar reporte» al principio. Bancos, fondos de otras personas, Diners y previsiones conservan secciones independientes. Los perfiles de local conservan asistencia, gastos, comprobantes y su reporte; no reciben permisos nuevos.

## Actualizar saldo

Disponible para propietario desde Cuentas, Registrar y el detalle de cada cuenta. Solo requiere cuenta y saldo real. La fecha y descripción del ajuste se completan automáticamente. Muestra la diferencia antes de guardar; admite coma o punto decimal y cero. No convierte el saldo total en depósito adicional.

- Bancos: utiliza `/accounts/:id/verify` con `update_balance`, fecha de Ecuador y `expected_balance_cents`. Conserva el control de concurrencia y la conciliación existente.
- Fondos en custodia/efectivo: utiliza `/custody/:id/adjust`, versión observada, motivo automático y clave idempotente.
- Conserva datos cuando falla el guardado. Si el servidor guardó pero falla la actualización de pantalla, avisa que el saldo ya fue guardado.
- No modifica el importador bancario, el reconocimiento de comprobantes ni los saldos históricos durante el despliegue.

## Validación

Pruebas locales en bases SQLite en memoria, sin cobros de IA ni cambios en cuentas reales:

- Auditoría por once perfiles, rutas principales, selector de tareas y ajuste rápido, con axe WCAG y detección de desbordamiento.
- Recorridos en 360, 390, 844 y 1440 píxeles: formularios, foco, teclado, cancelación, pérdida de red, bandejas pobladas, búsqueda y privacidad de cifras.
- Ajuste bancario exacto, conflicto 409, decimales y ajuste de efectivo con historial.
- Configuración editable de Morelia y suite de 339 pruebas financieras.

La APK carga la interfaz desde el servidor. Estos cambios visuales no necesitan una nueva compilación nativa. La conectividad real de Gmail y del lector de Android debe evaluarse por su estado; las simulaciones de interfaz no certifican recepción bancaria en un teléfono real.
