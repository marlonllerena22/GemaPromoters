# Revisión de comprobantes y señales bancarias — 1 de diciembre de 2026

## Alcance y evidencia

Revisión de producción mediante diagnóstico cifrado de solo lectura: 134 documentos de 8 usuarios, metadatos, análisis guardados, movimientos vinculados, correos y 27 avisos Android. Se inspeccionaron 129 vistas previas disponibles; 5 imágenes no pudieron renderizarse. La revisión no ejecutó nuevas consultas de IA sobre todo el archivo ni ajustó saldos históricos.

El principal impedimento para automatizar no era la fotografía: Gmail tenía un error de autorización y su última sincronización correcta era del 17 de noviembre. El único dispositivo Android registrado estaba revocado; el último envío al servidor era del 11 de noviembre por la noche (Ecuador). Un permiso local antiguo no equivale a una conexión autorizada por el servidor.

## Mapa del proceso

| Entrada | Extracción y destino | Resultado automático | Excepción visible |
|---|---|---|---|
| Comprobante de cliente | Importe principal, fecha, remitente, banco y cuenta **destino**, referencia bancaria | Envío al responsable; si existe señal bancaria única compatible, asociación sin otro abono | Cuenta ambigua, nombre incompatible, importe o fecha ilegibles |
| Depósito de ventanilla | Fecha e importe impresos; referencia **Documento**, no Control/Sec. del cajero | Cuenta por banco y últimos dígitos; asociación a ingreso compatible | Sin remitente legible o sin cuenta identificable |
| Notificación bancaria oficial de ingreso | Frase de ingreso, importe, referencia, remitente, cuenta receptora si aparece | Registrar una vez; relacionar con comprobante tanto si llegó antes como después | Varias cuentas posibles o más de un comprobante compatible |
| Notificación oficial de pago | Frase de salida, cuenta **origen**, importe y referencia | Débito único cuando la cuenta y la operación quedan identificadas | Rechazada, ambigua o sin cuenta; no inferir origen a partir de destino |
| Correo bancario | Validación de remitente/autenticación y campos bancarios | Registro y corroboración con Android/comprobante; idempotencia por operación | OAuth desconectado, datos insuficientes, contradicciones |
| Foto de cuenta o conversación para pedir un pago | Beneficiario y datos para preparar solicitud | Crear/enrutar solicitud según permisos; no demuestra pago | Falta monto o concepto |
| Planilla IESS | Importe, número de comprobante, concepto, razón social, RUC | Preparar pago; comprobante de pago posterior debe coincidir con importe exacto | Planilla pendiente no es comprobante de débito; no admitir adelanto |
| Factura de gasto, servicios, mensajería | Total pagado, concepto, local y fuente de fondos | Mantener registro y categoría del gasto; afectar caja/cuenta solo según su flujo | Efectivo entregado/cambio o documentos adyacentes no son importe de gasto |
| Promoción bancaria con montos | Filtro de promoción antes de generar movimiento | Descartar del flujo contable | Texto ambiguo requiere revisión |

## Enrutamiento conservado

- Guayaquil en todos los locales → Marlon.
- Norte → Liliana. Si Liliana sube a su ruta autorizada, se conserva la confirmación acordada; los envíos de otra empleada requieren a Liliana o corroboración bancaria.
- Sur → Morelia, salvo Guayaquil.
- Valle → Marlon, salvo destinatario identificado como Liliana o Morelia.
- Bosque → Marlon.
- Las colaboradoras conservan sus permisos actuales. El estado de conexiones bancarias solo se expone al propietario.

## Correcciones de esta revisión

1. Reconocer razones sociales como «Banco Pichincha C.A.» y «Banco de Guayaquil S.A.» sin aceptar nombres bancarios arbitrarios por coincidencias parciales.
2. Separar advertencias informativas de la IA de verdaderos problemas de lectura. La advertencia general sobre autenticidad deja de bloquear el envío al responsable; nunca se usa como acreditación bancaria.
3. Buscar avisos pendientes al recibir un comprobante de local y al editar sus datos. Antes esta búsqueda existía en registro rápido, pero faltaba en esos caminos.
4. No bloquear una coincidencia sin referencia solo porque otro cliente pagó el mismo valor. Exigir cuenta, importe, fecha y nombre compatibles; no unir nombres explícitamente distintos aunque coincida una referencia.
5. Mejorar instrucciones de lectura para depósitos de ventanilla, fechas manuscritas, facturas junto a comprobantes, comisiones separadas y cambio de efectivo.
6. Mostrar en Inicio conexión Android desactivada o estado no comprobado; la pantalla de conexión ya no muestra «conectado» basándose únicamente en el estado local. Revocación, vencimiento y sesión del servidor tienen prioridad.

## Invariantes y límites

- Una foto, un correo y una notificación pueden respaldar **un solo movimiento**. Se conserva trazabilidad de las fuentes.
- Igual importe no basta para unir operaciones; no se adivinan dígitos ocultos ni se selecciona una cuenta entre varias posibles.
- Los saldos ajustados manualmente y las fechas de corte siguen protegiendo los históricos. Esta revisión no reinicia ni vuelve a abonar operaciones antiguas.
- Una notificación identifica una operación, no garantiza el saldo completo del banco. Si no existe señal bancaria ni comprobante suficiente, no se inventa el movimiento faltante.
- No se reactivó por código un dispositivo revocado ni se sustituyó la autorización personal de Google.

## Validación

Pruebas con base de datos en memoria para ambos órdenes de llegada (aviso/comprobante), reenvíos, nombres diferentes, importes iguales, bancos con C.A./S.A., avisos informativos frente a lectura borrosa, permisos y salud de conexión. Suite financiera completa y compilación del frontend; comprobación móvil del aviso de reconexión y navegación.

## Paso necesario en el celular

En Fuentes y conexiones: reconectar Google con la cuenta bancaria autorizada. En la APK: Avisos de tus bancos → Guardar conexión, y comprobar Permiso de Android. Después debe verificarse un movimiento real contra el banco, comprobante y saldo anterior/posterior. Hasta entonces no puede darse por validada la recepción en vivo.
