# JetKVM

Supervise sus KVM IP [JetKVM](https://jetkvm.com) desde Gladys, en su red local: temperatura del SoC, tiempo activo, memoria y almacenamiento libres, versiones del firmware y — con la contraseña — la conexión a JetKVM Cloud y la sincronización de la hora. Gladys avisa a sus escenas cuando un JetKVM se desconecta, se reinicia o recibe una actualización de firmware.

Todo se queda en su red: sin cuenta, sin nube. La integración reproduce la integración comunitaria de Home Assistant [HomeAssistant-JetKVM](https://github.com/Poshy163/HomeAssistant-JetKVM) y lee las mismas fuentes.

## Requisitos

El firmware de JetKVM no tiene API pública. Como la integración de Home Assistant, Gladys lee una pequeña API local (puerto 8800) instalada por el script `api-setup.sh`. Instálelo una vez en cada JetKVM:

1. En la interfaz web del JetKVM, abra **Settings → Advanced**, active el **Developer mode** y pegue su clave SSH pública.
2. Desde un ordenador de su red, conéctese al JetKVM y ejecute el script:

   ```bash
   ssh root@<ip-del-jetkvm>
   wget --no-check-certificate -qO- https://raw.githubusercontent.com/Poshy163/HomeAssistant-JetKVM/main/api-setup.sh | sh
   ```

3. Compruebe que `http://<ip-del-jetkvm>:8800/device_info` responde en su navegador.

El script sobrevive a los reinicios. Para quitarlo más adelante, ejecute el mismo comando sustituyendo `sh` por `sh -s -- --uninstall`. Lea el script antes de ejecutarlo: viene de un proyecto de terceros, ni de JetKVM ni de Gladys.

## Instalación

1. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
2. Busque **JetKVM** y haga clic en **Instalar**.
3. Espere a que arranque el contenedor: la integración aparece en la lista.

## Configuración

Abra la pestaña **Configuración** de la integración:

- **Direcciones de los JetKVM**: la dirección IP o el nombre de host de cada JetKVM, separados por comas (`192.168.1.50, jetkvm-oficina.local`). Si puede, dé una dirección fija a sus JetKVM en su router.
- **Puerto de la API**: el puerto de la API `api-setup.sh`, 8800 salvo que lo haya cambiado.
- **Contraseña del JetKVM** (opcional): la contraseña de la interfaz web del JetKVM. Da el estado de la conexión a JetKVM Cloud y de la sincronización de la hora (métricas Prometheus del JetKVM). Sin ella, todo lo demás funciona. Nunca sale de su red y nunca aparece en los registros.
- **Intervalo de actualización**: frecuencia de lectura de cada JetKVM, en segundos (un minuto como mínimo).

Guarde y haga clic en **Probar la conexión**: para cada dirección, la integración indica si el JetKVM responde, con su nombre, versión y temperatura. Los JetKVM aparecen después en la pestaña **Descubrimiento**: añádalos.

## Dispositivos

Cada JetKVM se convierte en un dispositivo de Gladys con estas funciones:

| Función              | Unidad | Detalle                                      |
| -------------------- | ------ | -------------------------------------------- |
| Temperatura          | °C     | Temperatura del SoC                          |
| Tiempo activo        | s      | Tiempo desde el último reinicio              |
| Memoria libre        | MB     | Memoria RAM disponible                       |
| Almacenamiento libre | MB     | Espacio disponible en el sistema de archivos |
| Versión de la app    | texto  | Versión de la aplicación JetKVM              |
| Versión del sistema  | texto  | Versión del sistema JetKVM                   |

La tarjeta del dispositivo lleva una insignia: **local** cuando el JetKVM responde, **inaccesible** si no, con un punto naranja cuando el JetKVM rechaza la contraseña.

El flujo de vídeo del JetKVM (WebRTC) no está disponible en Gladys: use para ello la interfaz web del JetKVM.

## Escenas y paneles

**Disparadores de escena**

- **JetKVM en línea o sin conexión**: un JetKVM deja de responder, o vuelve a responder. Filtre por JetKVM y por nuevo estado; la escena recibe `status` (`online` u `offline`) y `host`.
- **JetKVM reiniciado**: el tiempo activo de un JetKVM volvió a cero. La escena recibe `uptime_seconds`.
- **Firmware de JetKVM actualizado**: la versión de la app o del sistema ha cambiado. La escena recibe `app_version`, `previous_app_version`, `system_version` y `previous_system_version`.

Los disparadores se evalúan en cada lectura del JetKVM (intervalo de actualización de la configuración).

**Acción de escena**

- **Leer un JetKVM**: lee ahora el JetKVM elegido y da a las acciones siguientes `online`, `temperature`, `uptime_seconds` y `app_version`. Un JetKVM inaccesible no es un error: `online` vale entonces falso, compruébelo en una condición.

**Widget del panel**

- **Estado del JetKVM**: la conexión, la temperatura en directo, la memoria y el almacenamiento usados, el tiempo activo, las versiones del firmware, el enlace Ethernet y — con la contraseña — el estado de JetKVM Cloud y de la hora de un JetKVM, con un botón **Actualizar**. Elija el JetKVM en los ajustes del widget (el primero por defecto).

## Solución de problemas

- **«Ningún JetKVM responde»**: compruebe la dirección, que `api-setup.sh` está instalado (`http://<ip-del-jetkvm>:8800/device_info` debe responder) y que Gladys puede alcanzar la red del JetKVM.
- **«Contraseña rechazada»**: vuelva a escribir la contraseña de la interfaz web del JetKVM, o deje el campo vacío.
- **Un JetKVM cambió de dirección**: actualice la lista de direcciones; el dispositivo conserva su historial (se identifica por su número de serie, no por su dirección).

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad de Gladys](https://community.gladysassistant.com) o abra una issue en el [repositorio de GitHub](https://github.com/prohand/gladys-jetkvm/issues).
