# Guía de uso · Nueva Web y Backoffice de Baskonia Mendi Taldea

Esta guía está pensada para probar la nueva web del club sin conocimientos técnicos y recoger vuestro feedback antes de darla por definitiva.

---

## 1. Las dos partes de la plataforma

La plataforma tiene **dos accesos distintos**:

1. **Web Pública** *(la que ve cualquier visitante o socio/a)*
   - **Web oficial:** https://baskoniamt.com/
   - **Entorno de pruebas:** https://baskoniamt-dev.github.io/baskonia-mt/
2. **Panel de Administración (Backoffice)** *(privado, solo Junta / personas autorizadas con usuario y contraseña)*
   - **Oficial:** https://baskoniamt.com/admin/
   - **Pruebas:** https://baskoniamt-dev.github.io/baskonia-mt/admin/

> **Importante:** Las pruebas en el **entorno de pruebas** (`github.io`) usan una base de datos independiente de pruebas; todo lo que creéis o borréis ahí **no afecta** a la web real de `baskoniamt.com`.

---

## 2. Qué se puede hacer en la Web Pública (`/`)

- **Cambiar de idioma:** botón **EUS / CAST** arriba a la derecha para ver toda la web en euskera o castellano.
- **Actividades (Salidas, Cursos, Jornadas y Eventos):**
  - Ver las tarjetas de próximas salidas y actividades abiertas con las **plazas disponibles en directo**.
  - Pulsar **Ver ficha / Apuntarme** para abrir la ficha completa, añadir la cita a vuestro calendario personal (`.ics`) y enviar una **inscripción online** (la plaza se descuenta al instante).
- **Calendario y Crónicas:**
  - Vista de **calendario mensual interactivo** con las salidas pasadas y futuras filtrables por tipo.
  - En las salidas ya realizadas que tengan **crónica publicada**, se puede leer el relato de la actividad, ver el track de Wikiloc y abrir su álbum de fotos.
- **Galería de fotos:**
  - Álbumes organizados por año y salida, con visor de fotos a pantalla completa.
- **Club, Refugio de Iondokorta, Material y Tienda:**
  - Horarios de oficina en la sede, disponibilidad de **crampones, raquetas y piolets**, camisetas del club, enlaces a **rutas de Wikiloc** y descarga de carteles de la temporada.
- **Simulador de Cuotas y Federación (2027):**
  - Calculadora para elegir categoría de socio, ámbito de licencia (`Estado`, `Pirineos`, `Mundo`) y extras (esquí alpino, snow, BTT, etc.), ver el importe exacto y descargar el **resguardo en PDF**.

---

## 3. Cómo usar el Panel de Administración (`/admin`)

### Acceso y perfiles
Al entrar en `/admin` verás una pantalla de acceso con **correo electrónico y contraseña** (los datos del panel quedan ocultos hasta iniciar sesión). Existen dos niveles de permisos:

- **Editor Web:** puede gestionar salidas, crónicas, inscripciones, álbumes de fotos, material, tienda, carteles y rutas de Wikiloc. **No** ve la base de datos de socios ni cobros.
- **Admin · Tesorería:** acceso completo a todo lo anterior **más** socios, cuotas, remesas bancarias SEPA, federación y tarifas.

### Cómo se guardan los cambios
- Los cambios que hagas en `/admin` se guardan **automáticamente en la nube** (arriba verás el indicador en verde pasando de *"Guardando en Supabase..."* al nombre de la base de datos).
- Si otra persona de la Junta está editando a la vez, pulsa **`🔄 Recargar nube`** en la barra superior para traer los últimos datos.
- Con **`Webgunea ikusi ↗`** abres la web pública en otra pestaña para ver al momento cómo queda publicado.

### Las 8 pestañas del Backoffice

1. **1 · Actividades y Crónicas:** crear o editar salidas, cursos, jornadas y eventos; cambiar fechas para el calendario, abrir/cerrar inscripciones, marcar una salida como **Próximamente** u **Oculta (borrador)**, ajustar plazas ocupadas manualmente o escribir la **Crónica** tras la salida.
2. **2 · Inscripciones:** consultar quién se ha apuntado desde la web pública a cada salida y exportar o gestionar las plazas.
3. **3 · Galería (Google Photos):** crear álbumes por año y asociarlos a una salida. Podéis **subir fotos directamente desde el ordenador/móvil** (se optimizan y guardan en la nube del club) o vincular álbumes externos.
4. **4 · Socios** *(solo Tesorería)*: buscador rápido por nombre, DNI, correo o nº de socio; ficha lateral completa para editar datos, alta nueva, marcar bajas y consultar el histórico de cuotas año por año.
5. **5 · Cuotas y Remesas SEPA** *(solo Tesorería)*: ver quién está al corriente de pago en la temporada seleccionada, marcar cobros manuales o devoluciones y generar el fichero **XML SEPA (`pain.008`)** listo para el banco.
6. **6 · Federación** *(solo Tesorería)*: tramitar altas de licencias federativas según la modalidad/ámbito elegido, llevar el control de órdenes de federación y exportar los listados para tramitación y PDF.
7. **7 · Material, Tienda y Carteles:** actualizar unidades disponibles de crampones, raquetas y piolets, horarios de oficina, precio/tallas de camisetas y los carteles PDF/imagen de la temporada.
8. **8 · Tarifas, Importar y Config:** ajustar importes de cuotas del club y licencias de la federación por año, importar socios en lote desde CSV/Excel y añadir rutas al carrusel de **Wikiloc**.

---

## 4. Qué nos gustaría que probéis (para darnos feedback)

1. **Navegación pública:** revisad textos en Euskera/Castellano, secciones, calendario e inscripciones desde móvil y ordenador.
2. **Crear o editar una salida:** probad a crear una salida nueva en `/admin`, ponerla en estado **Oculta** o **Próximamente** y comprobar luego cómo aparece en la web pública.
3. **Publicar una crónica:** añadir un breve texto y foto a una salida pasada y abrirla en la web pública.
4. **Subir fotos a Galería:** crear un álbum de prueba, subir 2–3 fotos desde el dispositivo y verificar que se ven bien en la web.
5. **Inscribirse desde la web pública:** hacer una inscripción de prueba, ver que bajan las plazas libres y comprobar que aparece en la pestaña **2 · Inscripciones**.
6. **Socios y Federación (si tenéis acceso de Tesorería):** buscar un socio, revisar sus cuotas históricas y probar el simulador / alta de licencia 2027.

Cualquier cosa que veáis confusa, textos a pulir, campos que sobren o falten o fallos en móvil, **apuntádnoslo** y lo ajustamos antes de la puesta en marcha definitiva.
