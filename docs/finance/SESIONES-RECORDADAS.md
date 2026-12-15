# Recordar dispositivo

Desde diciembre de 2026, las sesiones recordadas no tienen el cierre obligatorio de 30 días. El servidor conserva su vigencia hasta revocación: cierre de sesión, recuperación de contraseña, desactivación de la cuenta o cierre de otras sesiones desde Seguridad. Al cambiar personalmente la contraseña se conserva la sesión actual y se revocan las demás.

Para mantener compatibles las consultas y el lector Android, `expires_at` utiliza el año 9999 como valor de sesión sin caducidad por tiempo. Las cookies HttpOnly/Secure/SameSite=Strict se renuevan por 365 días en cada consulta autenticada o comprobación de sesión: los navegadores limitan la duración real de las cookies, así que borrar datos, reinstalar o pasar un año sin abrir la aplicación puede requerir iniciar sesión otra vez. No se guardan contraseñas en el dispositivo.

Las sesiones recordadas que todavía eran válidas al desplegar se extienden junto a sus lectores bancarios activos. Nunca se reactivan sesiones caducadas, dispositivos revocados ni lectores que ya expiraron. Debe abrirse Gema antes de que venza la cookie anterior para renovarla. No hace falta otra APK.

Sin recordar dispositivo se conservan 12 horas de duración máxima y 30 minutos de inactividad. Desactivar recordar vuelve a ese límite; los lectores siguen sujetos a la sesión original y dejan de funcionar al invalidarla.

Validación: pruebas HTTP de acceso recordado después de más de un año, renovación de cookies, cierre de sesión y revocación del lector; migración idempotente sin resucitar accesos expirados; desactivación de recordar; cambio de contraseña revocando otras sesiones recordadas. La recuperación de acceso individual utiliza el trabajo privado cifrado existente, no una ruta pública.
