# Práctica 5.2 · Electrónica sensorial para IoT

Diana Laura González Rivera · Ingeniería en Sistemas Computacionales

Aplicación web independiente con HTML5, CSS3, Bootstrap 5 y JavaScript. Lee los sensores en el navegador, interpreta el movimiento y usa REST de FastAPI para mandar las órdenes. Los mensajes WSS y el historial de RDS se consultan por separado. Realiza esta práctica con la excavadora física desconectada.

| Movimiento | Acción | Lectura |
|---|---|---|
| Inclinar hacia adelante / atrás | Avanzar / retroceder | β |
| Inclinar hacia la izquierda / derecha | Girar orugas a la izquierda / derecha | γ |
| Rotar hacia la izquierda / derecha | Girar cabina a la izquierda / derecha | α |
| Sacudir hacia arriba / abajo | Subir / bajar la pala | Aceleración vertical |
| Regresar a neutral | Detener | Posición calibrada |

En DeviceOrientation, α corresponde al giro alrededor de Z del dispositivo. Haz el giro manteniendo el teléfono aproximadamente vertical y las inclinaciones cerca de neutral. Los signos de los ejes son valores iniciales y pueden invertirse en `js/config.js` tras comprobar la respuesta en el teléfono. Las inclinaciones, el giro y las sacudidas se evalúan por separado para evitar órdenes ambiguas.

## Ejecutar y publicar

1. Descomprime el ZIP. La raíz del proyecto contiene `index.html`. Ejecuta `npm test` con Node 20 o posterior. Para simular en computadora usa `python -m http.server 5500` y abre `http://localhost:5500`.
2. Sube **el contenido de esa carpeta** a un repositorio nuevo de GitHub. En Vercel selecciona **Add New → Project**, importa el repositorio y elige **Other**. Usa la raíz que contiene `index.html` y deja sin configurar el comando de compilación.
3. Abre la URL HTTPS de Vercel desde Safari o Chrome en el teléfono. Pulsa **Activar sensores**, concede permiso y mantén quieto el teléfono durante la calibración. Pulsa **Calibrar neutral**, espera en neutral y mantén presionado **Mantener para habilitar** mientras haces el gesto. Suelta y vuelve a neutral antes de otra prueba.
4. Confirma que cambien α, β, γ y las lecturas de aceleración. Si el navegador entrega solo aceleración con gravedad, se muestran las lecturas y las sacudidas quedan deshabilitadas. El modo **LOCAL** permite ensayar sin iniciar sesión.

## Usar la API de Diana

El [Swagger de EC2](http://44.193.57.221:8000/docs) confirmó estas operaciones. El servidor publicado debe exponer HTTPS y la ruta real de WebSocket sobre WSS. El navegador móvil bloquea REST en HTTP desde una página HTTPS.

| Función | Operación |
|---|---|
| Inicio de sesión | `POST /api/auth/login` con `email` y `password` |
| Verificar sesión | `GET /api/me` |
| Consultar vehículo | `GET /api/vehiculos/{id}` |
| Consultar catálogo | `GET /api/vehiculos/{id}/comandos` |
| Movimiento | `POST /api/v1/vehiculos/{id}/mover` con `{"id_comando": ID, "origen": "MANUAL"}` |
| Detener | `POST /api/v1/vehiculos/{id}/detener` |
| Diagnóstico de RDS | `GET /api/diagnostico/rds` |
| Historial | `GET /api/vehiculos/{id}/historial` |

1. Autoriza el origen exacto del frontend de Vercel en el servidor, tanto en CORS como en la validación de orígenes que produce el 403. Incluye el origen de Swagger si también harás login desde allí. Usa el esquema y hostname exactos, sin agregar rutas. Si el login expide una cookie, el cliente usa `credentials: "include"`. Para sesiones entre sitios verifica los atributos y la política de cookies del navegador, o publica frontend y API bajo el mismo sitio. Si el servidor admite Bearer, el cliente acepta un token temporal o lee `access_token` o `token` de la respuesta.
2. En **Conexión remota**, escribe el HTTPS de la API, el ID del vehículo y tu sesión. Pulsa **Cargar catálogo** y asigna los ocho comandos activos. Usa `id_comando` del catálogo real. Si falta un comando para girar la cabina o mover la pala, confírmalo con tu backend antes de continuar.
3. Escribe la ruta WSS de la instancia desplegada. Si el backend exige un mensaje inicial JSON, configura su formato. Usa el valor literal `{token}` en el campo donde va el token de la sesión. Indica campo y valor del mensaje de confirmación según el servidor. Conecta un observador independiente en Postman usando la misma URL y el protocolo que corresponda.
4. Pulsa **Conectar WSS y habilitar modo remoto**. Con la excavadora desconectada, prueba cada gesto en el celular. Registra por separado respuesta REST, evento de movimiento del observador e historial. Un handshake exitoso o un mensaje de bienvenida acredita la conexión. Para acreditar un movimiento, compara el vehículo, comando o identificador de la operación y la hora independientemente.
5. Si REST devuelve error o no llega un evento de movimiento, registra el resultado. Si el backend rechaza el envío sin dispositivo, la demostración requiere que el backend tenga un flujo de laboratorio que registre y publique eventos sin hardware. Los datos locales no acreditan REST, WSS ni RDS.

El OpenAPI de EC2 contiene más operaciones que las listadas en la consigna, incluidas administración, soporte, demos y autenticación. La app integra las necesarias para la operación sensorial. Para acreditar las 21 del curso hace falta la lista de operaciones evaluadas. Evita ejecutar operaciones administrativas solo para completar un conteo.

## Matriz de evidencia

| Gesto | ID de catálogo | HTTP | Evento WSS de movimiento | Historial |
|---|---|---|---|---|
| Avanzar | | | | |
| Retroceder | | | | |
| Orugas izquierda | | | | |
| Orugas derecha | | | | |
| Cabina izquierda | | | | |
| Cabina derecha | | | | |
| Subir pala | | | | |
| Bajar pala | | | | |
| Detener en neutral y botón STOP | Ruta específica | | | |

Añade una captura con las lecturas reales del teléfono y otra del cliente WSS. Incluye los enlaces de GitHub y Vercel en la entrega. El repositorio incluye pruebas automatizadas de sensores, transiciones y del contrato REST mediante respuestas controladas. La validación desde un teléfono y el recorrido completo contra EC2, WSS y RDS requieren los endpoints desplegados y una sesión válida.

## Observador WSS de movimientos

Para habilitar la ruta WSS automática en tu EC2, sigue [la instalación del adaptador](ec2/INSTALAR.md).
