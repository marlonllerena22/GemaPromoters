# Reporte diario en una imagen

Desde Mi local → Diario → Reporte en una imagen, cualquier empleada autorizada
puede preparar, guardar o compartir un PNG de su local y fecha. También está
disponible para gerencia al entrar en un local. Usa los datos existentes; no
crea ventas ni movimientos financieros. No requiere APK nueva para el botón web.
Compartir reutiliza Filesystem/Share de la APK; en navegadores utiliza Web Share
y permite descargar cuando el navegador no ofrece envío de archivos.

La hoja reproduce el cuaderno: producto, cantidad, talla, efectivo, transferencia,
tarjeta, columnas de comisión con nombre de cada vendedora, totales, gastos,
entregas y observaciones. Incluye las vendedoras del calendario aunque no tengan
ventas y las vendedoras registradas en los productos. Las comisiones pertenecen
a quien vendió cada producto; no se dividen por asistencia. Calculadas por par,
con la tabla de la marca/local y aviso de la meta mensual. Las columnas extra
de otros pagos y cobros pendientes se muestran cuando hacen falta.

El propietario confirmó expresamente: mostrar comisiones y ocultar caja. Por
eso este reporte compartible siempre excluye saldos de caja/cuentas, costos,
márgenes, sueldos y gastos personales de nómina, incluso si lo genera gerencia.
La tabla general de empleadas mantiene sus permisos previos. Las entregas
son informativas y no se restan otra vez del subtotal venta menos gastos.

La fecha y local se validan en servidor con los permisos vigentes. No admite
exportar todos los locales juntos. Datos ausentes quedan pendientes; nunca se
inventan ventas ni comisiones. Los gastos pendientes de aprobar se advierten.
Observaciones de hasta 1.200 caracteres, guardadas por local/fecha, auditadas y
con control de versión para no sobrescribir cambios simultáneos. Un cambio en
las observaciones requiere actualizar la imagen antes de compartirla.

PNG de alta resolución, fondo blanco, logotipo del local y colores de Gema.
Una sola imagen; el alto aumenta en jornadas extensas sin cortar filas ni
reducir indefinidamente el texto. Si excede el límite técnico de 30 megapíxeles
se informa, sin generar una hoja truncada. No cambia el reporte mensual PDF.

Validación: 364 pruebas de finanzas; generación PNG y SVG escapado, autorización
de los siete perfiles, dos vendedoras, gastos/entregas, observaciones/versiones,
datos incompletos, día vacío y 80 filas. Build de frontend. Prueba móvil local
390×844 con siete sesiones reales aisladas: sin desbordamiento ni infracciones
axe WCAG A/AA; descarga PNG, compartir mediante Web Share simulado y persistencia
de observaciones. No se enviaron reportes a contactos ni se insertaron pruebas
en producción. No se dispone del celular físico para probar su menú de Android.
