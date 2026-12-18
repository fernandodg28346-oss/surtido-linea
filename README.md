# Surtido de Línea

App web para el surtido de materiales a líneas de producción: plan de producción, BOM por ensamble, cálculo de cada cuánto surtir cada NP por estación (punto de reorden mínimo 20 % según UPH), confirmación de surtido con gafete, estado de líneas y métricas por rol.

- **Frontend:** HTML, CSS y JavaScript sin compilación (ver [Estructura](#estructura)), publicado con GitHub Pages.
- **Datos:** Supabase (tablas `sl_*`), con actualización en tiempo real entre equipos.

## Cómo se usa

1. **Solicitar acceso:** en la pantalla de inicio, quien no tiene acceso presiona **Solicitar acceso** y captura nombre, gafete, correo y área. No necesita cuenta.
2. **Aprobación:** el administrador revisa la solicitud en **Usuarios** y la aprueba con un rol y una **contraseña inicial** que le entrega a la persona; la app crea la cuenta y la liga a su gafete. En su primer ingreso, la app le pide crear su propia contraseña. Cualquiera puede cambiarla después con **Contraseña** en el menú.
3. **Surtido:** el materialista o el líder de línea presiona **Confirmar surtido** y quien recibe en línea escanea su gafete. Con eso queda registrado quién surtió, quién recibió y a qué hora.

En el menú, cada quien tiene **Avisos**, **Contraseña**, **Claro/Oscuro** (tema; sin elegir, sigue al del equipo, y cada equipo recuerda el que eligió) y **Salir**. En escritorio el menú es una barra angosta de íconos que se expande al pasar el cursor; en celular va arriba, con las pestañas en una fila deslizable.

Estos son los permisos por defecto; el administrador los ajusta en **Ajustes → Permisos por rol**.

| Rol | Acceso |
|---|---|
| Administrador | Todo, incluidos Usuarios y Ajustes |
| Planeador | Plan de producción, BOM, Líneas, Surtido, Métricas |
| Gerencia | Plan de producción (aprueba cambios dentro del plazo), Líneas, Surtido, Métricas |
| Materialista | Líneas y Surtido (confirma surtidos) |
| Líder de línea | Líneas, Surtido (confirma surtidos), Métricas |
| Supervisor | Líneas, Métricas, Surtido, Plan (consulta) |
| Recibe material | No entra a la app; solo su gafete se usa para recibir |

## Puesta en marcha

### 1. Primer administrador

El primer administrador se liga a su gafete desde **SQL Editor** de Supabase (su cuenta debe existir en **Authentication → Users**; cambia el correo y el número de gafete):

```sql
update public.sl_gafetes g
set data = g.data || jsonb_build_object('user_id', u.id::text, 'email', u.email, 'rol', 'admin')
from auth.users u
where u.email = 'tu-correo@empresa.com' and g.id = 'NUMERO_DE_GAFETE';
```

A partir de ahí, el administrador aprueba las solicitudes en **Usuarios**. El registro abierto de Supabase ("Allow new users to sign up") se mantiene desactivado porque el proyecto lo comparte otra app; las cuentas las crea la función `sl-aprobar-acceso` al aprobar.

### Función de aprobación

**Restablecer contraseña:** si a alguien no le llega el correo de recuperación (sin SMTP propio solo llega a los miembros del proyecto de Supabase), el administrador presiona **Restablecer contraseña** en **Usuarios**: la cuenta recibe una contraseña temporal que el administrador le entrega, y al entrar la app le pide crear la suya. Lo hace la función [`sl-restablecer-contrasena`](supabase/functions/sl-restablecer-contrasena/index.ts), que solo responde a un administrador y solo toca cuentas ligadas a un gafete de Surtido. La cuenta es la misma de Control de Personal, así que la contraseña nueva aplica en las dos apps.

[`supabase/functions/sl-aprobar-acceso`](supabase/functions/sl-aprobar-acceso/index.ts) es una Edge Function de Supabase. Solo responde a un administrador (lo comprueba con `sl_es_admin()`), crea la cuenta con la contraseña inicial (o usa la que ya existe con ese correo), la liga al gafete y marca la solicitud como aprobada. Usa la llave de servicio que Supabase da a sus funciones; esa llave nunca está en el navegador.

### 2. Usuarios y permisos

- Una cuenta solo entra si está ligada a un gafete con un rol distinto de "Recibe material"; las demás cuentas del proyecto de Supabase no ven ningún dato.
- Solo el administrador puede crear, editar o dar de baja gafetes; lo valida la base de datos (`sl_es_admin()`), no solo la app.
- **Quitar acceso** desliga la cuenta y conserva el gafete para recibir material.
- Quien solo recibe material no necesita cuenta: registra su gafete en **Usuarios**, a mano o desde Excel.
- Las solicitudes quedan en `sl_solicitudes_acceso` (pendiente, aprobada o rechazada). Cualquiera puede enviar una sin sesión, pero solo el administrador las ve y las revisa.

### 3. Correos de Supabase

El enlace de "¿Olvidaste tu contraseña?" regresa a la app. El servicio de correo incluido en Supabase solo envía a los miembros del equipo del proyecto; para que llegue a todo el personal hace falta configurar un SMTP propio. Con la sesión abierta, cada quien puede cambiar la suya con **Contraseña**. En Supabase, **Authentication → URL Configuration**, agrega la dirección de la app publicada en **Redirect URLs** (la **Site URL** la comparte con Control de Personal; ver [Base de datos compartida](#base-de-datos-compartida)).

## Cargas desde Excel

Cada sección tiene un botón **Plantilla Excel** con las columnas esperadas:

- **Plan:** Fecha, Ensamble, WO (obligatoria, p. ej. `CTI002647`), Cantidad, Turno, Linea (del catálogo, si hay), UPH
- **Líneas** (Ajustes): Linea, Descripcion
- **BOM:** Ensamble, NP, Descripcion, Estacion, CantidadPorUnidad, Empaque, UPH (opcional; normalmente va en el plan)
- **Gafetes:** Gafete, Nombre, Area, Rol (`admin`, `planeador`, `gerente`, `materialista`, `lider`, `supervisor`, `receptor`)

## Cálculo del surtido

Para cada NP en su estación:

- Consumo por hora = UPH del plan × cantidad por unidad del BOM (si el plan no trae UPH, se usa el del BOM)
- Punto de reorden = empaque × % de reorden (mínimo 20 %, se ajusta en Ajustes)
- Cantidad a surtir = empaque − punto de reorden
- Frecuencia = cantidad a surtir ÷ consumo por hora

El surtido de cada ensamble arranca cuando alguien presiona **Iniciar ensamble** en Surtido; el primer surtido es a esa hora, con la estación llena. Una línea está **al 100 %** cuando todos los surtidos cuya hora ya pasó están confirmados.

## Permisos por rol

En **Ajustes → Permisos por rol** el administrador decide qué pestañas ve cada rol (Líneas, Surtido, Plan de producción, BOM, Métricas) y qué acciones puede hacer: modificar el plan, aprobar cambios al plan, editar el BOM, confirmar surtidos, y paros/reconteos/inicio de ensamble. Se guardan en `sl_config` (documento `permisos`) y solo el administrador puede cambiarlos (lo valida la base).

- El administrador siempre tiene todo y es el único con **Usuarios** y **Ajustes**; "Recibe material" no entra a la app.
- Dar una acción también da su pestaña; quitar una pestaña quita las acciones que dependen de ella.
- Un rol sin pestañas no puede entrar (la app avisa antes de guardar).
- **Valores por defecto** regresa a los permisos de la tabla de roles de arriba.
- Acciones nuevas: **Agregar y cambiar ensambles fijos** (Planeador, Gerente), **Consultar BAAN** (Actualizar de BAAN, Cargar WO, Traer BOM; Planeador, Gerente; solo en escritorio), **Validar estaciones** (Materialista, Líder) y **Confirmar movimientos de material** de las rutas (Materialista, Líder).

## Catálogo de líneas y estaciones

Las líneas y sus estaciones se dan de alta desde el layout (solo administrador), para saber exactamente dónde está cada una:

- Al marcar una zona en **Líneas → Layout → Editar layout**, la línea y la estación se eligen de listas, con **+ Nueva línea…** (pide también los **operadores por turno**) y **+ Nueva estación…** para agregarlas al catálogo en ese momento (al escribir una estación nueva se sugieren las del BOM que aún no están en el catálogo).
- **Líneas y estaciones**, en la misma edición, agrega y quita líneas y estaciones sin marcarlas en un plano, y con un botón agrega al catálogo las zonas que ya estaban marcadas antes de existir el catálogo.
- **Ajustes → Líneas y estaciones** muestra el catálogo, avisa las estaciones del BOM que no están en él y lo carga desde Excel (columnas Linea, Estacion y Descripcion; agrega las que falten).

En el plan de producción la línea se elige del catálogo, también al editar; la carga de Excel del plan ignora las filas con una línea fuera del catálogo. En el BOM la estación de cada NP se elige de las estaciones del catálogo, y «Se produce en» ofrece las estaciones de la línea elegida; las estaciones del BOM que no están en el catálogo se marcan y la carga de Excel del BOM las avisa (se cargan igual). Mientras el catálogo no tenga líneas o estaciones, se escriben a mano. Quitar una línea o estación del catálogo no cambia el plan, el BOM ni el plano: solo deja de ofrecerse en las listas.

**Operadores por turno:** cada línea indica cuántas personas de surtido requiere en cada turno para no detenerse. Se captura al crear la línea, se cambia en **Líneas y estaciones** (las que no lo tienen se marcan *Falta*) o por Excel (columna Operadores), y se muestra en Ajustes, en la tarjeta de la línea, al tocar su zona en el plano y en el control de línea de Surtido. Es la base para, más adelante, compararlo con la asistencia de Control de Personal y marcar las líneas en riesgo de paro por falta de personal.

Se guarda en `sl_config` `lineas`: `items` con `nombre`, `descripcion`, `operadores` y `estaciones` (`[{nombre}]`) de cada línea.

## Work order (WO)

Cada ensamble del plan lleva su WO, obligatoria al agregarlo (a mano o por Excel) y editable con **Editar**: letras y números, con guion opcional, de 4 a 20 caracteres (p. ej. `CTI002647`); se guarda en mayúsculas. La WO aparece en el plan, en cada surtido, en las métricas y en los reportes, y queda guardada en cada surtido confirmado. Las filas de Excel sin WO válida se ignoran.

## Layout de planta (vista de Líneas)

La pestaña **Líneas** tiene dos vistas, que se eligen arriba a la derecha y cada equipo recuerda: **Tarjetas** (estado de cada línea con sus resurtidos pendientes) y **Layout**. La vista **Layout** muestra los mapas de planta (uno por site o área, se elige en **Mapa**) con cada estación de surtido marcada como un rectángulo, coloreado con su estado del día y turno elegidos (mismo cálculo que **Líneas**):

| Color | Estado |
|---|---|
| Rojo (parpadea) | Tiene surtidos vencidos; el número indica cuántos |
| Ámbar | Surtido en menos de 15 min, o línea detenida (rayado) |
| Verde | Al 100 % |
| Gris | Sin plan, esperando arranque o falta BOM/UPH |

Al tocar una estación se ven los NP pendientes y **Ir a surtir** abre la pestaña Surtido en esa estación.

**Configuración (solo administrador):** en **Editar layout**:

- **Nuevo mapa**, **Renombrar** y **Eliminar mapa** administran los mapas (el nombre suele ser el site o el área, p. ej. *GDL Norte · B2*). Eliminar un mapa borra su plano y sus estaciones.
- **Subir plano** / **Cambiar plano**: imagen JPG o PNG del mapa elegido; se reduce a 2400 px por lado.
- Se arrastra sobre el plano para marcar cada estación y se elige su línea y estación del catálogo (o se crean ahí mismo; *Toda la línea* = sin estación), con un nombre opcional. Una misma línea y estación no se puede marcar dos veces en un mapa. Las zonas se mueven arrastrándolas y cambian de tamaño desde la esquina; al tocar una se edita o se quita. **Guardar estaciones** aplica los cambios para todos.
- **Líneas y estaciones** abre el catálogo (ver *Catálogo de líneas y estaciones*).

Crear, renombrar o eliminar un mapa y subir su plano se guardan al momento. En el selector de mapa, cada uno indica cuántas estaciones tiene vencidas. Cada equipo recuerda el último mapa que eligió.

Se guarda en `sl_config`: `layout` (`mapas`: nombre, tamaño del plano y zonas de cada uno, en fracciones del plano, así que se conservan al cambiar la imagen) y un documento por imagen (`layout_img_<mapa>`; el primer mapa usa `layout_img`). Las imágenes no se leen con el resto de la configuración: solo la del mapa abierto en la pestaña. El formato anterior, de un solo plano, se lee como el mapa *Planta*.

### Rutas de material

En **Editar layout → Rutas** se toca un área y se elige el ensamble que corre ahí hoy (del plan o fijo; también se puede escribir otro). Se configura su **ruta**: el paso 1 es el área donde se produce y cada paso siguiente es otra área del plano, de tipo **Proceso** (el mismo ensamble sigue), **Se consume en otro ensamble** o **Almacén / embarque** (estos dos terminan la ruta). Cada paso lleva las **piezas por movimiento** al siguiente (sin valor, lo de 1 h de producción) y, en pasos de proceso intermedios, el **tiempo** que pasa ahí. Se guarda en `sl_config` `rutas` por ensamble y línea donde se produce.

- **Layout:** *Mostrar ruta de* dibuja la ruta con flechas numeradas, el siguiente movimiento de cada tramo y las piezas listas para moverse.
- **Surtido → Movimientos de material:** por cada plan con ruta, el material en tránsito en cada paso (producido sin mover, en tránsito, recibido) y el siguiente movimiento de cada tramo: «Mover 50 pzs · 10:30», con **Confirmar movimiento**. Los movimientos salen con el UPH del plan y los paros de su línea; un tramo intermedio espera a que le llegue material. Los movimientos confirmados se guardan en `sl_eventos` (tipo `movimiento`).

### Flujo entre procesos

El flujo se define en el BOM: si el BOM de un ensamble tiene como NP a otro ensamble, ese **subensamble** se produce en su línea y se consume en la estación del ensamble que lo lleva. El ensamble final (empaque) es el que no es subensamble de ningún otro. **Manda el plan:** un ensamble se produce en la línea donde está planeado (o donde corre como ensamble fijo). La **Línea sugerida** del BOM solo se propone al capturar el plan y se usa si el ensamble no está en el plan.

En la vista **Layout**, **Flujo** elige un ensamble final y dibuja flechas del lugar donde se produce cada subensamble al lugar donde se consume, con la tabla de pasos debajo (subensamble, dónde se produce y se consume, pza/u y empaque). Los pasos sin zona en el mapa se listan en gris.

**Editar el flujo (solo administrador):** en **Editar layout → Editar: Flujo** se toca la zona que produce y luego la que consume. Se elige el ensamble que consume, se marcan los subensambles que pasan de una a otra y se captura pza/u, empaque y, opcional, UPH. Al guardar se actualizan los NP del BOM del ensamble en esa estación y el **Se produce en** de cada subensamble. Tocar la etiqueta de una flecha abre la misma conexión para editarla. Los subensambles que llegan a esa estación desde otras líneas no se tocan.

**Flujo en vivo.** Lo que se planea producir de un subensamble se asigna a los planes que lo consumen, desde el turno en que se produce hasta el **fin del turno siguiente**, en el orden en que cada estación lo necesita (según el UPH y el punto de reorden de la estación que consume). Así se mueve directo a la siguiente estación, sin devolverlo al almacén para volver a pedirlo:

- **Surtido**: aviso «Deberás mover X pzs de producto terminado a la siguiente estación» y el panel **Producto terminado**, con cada destino, el siguiente movimiento (piezas y hora; *espera producción* si la línea aún no las tiene listas) y **Confirmar movimiento**, que registra el surtido de esa estación con el gafete de quien recibe. En la estación que consume, cada NP indica de qué línea viene y cuánto llega del almacén.
- **Plan de producción**: cada plan que produce un subensamble indica a qué línea pasa o, si no hay consumo en ese horizonte, «Sin consumo en las siguientes estaciones: N pzs → almacén» (o «Excedente N pzs → almacén» si sobra una parte).
- **Layout**: las flechas del flujo muestran las piezas por mover en la fecha y turno elegidos y la hora del siguiente movimiento.

## Avisos

La campana **Avisos** del menú muestra cuántos avisos sin leer tiene cada quien; al llegar uno nuevo aparece un mensaje. Al tocar un aviso se marca como leído y lleva a la pestaña donde se atiende.

| Aviso | Lo recibe |
|---|---|
| Cambio al plan por aprobar (alta, cambio o baja) | Administrador y quien tenga **Aprobar cambios al plan** (por defecto, Gerencia) |
| Cambio al plan aprobado o rechazado | Quien lo solicitó |
| Solicitud de acceso | Administrador |
| Línea detenida / reanudada | Administrador, planeadores, supervisores, líderes de línea y Gerencia |

Nadie recibe aviso de lo que hizo él mismo. Los generan disparadores de la base (migración `20261110180000_sl_avisos.sql`) en la tabla `sl_avisos`; cada usuario solo puede leer los suyos y marcarlos como leídos. Un error al generar un aviso nunca impide guardar el plan, el paro o la solicitud.

## Métricas

Una pestaña con dos secciones, **Resumen** y **Reportes**, que comparten los filtros: periodo por **día** (en vivo), **semana** (lunes a domingo, últimas 26 semanas) o **rango de fechas** (hasta 62 días), **turno** y **línea**.

- **Resumen:** cumplimiento, % a tiempo, no surtidos y retraso promedio; gráfica por día (en semana o rango); gráfica y resumen **por turno** y **por línea** (a tiempo, tarde, no surtidos); por materialista; **entregas tardías** ordenadas por retraso; bitácoras de surtidos, paros y reconteos.
- **Reportes:** cumplimiento por día y turno (con gráfica por día), surtidos confirmados, entregas tardías, paros y reconteos, y plan de producción con WO. Cada reporte se descarga completo en **Excel** o **CSV** con los filtros aplicados.
- "Tarde" = confirmado después de la tolerancia (10 min por defecto); "No surtido" = ya tocaba y no se confirmó.

## Anticipación y aprobación del plan

El plan se postea con anticipación al **inicio del turno** del plan: 24 horas por defecto. El administrador lo cambia en **Ajustes → Anticipación del plan (horas)**; con 0 no se pide aprobación.

- Altas, cambios (**Editar**: cantidad, UPH, turno, línea) y bajas (**Quitar**) de un plan cuyo turno inicia dentro de ese plazo, o ya inició, se envían a **aprobación de Gerencia**. Con 24 h y el T1 a las 07:00, el plan del T1 de mañana entra directo si se postea antes de hoy a las 07:00. Al editar, cambiar a un turno que inicia dentro del plazo también requiere aprobación.
- Mientras está pendiente, el plan vigente no cambia y un alta pendiente no genera surtidos.
- Gerencia y el administrador ven la cuenta de pendientes en la pestaña del plan y los aprueban o rechazan; sus propios cambios se aplican directo. Quien solicitó puede cancelar la solicitud.
- Cada plan guarda un historial de quién solicitó y quién aprobó o rechazó.
- **Rolar:** un plan que se posteó en tiempo (con la anticipación requerida respecto a su turno original) se recorre a un turno posterior **sin aprobación**, mientras no haya arrancado (sin surtidos confirmados ni ensamble iniciado). La fila muestra desde qué turno se roló. Para mover un plan que no se posteó en tiempo se usa **Editar**, que pide aprobación.

Esta regla la aplica la app según el gafete con el que se entra, igual que los demás roles.

## Ensambles fijos

Un ensamble fijo corre siempre en su línea, sin capturarlo en el plan cada día. Se da de alta en **Plan de producción → Ensambles fijos** con su línea, WO (una para todo el periodo), UPH (o el del BOM), turnos, días y vigencia (*Desde* y, opcional, *Hasta*).

- **Cantidad de cada turno:** UPH × horas libres del turno. Si ese turno la línea tiene otros planes, se descuenta su tiempo (cantidad ÷ UPH); si no queda tiempo, ese turno no se planea. El turno arranca solo al inicio del turno.
- **En la tabla del plan** aparecen sus turnos de hoy a pasado mañana (y de la fecha elegida) con la marca *Fijo*. **Editar** cambia solo ese turno (p. ej. la cantidad) y **No corre** lo quita (p. ej. un día feriado); **Restaurar** lo vuelve a generar. Dentro del plazo de anticipación esos cambios piden aprobación de Gerencia, como cualquier plan. Los turnos de un fijo no se rolan.
- **Surtido, Líneas, Layout, flujo, Métricas y Reportes** cuentan sus turnos igual que un plan normal.
- **Permisos:** quien modifica el plan puede agregar un ensamble fijo cuyo primer turno inicie fuera del plazo de anticipación y cambiar su WO; Gerencia y el administrador lo pueden agregar en cualquier fecha, editar y **Dar de baja**: **Eliminarlo** (si ninguno de sus turnos tiene surtidos), **Retirarlo ahora** (ya no corre ningún turno que no haya empezado; los que ya corrieron conservan sus surtidos) o fijar el **último día que corre**.
- **Varios en una línea:** una línea puede tener varios ensambles fijos en el mismo turno; corren a la vez y no se descuentan entre ellos (solo descuentan los planes normales). Solo se bloquea repetir el mismo ensamble en la misma línea, turnos y días. Si la línea está marcada **Varios ensambles a la vez** (*Líneas y estaciones*), cada fijo usa el turno completo sin descontar tampoco los planes normales.

Se guarda en `sl_fijos` (la definición). Los turnos generados no se guardan; un turno se guarda en `sl_plan` (con el campo `fijo`) solo cuando alguien lo inicia, lo edita o lo marca como *No corre* (`omitido`).

## Surtir (pantalla sencilla)

Pantalla para quien surte (Materialista y Líder de línea la ven primero): una sola tarjeta grande con el **siguiente surtido del turno actual** —cuántas piezas, qué NP, a qué línea y estación y a qué hora— y el botón **ENTREGADO**, que pide el gafete de quien recibe. Colores: **rojo** = ya es tarde, **amarillo** = ya casi (menos de 15 min), **verde** = a tiempo. Debajo, los tres que siguen. Arriba se elige la línea que se surte (o Todas; cada equipo la recuerda). Si la línea está detenida, la tarjeta lo dice.

**Turno actual:** Surtido, Líneas y Layout muestran por defecto el **turno que está corriendo** (con su fecha; el T3 empieza el día anterior) y cambian solos al siguiente. Si se elige otra fecha u otro turno, se queda así hasta volver a *Turno actual*.

## Modelos de medición

En **Ajustes → Modelos de medición** el administrador elige cómo se mide la cobertura de material (`sl_config`, documento `medicion`):

- **Modelo de cobertura por BAAN** (se prende o apaga): inventario de BAAN contra el plan — *Material para el plan*, avisos en Surtido y Cortos.
- Toque del materialista, uno de tres:
  - **Modelo de surtido por gafete** (como siempre): cada surtido se confirma con «Entregado» y el gafete de quien recibe.
  - **Modelo de cobertura por validación**: el materialista revisa la **estación completa** y toca **Todo bien** o **Falta material** (marca qué NP falta), cada *N* minutos (*Validar cada*). No se confirma NP por NP. Surtir muestra la estación que toca validar; Surtido, Líneas y Layout muestran el estado de cada estación (validada, toca validar, validación vencida, falta material) y Métricas, el resumen de validaciones y los faltantes. Se guarda en `sl_eventos` (tipo `validacion`).
  - **Modelo de cobertura por conteo**: en cada visita el materialista **cuenta las piezas** de cada material de la estación (*Contar la estación*) y los siguientes surtidos se recalculan con lo contado (más o menos). Un material en 0 cuenta como *falta material*.
- **Validación con dos conceptos (BAAN y físico):** en los modelos de validación y de conteo, cada estación muestra su estado **físico** (lo que validó o contó el materialista) y su estado en **BAAN** (si el inventario cubre sus NP hasta el fin del turno siguiente: hay material, traer de almacén o no alcanza).
- **Proceso de mover WIP (producto terminado)** (se prende o apaga): botón **Mover producto terminado** en Surtir y en el control de línea de Surtido: cuántas piezas del ensamble salen de la línea y a dónde van (otra línea o almacén). Se guarda en `sl_eventos` (tipo `wip`) y Métricas muestra el resumen. Permiso *Mover producto terminado (WIP)*.
- **Hay de más · contar** (modelo de validación): si el materialista encuentra más material del esperado, cuenta **toda la estación** (piezas de cada NP). Cada NP con más piezas de las esperadas guarda un reconteo y su siguiente surtido se recalcula con su factor de uso (UPH × cantidad por pieza): se surte cuando lo contado baje al punto de reorden. Los NP sin piezas de más siguen igual. El conteo cuenta como «Todo bien». En este modelo, lo esperado en estación supone entregados los surtidos que ya tocaban.

## Plan de producción (vista)

La tabla del plan muestra por defecto solo **los ensambles que corren** (el turno actual y los que vienen); *Ver también los turnos que ya terminaron* muestra todo. El material del plan está en **Cortos**.

## Barra superior y actualización

Arriba de cada pantalla está quién usa la app (**nombre, correo y rol**), el estado de la conexión (**● En línea** / **● Sin conexión**) y los botones **Avisos, Contraseña, Idioma, Tema y Salir**. El menú lateral queda solo con las pestañas.

Los datos se actualizan solos con la conexión en vivo de Supabase. Si esa conexión se cae (internet, el equipo se suspende, el servidor la cierra), la app **se reconecta sola** y vuelve a leer; también relee al regresar a la ventana, al volver el internet y como red de seguridad cada 5 minutos (cada 20 s mientras no hay conexión en vivo). Si alguien dejó el cursor en un campo sin escribir por más de 15 s, la pantalla se actualiza igual y el cursor vuelve a su lugar. El programa de escritorio no frena la app cuando la ventana está minimizada.

Los campos de la app no muestran predicciones de escritura (lo que se tecleó antes); solo el correo y la contraseña del inicio de sesión las conservan.

En **Líneas → Layout**, el **Zoom** va de 50 % (planta completa) a 300 %; cada equipo recuerda el último.

## Modo local (sin servidor, solo escritorio)

Para equipos sin servidor: el programa de escritorio puede guardar todo en **archivos** en lugar de Supabase. Se activa en la pantalla de inicio (**Trabajar sin servidor**) o en **Ajustes → Captura local**. Las pantallas son las mismas.

- **Carpeta del equipo** (por omisión `Documentos\Surtido de Linea`): `usuarios.json` (usuarios de ese equipo, PIN cifrado) y `registros\entregas-AAAA-MM.json` / `eventos-AAAA-MM.json` (lo capturado en ese equipo, un archivo por mes). Al abrir, la app **revisa si existen** el archivo de usuarios y el registro de entregas; si falta el registro lo crea, y si falta el de usuarios pide crear el primer administrador.
- **Carpeta de SharePoint** (opcional): una biblioteca de SharePoint sincronizada con OneDrive en cada equipo (Explorador → *Sincronizar* o *Agregar acceso directo a Mis archivos*). Ahí van el plan, el BOM, los ajustes y BAAN (`datos\<tabla>\<id>.json`, un archivo por registro para que dos equipos no choquen) y una copia de los registros de cada equipo (`registros\<EQUIPO>\`), así todos ven el plan y lo surtido. Los cambios de otros equipos aparecen en segundos (la app revisa los archivos cada 4 s). Sin carpeta de SharePoint, todo queda en el equipo.
- **Entrar:** gafete + PIN. **Usuarios** se vuelve el **UserMaster**: dar de alta (con PIN para quien usa la app; sin PIN para quien solo recibe material), cambiar rol, turno y PIN, y dar de baja. Con carpeta de SharePoint la lista es **la misma en todos los equipos** (`usuarios\<id>.json`, un archivo por usuario; la primera vez se pasan ahí los usuarios que el equipo ya tenía).
- **Quien ya está dado de alta entra en cualquier equipo** con el mismo gafete y PIN, sin volver a darse de alta: con la carpeta de SharePoint es automático (al entrar la app vuelve a leer la lista, por si OneDrive acaba de traer un alta). Sin SharePoint: en un equipo, **Usuarios → Guardar usuarios en archivo** (lleva el PIN cifrado, nunca en claro) y en el otro **Usuarios → Traer usuarios**, o al preparar un equipo nuevo **Traer usuarios de otro equipo (archivo)**. Traer usuarios no borra ni cambia a nadie del equipo; solo agrega a los que faltan (o les pone el PIN si no tenían) y, si el equipo ya tiene máster, el que llega queda como administrador.
- **Máster y administradores por turno:** el primer administrador es el **máster**: nadie lo puede dar de baja ni cambiarle el rol. Solo el máster da de alta administradores, cada uno con su turno (T1, T2, T3); arriba de Usuarios se ve quién es el administrador de cada turno. Los administradores dan de alta y de baja al resto, no a otros administradores.
- **Lo que se ve en todos los equipos:** cada equipo escribe solo su registro y lo copia a SharePoint; al leer se juntan los de todos y, si dos equipos cambiaron lo mismo (p. ej. un paro que se abrió en uno y se reanudó en otro), gana el cambio más reciente. Lo capturado antes de elegir la carpeta de SharePoint, o mientras no estaba disponible, se copia al abrir la app y cada minuto. **Ajustes → Captura local** muestra qué equipos ya comparten sus registros, cuántas entregas tienen y su último cambio; la barra avisa «sin SharePoint» si el equipo no tiene la carpeta.
- **Deshacer un surtido:** en Surtido, tocar un surtido confirmado (verde) lo deshace y vuelve a quedar pendiente; lo puede hacer quien lo surtió, un líder de línea o un administrador. En modo local funciona aunque se haya confirmado en otro equipo (se deja una marca de borrado en el registro propio).
- **Copiar plan, BOM y ajustes a la carpeta** (Ajustes, estando con servidor) pasa lo que hay en Supabase a los archivos para arrancar el modo local con los mismos datos.
- En modo local la app **no consulta Supabase**: no crea la conexión y las librerías vienen dentro del paquete (si se queda en «Cargando…», el diagnóstico tampoco prueba Supabase). Solo usa internet lo que use OneDrive para sincronizar la carpeta, y BAAN sigue por SQL Server dentro de la red.
- En modo local no hay avisos del servidor ni solicitudes de acceso por correo. **Volver a usar el servidor** regresa a Supabase; lo capturado en archivos se queda en la carpeta.

## Datos guardados

Todo se guarda en la base de datos de Supabase del proyecto, en las tablas `sl_*` (Control de Personal usa otras tablas del mismo proyecto). **Ajustes → Datos guardados** muestra qué hay en cada tabla (lo cargado en el equipo; surtidos y eventos de la fecha elegida) y **Descargar respaldo (Excel)** baja una hoja por tabla.

## Idioma (Español / English)

El botón **English / Español** del menú cambia el idioma en ese equipo. La app traduce lo que aparece en pantalla con el diccionario de `js/idioma.js`; los datos (NP, WO, nombres) no se traducen y los Excel que se descargan siguen en español. Para traducir un texto nuevo, se agrega al diccionario.

## Secciones plegables

En **Surtido**, **Plan de producción**, **Cortos**, **Líneas** (cada línea en Tarjetas) y **UPL monitor** cada sección se abre y se cierra tocando su título; cerrada muestra un resumen (vencidos, faltantes, planes con corto…). **Abrir todas / Cerrar todas** arriba de las secciones. Cada equipo recuerda cómo dejó cada sección. Surtido empieza con todo cerrado; en Plan empiezan abiertos los pendientes de aprobación, *Agregar al plan* y la tabla; en Cortos, *Por plan*.

## UPL monitor

Pestaña **UPL monitor** (versión de escritorio; Planeador, Gerencia, Supervisor y administrador): consulta en BAAN los UPL (tabla de UPL en Ajustes → Conexión a SQL Server) con su línea, item, usuario (T$LOGN), almacenes de origen y destino, cantidad requerida (T$OQTY), surtida (T$QANA) y pendiente, estatus y antigüedad desde su última actualización (calculada en BAAN). Por defecto trae los **activos** (sin *Cancelled* ni *Completed*); *Incluir completados y cancelados* los agrega.

- **Semáforo** por horas sin actualizarse: verde, amarillo desde N h y rojo desde M h (4 y 24 por defecto; se cambian en la pantalla y cada equipo los recuerda).
- **Filtros:** estatus con selección múltiple; **WH inicial (origen)** y **WH destino** en listas desplegables de selección múltiple (Todos / Ninguno y el número de UPL de cada uno); búsqueda por UPL, item o usuario. Cada equipo recuerda sus filtros; un almacén nuevo aparece incluido.
- **Gráficas** por estatus, por línea (las 15 con más UPL) y por antigüedad, apiladas por semáforo; resumen de atrasados, en atención y en tiempo, y el UPL más antiguo.
- **Descargar Excel:** todos los UPL que pasan los filtros (no solo los 500 de la tabla), con usuario, cantidades, última actualización, antigüedad y semáforo.
- **Temporizador:** *Actualizar cada* 1, 2, 5, 10, 15 o 30 min (o apagado), con cuenta regresiva y *Actualizar ahora*. Solo consulta mientras la pantalla está abierta. Los datos no se guardan en la base.

## Cortos

La pestaña **Cortos** (Planeador, Gerencia, Supervisor y administrador; se puede dar a otros roles en *Permisos por rol*) genera el listado de materiales del plan en el periodo que se elija (fecha y turno de inicio y de fin, hasta 31 días, y opcionalmente una línea) contra el inventario de BAAN:

- **Requerido** de cada plan = cantidad × cantidad por unidad − lo ya surtido a la línea para ese plan. No cuenta subensambles (se producen en otra línea).
- Los planes se cubren **en orden de arranque**, y cada NP **en cascada**: primero el **banco de línea**, luego el **banco almacén local**, luego el **almacén externo** y luego **otros almacenes**; lo que no alcanza es **corto**.
- **Por plan:** si cubre o no, cuántas piezas alcanzan con el material disponible y qué NP están en corto. **Por material:** requerido, existencia en banco de línea, banco almacén local, almacén externo y otros almacenes, con qué se cubre y cuánto falta.
- **Descargar Excel** genera las dos hojas (Materiales y Planes).

## Ajustes al programa de surtido

En la pestaña **Surtido**, el panel **Control de línea** y cada NP tienen estas opciones (admin, planeador, materialista y líder de línea):

- **Línea detenida / Reanudar línea:** mientras la línea está detenida, los surtidos siguientes quedan en pausa y no se pueden confirmar. Al reanudar, los pendientes se recorren el tiempo que estuvo detenida. También está en cada tarjeta de **Líneas**.
- **Iniciar ensamble:** ningún ensamble genera surtidos hasta que alguien lo inicia; el primer surtido queda a esa hora. (Los planes anteriores a este cambio que arrancaban al inicio del turno conservan ese arranque; si alguno no arrancó y aún no tiene surtidos confirmados, **No ha arrancado** lo deja en espera.)
- **Recontar material:** cuando otra área entrega material (purga, etc.) o el conteo no coincide, se captura lo que realmente hay en la estación. Los surtidos confirmados se conservan y los pendientes se recalculan con lo contado: el siguiente surtido es cuando lo contado baja al punto de reorden, y el total por surtir se reduce en lo que ya estaba en la estación.

Los paros y reconteos se guardan en `sl_eventos` y aparecen en **Métricas → Paros y reconteos**. No se borran desde la app; un reconteo equivocado se corrige con otro reconteo.

En **BOM**, las casillas de la lista de ensambles y **Seleccionar todos** permiten eliminar varios ensambles a la vez.

## Base de datos compartida

Este proyecto de Supabase también lo usa **Control de Personal** (repositorio `fernandodgwk-crypto/control-personal`). Antes de cambiar la base o la configuración de inicio de sesión, revisa que no afecte a esa app.

- **Cuentas:** las dos apps usan las mismas cuentas de Supabase. Una persona puede entrar a las dos con el mismo correo y la misma contraseña; si cambia su contraseña en una app, cambia en la otra.
- **Acceso:** Surtido de Línea da acceso por el gafete ligado en `sl_gafetes`; Control de Personal, por el rol en `perfiles`. Toda cuenta nueva recibe `sin_acceso` en `perfiles` (disparador `on_auth_user_created`), así que una cuenta creada desde una app no ve datos de la otra hasta que su administrador le da acceso.
- **Tablas:** Surtido de Línea usa solo tablas y funciones con prefijo `sl_`; todo lo demás es de Control de Personal. Ninguna app modifica tablas, funciones ni reglas de la otra.
- **Cerrar sesión:** cada app cierra la sesión solo en el equipo actual (`signOut({scope:"local"})`) y borra del navegador solo las claves `sb-<proyecto>-`. No uses el cierre global: sacaría a la persona de la otra app en todos sus equipos.
- **Authentication (una sola configuración para las dos):** *Allow new users to sign up* debe seguir desactivado. En *URL Configuration*, las direcciones de las dos apps deben estar en *Redirect URLs*: cada app manda el enlace de recuperación a su propia dirección y, si falta, Supabase usa la *Site URL*, que es la de una sola app. El SMTP y las reglas de contraseña aplican a las dos.
- **Cuentas desde Surtido de Línea:** la función `sl-aprobar-acceso` crea la cuenta o, si el correo ya tiene una, la liga al gafete sin cambiar su contraseña.
- **Restablecer contraseña desde Surtido de Línea:** `sl-restablecer-contrasena` solo cambia cuentas ligadas a un gafete de Surtido, pero como la cuenta es compartida, la contraseña temporal también aplica en Control de Personal. Las dos apps piden crear una contraseña propia al entrar (`debe_cambiar`).
- **Avisos:** cada app tiene su tabla (`sl_avisos` y `avisos`); ninguna escribe en la de la otra.
- **Datos de BAAN:** tabla propia `sl_baan` (migración `20261202120000_sl_baan.sql`), con las mismas reglas que `sl_plan`.
- **Ensambles fijos:** tabla propia `sl_fijos` (migración `20261201120000_sl_fijos.sql`), con las mismas reglas que `sl_plan`.

## Configuración

[`js/config.js`](js/config.js) tiene la URL del proyecto de Supabase y su clave pública (anon). Esa clave está hecha para ir en el navegador; los datos están protegidos por las reglas RLS. **Nunca** pongas la clave `service_role` en este repositorio.

El esquema de la base está en [`supabase/migrations/`](supabase/migrations/).

## Versión de escritorio (Windows)

La carpeta `escritorio/` genera un programa para Windows con los mismos archivos de la app web (Electron): no requiere instalación ni permisos de administrador y usa la misma base de datos, así que necesita internet. Las librerías (Supabase, Excel) y las fuentes van dentro del paquete, sin depender de CDN ni de Google Fonts.

Para generar una versión (con Node.js 18 o más):

```
cd escritorio
npm install
npm run construir
```

Queda en `escritorio/dist/`: **`Instalar-SurtidoDeLinea-<versión>.exe`** (el instalador, para entregar), la carpeta `Surtido de Linea` (abrir `Surtido de Linea.exe`) y `SurtidoDeLinea-<versión>.zip`. El instalador (`escritorio/instalador.nsi`, se crea si el equipo tiene NSIS: en Windows de nsis.sourceforge.io, en Linux `apt install nsis`) instala solo para el usuario, sin permisos de administrador, en `%LOCALAPPDATA%\Programs\Surtido de Linea`; crea el ícono del menú Inicio y, si se marca, el del escritorio; aparece en *Agregar o quitar programas* con editor **controldeproduccion-devteam**; una versión nueva reemplaza a la anterior y no toca `Documentos\Surtido de Linea` ni `%APPDATA%\Surtido de Linea`. Windows no permite que un programa se ancle solo a la barra de tareas (lo hace el usuario con clic derecho → *Anclar*, o TI por política). Sin firma digital, Windows muestra «Windows protegió tu PC»; se quita firmando el .exe con un certificado de firma de código (de la empresa o comprado). Sube `version` en `escritorio/package.json` en cada entrega. Si a los 20 s la app sigue en «Cargando…», muestra un diagnóstico (Supabase, internet, proxy y últimos errores) y deja un registro en `%APPDATA%\Surtido de Linea\registro.txt`; F12 abre las herramientas de desarrollo.

**Pantalla de inicio (splash):** al abrir, el programa muestra una ventana de 520 × 300 sin bordes, centrada y encima de las demás, con el fondo azul de la marca (#4A6475), el logotipo blanco de axiom (`img/logo-axiom-blanco.png`, 54 px de alto), el nombre en Michroma y abajo un texto de avance en DM Mono («Leyendo configuración…», «Revisando archivos…», «Leyendo datos…»). La ventana principal carga escondida y aparece cuando la app ya dibujó su primera pantalla (inicio de sesión, «Preparar este equipo» o los datos); el splash dura al menos 1.2 s. Si la carga falla se cierra y se ve el error normal; si en 15 s la app no avisa que está lista, se muestra la ventana igual (el splash nunca se queda colgado). Al cerrar se desvanece en 150 ms, salvo con «reducir movimiento» activado en Windows. Archivos: `escritorio/splash.html`, `splash.js`, `splash-preload.js`; la lógica está en `escritorio/main.js` y la app avisa su avance con `slEscritorio.estado()` / `slEscritorio.lista()` (`js/arranque.js`).

**Conexión a SQL Server (solo escritorio):** en **Ajustes → Conexión a SQL Server** se configura, en cada equipo, el servidor, la base, las credenciales (el usuario de Windows de quien usa el programa, o usuario y contraseña de SQL, guardada cifrada con el cifrado de Windows) y los nombres de la tabla del BOM, el procedimiento de inventario y la tabla de WO de BAAN (por servidor vinculado). **Probar** corre cada consulta con 5 filas y muestra las columnas; las pruebas no muestran a dónde se conecta (servidor, base, usuario): la de conexión solo dice si conectó y en los errores esos nombres se tapan con •••. Las consultas son de solo lectura, están fijas en `escritorio/sql.js` y se ejecutan con PowerShell 5.1 y `System.Data.SqlClient` (ya vienen en Windows). La configuración se guarda en `%APPDATA%\Surtido de Linea\sql.json`; los valores iniciales de la empresa van en `escritorio/sql-predeterminado.json`, un archivo local que no se sube al repositorio porque es público.

**Datos de BAAN (escritorio):** con la conexión configurada, el programa de escritorio trae datos de solo lectura y los guarda en `sl_baan`, así la web y los demás equipos también los ven:

- **BOM → Traer de BAAN:** componentes de nivel 1 del ensamble (CHILD, Child_Desc, Quantity), vigentes hoy. Vista previa antes de guardar: NP nuevos, cantidades que cambiaron y NP que ya no están en BAAN (desmarcados; se pueden conservar). La estación y el empaque no vienen de BAAN: se conservan los del BOM actual y se capturan los de NP nuevos.
- **Ensambles fijos por WO:** en *Agregar / Editar ensamble fijo*, **Cargar WO** trae el ensamble y los componentes de la WO con su estación y máximo (misma ventana del plan por WO); cada turno del fijo surte esos componentes en lugar del BOM (*Usar el BOM* lo regresa al BOM).
- **Varias WO en fila:** en *Cargar WO* se pueden escribir varias WO separadas por coma (p. ej. `AKX013284, AKX013285`). Se cargan una por una (*Postear y seguir*) y quedan en fila en la misma línea: la primera arranca como siempre y cada una **entra sola al terminar la anterior** (su arranque + cantidad ÷ UPH, sin contar paros); sus surtidos empiezan a esa hora. Si se quita la anterior, la siguiente se inicia a mano.
- **Plan por WO (Cargar WO):** con fecha, turno y línea elegidos, el planner escribe la WO y la app trae de BAAN el ensamble (HEADER_ITEM), la orden y lo construido, y cada componente con su cantidad requerida para toda la orden (T$QUNE, tabla de componentes de la WO). Por unidad = requerida ÷ orden; **falta surtir** = requerida − construido × por unidad (con otra cantidad a planear, cantidad × por unidad). Se asigna a cada componente su **estación** y su **máximo en estación** (capacidad: cada surtido llena hasta ahí y se repone en el punto de reorden); se recuerdan en el BOM del ensamble para la próxima WO. Al postear, el plan guarda sus componentes y Surtido surte esos componentes (no el BOM). En la tabla, cada WO muestra la orden, lo construido y lo que falta por correr, con aviso si el plan pide más.
- **Material para el plan:** los surtidos pendientes hasta el fin del turno siguiente (mismo cálculo que Surtido, sin subensambles) contra el inventario *Net* de BAAN. En **Ajustes → Inventario de BAAN** cada almacén se marca como **Banco de línea**, **Banco almacén local**, **Almacén externo** o no cuenta. Primero cuenta el banco de línea; si no alcanza, el banco almacén local y luego el almacén externo (*Traer X del…*); si tampoco alcanza, *Faltan X*. Se muestra en **Cortos** y como aviso en Surtido, con lo que hay en otros almacenes.
- **Actualizar de BAAN** (Plan y Ajustes) trae las WO del plan (desde ayer y de los ensambles fijos) y el inventario de los NP de los BOM. En **Ajustes → Conexión a SQL Server** se puede activar que un equipo lo haga solo, cada los minutos que se indiquen (de 5 a 720; 30 por defecto).

Notas: el programa no está firmado, así que Windows puede mostrar «Windows protegió tu PC» (*Más información → Ejecutar de todas formas*); el nombre interno va sin acento porque Supabase rechaza caracteres fuera de ASCII en el User-Agent; «¿Olvidaste tu contraseña?» por correo no funciona en el escritorio (el administrador la restablece desde Usuarios). Si se cambia la versión de supabase-js o de SheetJS en `index.html`, hay que actualizar `escritorio/vendor/`; el script avisa si no las encuentra.

## Estructura

```
index.html            Estructura de la página y orden de carga de los scripts
img/                  Logotipo de la barra (logo.svg) e íconos de la pestaña y de la pantalla de inicio
css/estilos.css       Estilos (tema claro y oscuro, menú lateral, tablero)
js/
  config.js           URL y clave pública de Supabase
  almacen.js          Lectura y escritura en Supabase (tablas sl_*) con tiempo real y reconexión
  local.js            Modo local (escritorio): almacén en archivos, entrada con PIN, UserMaster y Ajustes → Captura local
  estado.js           Estado de la app, parámetros, roles y permisos
  calculo.js          Cálculo del programa de surtido (paros, reconteos, arranque)
  flujo.js            Flujo entre procesos: subensambles, dónde se producen y se consumen
  baan.js             Datos de BAAN: WO, inventario y material para el plan
  rutas.js            Rutas de material: pasos por área, movimientos programados y material en tránsito
  fijos.js            Ensambles fijos: turnos generados (UPH × horas libres) y búsqueda de planes por id
  sesion.js           Navegación, menú y barra superior (usuario, conexión y acciones)
  acceso.js           Inicio de sesión, solicitar acceso, primer ingreso y cambio de contraseña
  avisos.js           Avisos (campana): lista, leídos y aviso al llegar uno nuevo
  grafica.js          Gráfica de barras apiladas (a tiempo, tarde, no surtido)
  vistas/
    plan.js           Plan de producción (aprobación de Gerencia, editar, rolar)
    bom.js            BOM por ensamble
    lineas.js         Estado de líneas
    layout.js         Layout de planta: plano con el estado de cada estación y su edición
    surtido.js        Surtido por estación (lo próximo a surtir primero, secciones plegables), paros, reconteos e inicio de ensambles
    metricas.js       Métricas: filtros de periodo, Resumen y Reportes
    cortos.js         Cortos: material del plan en un periodo contra el inventario (banco, almacén local, otros)
    upl.js            UPL monitor: UPL de BAAN con semáforo, gráficas, filtros y actualización automática
    reportes.js       Reportes de la sección Reportes de Métricas (tabla y descarga a Excel o CSV)
    gafetes.js        Usuarios: solicitudes de acceso, gafetes y roles
    ajustes.js        Parámetros de surtido, catálogo de líneas y permisos por rol
  utilidades.js       Guardado con manejo de errores, confirmaciones y Excel
  arranque.js         Inicia la app (va al final del orden de carga)
supabase/migrations/  Esquema de la base de datos
escritorio/           Versión de escritorio para Windows (Electron): main.js, local.js (modo local), sql.js, construir.js, librerías y fuentes
supabase/functions/   Edge Functions sl-aprobar-acceso (crea la cuenta al aprobar) y sl-restablecer-contrasena
```

Los scripts comparten funciones y variables globales, así que el orden de los `<script>` en `index.html` importa: `arranque.js` siempre va al último.
