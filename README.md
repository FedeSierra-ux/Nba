# NBA Semáforo

Página que toma las líneas de jugadores NBA del día, las cruza con spread, riesgo de blowout, back-to-back y lesiones, y les pone un **semáforo de riesgo**. Muestra en el inicio qué jugadores vienen pasando su línea en cada mercado y arma combinadas sugeridas con su cuota y su probabilidad.

**Versión 0.20.0**

## Novedades de la 0.20.0: el inicio por mercado, la tarjeta del jugador y una página más simple

### En el inicio: una pestaña por mercado

- «Las 10 que más vienen saliendo» tiene cinco pestañas: **Puntos** (la de arranque), **Rebotes**, **Asistencias**, **Triples** y **Todos**. Cada una muestra hasta 10 jugadores con foto, equipo, partido y hora, la línea («Más de 7,5 rebotes»), cuántas veces la pasó («9 de 10») y las **barras de los últimos 10 partidos**: el número arriba, la línea punteada, verde si la superó y rojo si no, el más nuevo a la derecha. Los dudosos van marcados.
- Las barras se ven **también en el celular**.
- «Todos» es el top de siempre (puntos, rebotes, asistencias y combos mezclados): es el que se guarda en el historial y se mide. La opción «Todos los mercados», con robos, tapas y otros, ya no está.
- La pestaña y la cantidad de partidos (10, 15 o 20) quedan guardadas en el navegador.

### Tarjeta del jugador

- Al tocar un jugador del inicio se abre su tarjeta **encima del inicio**: foto, equipo, rival y hora, promedio, línea, acierto en los últimos 20, **defensa del rival** en ese mercado («8º de 30») y las barras con fecha y rival.
- Se cierra con la ×, Escape, tocando afuera o «Atrás», y el inicio queda donde estaba. «Ver todas sus líneas» lleva a la página del jugador.

### Lo que se fue

- **Mi combinada** (los «+ Agregar», la columna, las guardadas y el seguimiento en vivo), **Preguntale a la IA** y **Mis apuestas**. Los enlaces viejos (`#/combinada`, `#/apuestas`, `#/asistente`) abren Partidos.
- **Sugeridas** y «Armá tu combinada» siguen, de solo lectura: patas, cuota y probabilidad. Seguimiento no cambia.
- La clave de Anthropic que la IA guardaba en el navegador **se borra sola** al abrir la página. Las combinadas y apuestas guardadas no se borran del navegador, pero ya no se ven.

### Datos

- `dvp` en cada grupo: puesto de la defensa del rival en ese mercado ante la posición del jugador (1 = la que más permite, 30 = la que menos).
- `fch` en triples: fecha, rival y local o visitante de cada valor de `ult` (triples no tiene registro de partidos propio).
- **Corregido:** `ult` podía no coincidir con los 10 partidos del porcentaje de acierto; ahora salen del mismo registro.
- No suma consultas a LudoProps.

### Pruebas

Nuevas: la tarjeta (`tests/ficha.test.js`), las pestañas (`tests/top.test.js`), la defensa, las fechas de triples y `ult` (`tests/test_acierto.py`), y los archivos y la versión de la página (`tests/pagina.test.js`). Se borraron las de la IA, las apuestas y el vivo.

## Novedades de la 0.19.0: seguimiento orientado al «más de», en tres grupos: Simples, Dobles y Soñadora

### Qué cambia

El **Seguimiento** pasa a tener tres tableros, cada uno con su banco de 100 unidades y su cuenta aparte. Reemplazan a «Las 5 del día», «Combinadas con las 5» y «Sugeridas de la página» (la pantalla Sugeridas sigue igual).

| Tablero | Qué apuesta cada día | Stake |
|---|---|---|
| **Simples** | 5 apuestas simples de cuota **1,50 o más** | 1 a 3 u, según el valor esperado que les da el modelo |
| **Dobles** | 3 combinadas de dos patas, de cuota cercana a 2 o más (desde 1,95) | 2 u cada una |
| **Soñadora** | 1 combinada de cuota **5 o más** | 0,5 u |

- **Orientado al «más de»** (regla 2, `docs/seguimiento.js`): entran todas las líneas «más de»; un «menos de» entra solo si es **muy claro** (el modelo le da 72 % o más) o **muy beneficioso** (valor esperado de +10 % o más, con al menos 60 % de probabilidad). Como mucho uno entre las 5 simples y uno en cada combinada. La regla anterior elegía entre los dos lados por igual y 86 de 95 terminaban siendo «menos».
- **Simples**: las 5 de mayor probabilidad del modelo, una por jugador y, mientras alcance, una por partido.
- **Dobles**: las parejas de partidos distintos con mayor probabilidad conjunta, sin repetir jugadores entre las tres. Cada pata paga 1,40 o más.
- **Soñadora**: la combinación más probable de 3 a 6 patas de partidos distintos que llega a cuota 5 (2 patas si hay solo dos partidos). No es la Soñadora de 7 patas de la pantalla Sugeridas.
- Una misma línea puede estar en más de un tablero. El desglose «Por lado» separa las combinadas que llevan algún «menos» de las que no, para medir si esos pocos «menos» suman o restan.
- «Las 5 de hoy» del inicio son las simples: usan la misma regla.

### Lo que habría dado (19 días reconstruidos, `python3 scripts/backtest.py`, bloque «Seguimiento»)

| | Se cumplieron | Cuota media | Hacía falta | A apuesta fija | Con algún «menos» |
|---|---|---|---|---|---|
| **Simples** (cuota ≥ 1,50) | 56 de 95 (58,9 %) | 1,52 | 65,8 % | **−10,7 %** [−23,4; +2,0] | 3 |
| Simples si la cuota mínima fuera 1,40 | 70 de 95 (73,7 %) | 1,42 | 70,6 % | +4,2 % [−7,8; +16,1] | 4 |
| Simples a 1,50 eligiendo entre los dos lados | 61 de 95 (64,2 %) | 1,53 | 65,5 % | −2,1 % [−13,2; +8,9] | 91 |
| **Dobles** | 30 de 57 (52,6 %) | 2,02 | 49,5 % | +6,0 % [−18,6; +33,9] | 6 |
| **Soñadora** | 0 de 19 | 5,05 | 19,8 % | −100 % | 8 |

- **Pedir 1,50 en las simples empeora el resultado reconstruido**: el acierto baja más de lo que sube el pago. Los intervalos se superponen (son 95 apuestas), pero es la señal que hay.
- **El modelo le daba 20,6 % a cada soñadora** (unos 4 aciertos en 19) y no salió ninguna. Con tan pocas puede ser mala suerte, pero es el tablero del que menos hay que esperar. A una por día no junta 300 apuestas en una temporada: su rendimiento va a seguir siendo sobre todo suerte.
- **Los «menos» que deja entrar la regla tampoco rindieron en esta muestra**: 8 de 19 a cuota 1,40 o más (−29 %); con valor esperado de +8 % o más, sin otra condición, 40 de 86 (−10 %). Son muy pocos para concluir, pero es otra razón para el tope de uno.
- La cuenta no filtra por lesiones y solo usa apuestas que se pudieron corregir.

### Lo que dejó la investigación de esta vuelta: nada nuevo mejora el acierto de forma confiable

**Afuera.** No apareció ningún modelo de props (hecho con Claude, Grok, ChatGPT u otro) con récord auditado que gane. Los que publican +25 % o 67 % de acierto son vendedores sin auditoría. Lo que mejor respaldo tiene es comparar precios entre casas, no predecir jugadores:

- [Un desarrollador que publicó sus cuentas](https://www.buildwithallen.com/posts/positive-ev-sports-betting-app/): 2.252 apuestas de props de NHL cerradas, simuladas, a favor del precio de Pinnacle o del consenso: +2,6 % (+3,6 % con ventaja de 3 puntos o más). Sus seis modelos estadísticos no pasaron su propio examen.
- [Oddsfloor](https://oddsfloor.com/sharpest-sportsbooks) (391.679 líneas de props NBA): entre las casas comunes, DraftKings es de las más precisas y las otras siguen el 37 % de sus movimientos; a bet365, el 8 %. **Conviene más DraftKings que bet365 como referencia.**

**Con nuestros datos** (*walk-forward*, 19 días; «más» de cuota 1,50 o más, hasta 20 por día, 296 apuestas; hoy acierta 58,8 % y hace falta 65,9 %):

| Idea | Acierto | Precisión general (Brier) | Veredicto |
|---|---|---|---|
| Línea que contradice a su propia escalera | 60,5 % | igual | dentro del azar |
| Línea que contradice a los otros mercados del jugador (P+R+A contra la suma) | 59,8 % | igual | dentro del azar |
| Memoria de los errores de la casa con cada jugador | 60,1 % | algo peor | no |
| Tendencia y variabilidad de minutos | 63,8 % | peor | no: el efecto de la tendencia es −0,03 ± 0,10 en los días anteriores (19/11 al 6/12), todo salía de los últimos |
| Árboles de decisión (LightGBM) con todo junto | 59,1 % | mucho peor | no |
| Descartar el «más» que DraftKings contradice (cuota de apertura) | 59,1 % | — | no: en las 5 simples da 54 de 95 contra 58 |

- **DraftKings, en el promedio de las líneas principales, sí dice algo**: cuando pone la línea más abajo que Betano, el «más» de Betano rinde entre −12 % y −15 %; cuando la pone más arriba, entre −6 % y −13 %. Sigue siendo pérdida y no se traslada a las apuestas elegidas. Solo se pudo medir con la cuota de apertura, que es vieja.
- **De dónde salen**: ESPN (`sports.core.api.espn.com/…/odds/100/propBets`) da gratis y sin clave las props de DraftKings con los dos lados, y conserva las de partidos viejos con la apertura y la última cuota. Ojo: la última se sigue actualizando con el partido empezado (`lastUpdated`), así que no sirve para elegir.
- **Lo que más mueve el acierto es la cuota mínima**, no el modelo: 73,7 % con 1,40 contra 58,9 % con 1,50 en las 5 simples.

### Datos

- **`historial/<fecha>.json`**, bloque `seg` v = 2: `{v, regla, simples: [{id, j, eq, gid, m, per: null, L, lado, cu, p, pi, stake}], dobles: [{stake, cuota, p, legs: [...]}], sonadora: [...]}`. Cada combinada lleva sus patas enteras.
- **`seguimiento.json`** v = 2: tableros `simples`, `dobles` y `sonadora`; `por_tipo` de una combinada es `solo_mas` o `con_menos`.
- **El registro empieza de cero** el primer día con apuestas de la regla 2. Un `seg` v = 1 (si el 29/12 alcanzó a quedar fijo con la regla anterior) queda en el historial pero no se cuenta: es otra regla.

### Pruebas

- Node: 238 pasan, 4 se saltean por falta de datos reales. Python: 297. Hay una prueba que compara la elección de `scripts/backtest.py` con la de `docs/seguimiento.js` y otra que compara el armado de combinadas con probar todas las posibles.
- Punta a punta: los 8 pasos de Seguimiento pasan. Fallan 7 pasos de otras pantallas, los mismos 7 que en la 0.18.0 corrida al lado con los mismos datos de ejemplo.
- Con todas las apuestas perdidas (o todas ganadas) no se informa margen de error: la cuenta daba «± 0,0 %», como si el resultado fuera seguro.
- `scripts/backtest.py` suma el bloque «Betano contra bet365», que aparece cuando haya resultados de días con cuota de bet365 guardada (desde el 29/12).

## Novedades de la 0.18.0: seguimiento de apuestas ficticias, las 5 del día y el modelo revisado con los «menos»

### Seguimiento: qué pasaría si apostaras todos los días lo que elige la página

Pantalla nueva **Seguimiento**. Cada día, antes del primer partido, quedan fijas unas apuestas ficticias y después se anota cómo le fue a cada una. Son tres tableros separados, cada uno con un banco de **100 unidades**:

| Tablero | Qué apuesta cada día | Stake |
|---|---|---|
| **Las 5 del día** | 5 apuestas simples | 1 a 3 u, según el valor esperado que les da el modelo |
| **Combinadas con las 5** | Una doble (las 2 primeras), una triple (las 3 primeras) y una con las cinco, solo si las patas son de partidos distintos | 2 u, 1 u y 0,5 u |
| **Sugeridas de la página** | Las combinadas de la pantalla Sugeridas, una por nivel: Segura, Intermedia y Soñadora (la variante de menos patas) | 2 u, 1 u y 0,5 u |

- **Cómo se eligen las 5** (regla 1, `docs/seguimiento.js`): de los partidos que no empezaron, todas las líneas «más de» de la escalera y el «menos de» de la línea principal con cuota de Betano de **1,40 o más**; se ordenan por la **probabilidad del modelo**; una sola por jugador y, mientras alcance, **una sola por partido** (con menos de 5 partidos se permite una segunda y una tercera). Quedan afuera los mercados de un cuarto, los que el box score no permite corregir (tiros de dos, triples intentados) y los jugadores con cualquier estado de lesión que no sea «Probable».
- **Stake de las simples**: 3 u si el valor esperado (probabilidad × cuota − 1) es de +1 % o más, 2 u si es de −2 % o más, 1 u si es menos. En las combinadas el stake baja con las patas: cuantas más patas, más se queda la casa.
- **Cuándo quedan fijas**: igual que el top 10, se renuevan en cada corrida completa mientras no empiece ningún partido y desde el primero no se tocan (bloque `seg` de `historial/<fecha>.json`). El historial está en git: cada apuesta queda con fecha y hora de commit antes del partido.
- **Cómo se califican** (`scripts/seguimiento.py`, con las reglas de `resultados.py`): «menos de» es el espejo de «más de»; jugador que no jugó o empate en línea entera = **anulada** (se devuelve el stake y no cuenta ni como apostada ni como acierto); en una combinada, la pata anulada sale de la cuenta y la cuota se recalcula. Neto = stake × (cuota − 1) si gana, −stake si pierde. **Rendimiento** = neto / unidades apostadas. Si un partido se suspende o su resultado no llega nunca, a los **7 días** lo que quedó pendiente se anula (queda marcado `vencida`). Los dobles convertidos, que el box score no trae, se calculan como tiros de campo − triples; una Sugerida con una pata que no se pueda corregir no se sigue (podría perder pero nunca ganar).
- **Margen de error por día, no por apuesta**: la doble, la triple y «las cinco» de un día comparten patas y se ganan o se pierden juntas; contarlas como independientes daría un margen un tercio más chico del real. Por eso el margen aparece recién con dos días cerrados.
- **Un archivo roto no deja al sitio sin registro**: el día que no se puede leer se saltea con un aviso en el log y el resto se calcula igual.
- **Empieza el 29/12/2026 y solo hacia adelante.** No se muestran días reconstruidos como si fueran registro: una regla elegida mirando el pasado siempre luce bien en el pasado.
- **Lo que se ve**: banco y neto, rendimiento con su margen de error, acierto al lado de lo que hace falta acertar para no perder, peor caída, evolución del banco, desglose por stake y por tipo, y el día por día con cada apuesta (jugador, línea, cuota, stake, resultado, valor real y neto). Hasta juntar **300 apuestas cerradas** la pantalla avisa que el resultado es sobre todo suerte: con cuotas de 1,45, el margen de error del rendimiento con 100 apuestas es de ±7 puntos y con 300 de ±4.
- En el **inicio**, «Las 5 de hoy»: las fijas del día (o, si todavía no hay foto, las que saldrían ahora, marcadas como provisorias), con el botón para sumarlas a Mi combinada. Si la cuota cambió desde que quedó fija se ven las dos («fijada a 1,99 · ahora 1,40») y el «+» suma la de ahora; si el jugador pasó a estar en duda o de baja, aparece su estado; y si los datos no son de hoy, el título dice de qué día son.

### El modelo, revisado con los resultados del 28/12

Con 24 días y 61.117 líneas calificadas (19 días de prueba *walk-forward*, 51.580 líneas):

- **La calibración sigue empatando con la casa y ninguna variante la mejora**: Brier 0,2072 contra 0,2079 (−6,5e-4, intervalo por días [−11,7; −0,5], mejor 14 de 19 días). No se cambió ningún parámetro.
- En la zona que se juega (cuota ≥ 1,40 y probabilidad ≥ 60 %): 60,5 % de acierto donde hacía falta 67,8 %, **−10,8 %** a apuesta fija [−12,4; −8,6] (3.153 líneas).
- **El «más» está caro; el «menos» pierde menos de la mitad.** En la línea principal (49.477 líneas, 41 días) el «más» acierta 48,0 % cuando la casa sin margen dice 49,5 %: **−10,5 %** [−11,9; −9,0] contra **−4,7 %** [−6,1; −3,3] del «menos». Cuando además el modelo le da al «menos» 2 puntos o más por encima de la casa, queda cerca de cero (−0,8 % en 9.680 líneas de cuota ≥ 1,40; −3,0 % en la primera mitad de los días y +0,3 % en la segunda). Por mercado, el «menos» de robos y tapones es el más barato (+0,2 % [−3,7; +4,2], 3.109 líneas) y el de tiros y libres el más caro (−7,8 %). Ninguno gana con seguridad.
- **Cómo conviene elegir 5 simples por día** (cuota ≥ 1,40, una por jugador y por partido; `python3 scripts/backtest.py`, bloque «Simples del día»):

| Las 5 del día según… | Se cumplieron | Cuota media | Hacía falta | A apuesta fija |
|---|---|---|---|---|
| **Probabilidad del modelo, los dos lados** (la regla que quedó) | 70 de 95 (73,7 %) | 1,44 | 69,7 % | +5,9 % [−6,5; +17,7] |
| Probabilidad del modelo, solo «más» | 71 de 95 (74,7 %) | 1,41 | 70,8 % | +5,6 % [−6,3; +17,5] |
| Probabilidad del modelo, solo «menos» | 71 de 95 (74,7 %) | 1,44 | 69,4 % | +7,7 % [−4,6; +19,3] |
| Probabilidad de la casa | 59 de 95 (62,1 %) | 1,40 | 71,4 % | −13,0 % [−24,8; −2,5] |
| Valor esperado del modelo (probabilidad ≥ 55 %) | 55 de 95 (57,9 %) | 1,76 | 56,9 % | +1,8 % [−13,8; +16,8] |

  Son 95 apuestas: los intervalos incluyen el cero y nada de esto prueba ganancia. Además la reconstrucción solo usa apuestas que se pudieron corregir y no filtra por lesiones; en vivo, alrededor de 1 de cada 10 elegidas termina anulada (el jugador no juega). Lo que sí se repite con más volumen: con 20 por día, solo «más» acertó 67,2 % y solo «menos» 70,6 %; y **una por partido** rindió mejor que dejar varias del mismo partido (71,5 % contra 64,5 % con 20 por día). Con la regla que quedó, 86 de las 95 fueron «menos de» (robos, pérdidas, tapones y faltas sobre todo).
- **La misma regla con las probabilidades tal como se publicaron** (fotos del 14 al 28/12, sin recalcular nada; los primeros días son anteriores a la calibración): 45 ganadas y 22 perdidas (67,2 %, hacía falta 66,2 %), **−0,3 % a apuesta fija y −2,6 % con los stakes** de 1 a 3 unidades. Es decir: la mirada más favorable da +5,9 % y la más cruda da apenas abajo de cero. Lo esperable es quedar cerca de empatar con la casa, no ganarle con claridad; para eso está el seguimiento.
- **Las combinadas Sugeridas vienen mal**: Segura ganó 6 de 28, Intermedia 12 de 73 y Soñadora 0 de 23 (todas las fotos con resultados). No se cambiaron en esta versión: ahora se siguen con stake para medirlas al lado de las combinadas armadas con las 5.
- `scripts/backtest.py` suma el bloque **«Simples del día»** (la misma elección que la página, con probabilidades recalculadas sin mirar el futuro e intervalos por día), para volver a medirlo cuando haya más días.

### Lo que dejó la investigación de esta vuelta

- **El «más» caro no es cosa de Betano.** Un informe con 223.353 props de dos temporadas (HitRadar, línea principal, precio de apertura sin margen) encontró que el «más» rinde entre 1,3 y 1,5 puntos por debajo de su precio en casi todos los tramos, con racha buena o mala. Un backtest publicado en GitHub (616.000 líneas, muestra ciega aparte) vio lo mismo y que lo único que aguantó fuera de muestra fueron los «menos»; su autor concluye que «nada es rentable con confianza estadística». Coincide con lo medido acá.
- **Las rachas ya están en el precio** (el mismo informe: tras 5 de 5 o 10 de 10, el «más» sigue por debajo). Lo que más pesa en una proyección son los **minutos**; ritmo, defensa rival y localía casi no cambian el error.
- **Ningún modelo publicado con muestra grande le gana a su casa con datos públicos**: una auditoría de 1.197 apuestas de props dio −8,6 %. Los vendedores que publican +10 a +15 % no están auditados.
- **Stake**: con ventaja chica o incierta, lo que recomiendan Thorp y los trabajos sobre Kelly con probabilidades estimadas es apostar de menos, nunca de más; una combinada solo entra en una cartera Kelly si cada pata tiene valor por sí sola. Por eso los stakes del seguimiento son chicos, bajan con las patas y la pantalla muestra también el rendimiento a apuesta fija.
- **Cuánta muestra hace falta**: el error del rendimiento a apuesta fija es aproximadamente √((cuota − 1) / apuestas). Para distinguir un 5 % real hacen falta unas 800 apuestas a cuota 1,5 y unas 3.200 a cuota 3.
- **Pendiente para la próxima revisión**: desde el 29/12 el historial guarda la cuota de bet365 de cada línea (`b3`); con dos o tres semanas se podrá medir si conviene apostar solo donde Betano paga más que el precio sin margen de bet365, que es la idea con mejor respaldo afuera.

### Datos

- **`historial/<fecha>.json`**: `actualizar.py` conserva `seg` de una corrida a la siguiente igual que `sugeridas` y `top` (`FOTO_CONSERVA`): sin eso, cada corrida completa volvería a elegir las apuestas con partidos ya empezados. Bloque nuevo `seg` = `{v, regla, simples: [{id, j, eq, gid, m, per: null, L, lado, cu, p, pi, stake}], combinadas: [{id, n, stake, cuota, p}], sugeridas: [{i, id, stake}]}` (`combinadas[].n` = cuántas de las primeras simples la forman; `sugeridas[].i` = posición en `sugeridas` de la misma foto).
- **`seguimiento.json`** (nuevo, no está en git: lo calcula cada corrida con el historial y los resultados, sin red): resumen de cada tablero y el día por día con cada apuesta. Formato en la cabecera de `scripts/seguimiento.py`.
- **Workflow**: paso nuevo «Seguimiento de apuestas ficticias» después de la foto, en las tres velocidades.

### Pruebas

- Python: 295 pruebas (`tests/test_seguimiento.py` nuevo: calificación de «más» y «menos», anuladas, combinadas, bancos, error por día, vencimiento a los 7 días, archivos rotos; más las del bloque «Simples del día» del backtest, la del workflow y la que recorre `actualizar.py` + `foto_sugeridas.js` para comprobar que las apuestas no se vuelven a elegir con un partido empezado).
- Node: 235 pruebas (231 pasan y 4 se saltean sin los datos reales): `tests/seguimiento.test.js` (la elección, los stakes, las combinadas, la foto) y `tests/seguimiento_vista.test.js` (lectura de `seguimiento.json` con archivos rotos u hostiles y lo que se muestra).
- De punta a punta: 104 pasos, 100 bien (8 nuevos: pantalla vacía, los tres tableros, gráfico por teclado, con el dedo y su tabla, día pendiente y parcial, «Las 5 de hoy» fijas y provisorias, archivo hostil, `seguimiento.js` que no carga, 320 px y encabezado de 1060 a 1360 px). Fallan los 3 de siempre (Armá tu combinada, Líneas que mejoran por las bajas, la IA simulada) y uno que depende de la fecha de los datos de desarrollo; ninguno toca lo nuevo.
- Dos revisiones de código independientes antes de publicar. La primera encontró que la foto perdía las apuestas en cada corrida completa (se habrían vuelto a elegir con partidos empezados); quedó corregido y con prueba. La segunda no encontró inyección de HTML con archivos hostiles y dejó ocho correcciones menores de la pantalla, todas hechas.

## Novedades de la 0.17.0: lesiones al minuto con el reporte oficial de la NBA y cuotas de bet365 al lado de las de Betano

### Lesiones al minuto

La idea original era leer la cuenta de Underdog NBA en X. No se puede gratis: la API de X cobra por uso (≈ 9 a 30 dólares por mes para seguir una cuenta) y los espejos gratuitos dejaron de funcionar. Pero casi todo lo que esa cuenta publica sale de dos fuentes de la propia NBA, gratuitas y sin clave, y esas son las que se leen ahora:

- **El reporte oficial de lesiones**: un PDF que la NBA publica **cada 15 minutos, las 24 horas** (comprobado), con el estado de cada jugador (baja, dudoso, en duda, probable, disponible), el motivo y los equipos que todavía no mandaron su reporte.
- **Los quintetos de nba.com**: titulares previstos y confirmados de cada partido, y los inactivos.

`scripts/lesiones.py` (nuevo, solo biblioteca estándar: lee el PDF a mano, sin dependencias) los baja, los compara con la lectura anterior y escribe `docs/data/lesiones.json` con el estado de cada jugador, los quintetos y las **novedades** de las últimas 36 horas: quién cambió de estado, quién apareció en el reporte, quién dejó de figurar (disponible) y qué quintetos se confirmaron. A cada jugador le agrega, con los box scores ya guardados, si es titular o figura y cuántos partidos lleva afuera, para separar la noticia de la baja larga que ya se conocía.

Qué se ve en la página:

- **Inicio → «Lesiones al minuto»**: las novedades importantes de los partidos de hoy (y las de mañana aparte), con hace cuánto pasó, el cambio («Dudoso → Baja»), el motivo, si es figura o titular, si tiene líneas hoy y si está en tu combinada. Dice de qué reporte sale y hace cuánto se leyó, y avisa cuando el reporte es viejo. Con la página abierta se vuelve a consultar cada 3 minutos.
- **Estado más fresco en toda la página**: si el reporte oficial da a un jugador un estado más grave que el del tablero, se muestra el oficial (nunca se baja la gravedad). El top 10 del inicio deja afuera a los que el reporte da como baja o dudosos.
- **Quintetos**: los confirmados aparecen en la lista, y cada tarjeta de partido muestra el quinteto previsto o confirmado de cada equipo.
- **Mi combinada**: cada pata cuyo jugador figura como baja, dudoso o cuestionable lleva un aviso, y si la novedad llega con la página abierta aparece un cartel. Esos jugadores tampoco entran en las sugeridas ni en «Armá tu combinada».
- **Avisos del navegador** (opcional, botón «Activar avisos»): una notificación por cada novedad importante mientras la página esté abierta. Funciona en computadora; en el celular (Chrome de Android, iPhone) el navegador no lo permite sin instalar la página como aplicación, y ahí quedan el punto en la pestaña Partidos, el cartel y la lista.
- **La IA** ve el estado oficial y tampoco sugiere ni arma combinadas con esos jugadores.
- **Lo que no cambia con el estado oficial en la página**: la probabilidad y el color de cada línea salen de `hoy.json` (que ya incorpora el reporte en cada corrida); entre corrida y corrida, el reporte más nuevo cambia etiquetas, exclusiones y avisos, no los números.

En los datos, `actualizar.py` usa el reporte oficial como tercera fuente del estado de cada jugador, junto a LudoProps y ESPN: solo **sube** la gravedad (una baja que ya conocían las otras fuentes no se levanta sola), marca la fuente (`est_f: "NBA"`) y cuenta a los descartados del reporte para la marca de «baja reciente». Un reporte de más de 3 horas no se usa.

**Cada cuánto se lee de verdad.** El lector corre en una tercera velocidad del workflow (minutos 16 y 46, sin ninguna consulta a LudoProps) y también dentro de la liviana y la completa. Pero los `schedule` de GitHub son *best effort*: medido el 29/12/2026 sobre las últimas 100 corridas, el workflow corrió **≈ 7 veces por día**, no 48. Para que las lesiones lleguen cada 15 minutos hay que activar el disparador externo gratuito con `modo = lesiones` (≈ 10 minutos de configuración, pasos en `scripts/DISPARO_EXTERNO.md`; necesita un token que solo puede crear el dueño del repositorio). Mientras tanto, la página dice siempre de qué hora es el reporte que está mostrando.

### bet365 al lado de Betano

LudoProps ya traía, en las mismas respuestas que se bajaban, la cuota de bet365 de la línea principal (y de algunas alternativas). Ahora se publica (`b3` en cada paso) y se muestra junto a la de Betano, marcando cuál paga más; en la página del jugador hay un enlace a esa apuesta en bet365 cuando LudoProps lo trae. Ninguna consulta nueva.

- El día de la prueba (28/12): 222 líneas con las dos cuotas; bet365 pagó más en 156, igual en 12 y menos en 54 (mediana: 3,8 % más).
- En «Líneas → Más filtros»: «Solo donde bet365 paga más que Betano».
- **No entra al modelo** ni al semáforo, a la cuota mínima, a las sugeridas ni a Mi combinada: todo eso sigue con Betano. Es solo para comparar, que es lo único que la investigación de la 0.16 mostró que baja el margen de la casa.
- Stake sigue como estaba (a mano o con la foto del cupón): sus términos prohíben la captura automática.

### Datos y seguridad

- `lesiones.json` y los archivos de la NBA vienen de afuera y se tratan como tales: topes de tamaño al bajar y al descomprimir, un PDF incompleto (le falta una página o está cortado) se rechaza entero y queda la lectura anterior, y un `lesiones.json` anterior con cualquier forma rara no traba las lecturas siguientes ni puede tirar la corrida principal.
- El enlace de bet365 solo se publica si el dominio es exactamente `www.bet365.bet.ar` o `www.bet365.com`.
- La corrida de lesiones vuelve a publicar el sitio sin pisar datos más nuevos (ver «Actualización de datos: tres velocidades»).
- Dos revisiones de código independientes (lector y workflow; interfaz): 20 hallazgos de robustez, ninguno alcanzable con datos normales; se corrigieron todos los de gravedad media y casi todos los menores (queda anotado uno: un homónimo en otro equipo, si es el único con ese nombre en los datos, hereda la marca de titular). En la interfaz, un `lesiones.json` malicioso en todos sus campos no logró ejecutar nada.

### Pruebas

- `python3 -m unittest discover -s tests`: 272 pruebas (39 nuevas: lector del PDF con reportes sintéticos, quintetos, novedades, descarga con errores simulados, archivos hostiles, bet365 y workflow).
- `node --test tests/*.test.js`: 205 pruebas (30 nuevas: `tests/lesiones.test.js`, las de bet365 en `tests/app.test.js` y la de la IA con el reporte oficial).
- `tests/e2e.js`: 10 pasos nuevos (sección de lesiones con y sin archivo, reporte viejo, novedad que toca una pata, píldoras y filtro de bet365, a 320, 390 y 1360 px).

## Novedades de la 0.16.0: «Las 10 que más vienen saliendo» en el inicio, modelo revisado y una baja reciente que no se marcaba

### En el inicio: las 10 que más vienen saliendo

- Arriba de los partidos, **las 10 líneas «más de» con cuota de 1,40 o más que más se vienen cumpliendo**, mirando los **últimos 10, 15 o 20 partidos** del jugador (tres botones; se recuerda el elegido). Cada fila: puesto, jugador, línea y mercado, cuota de Betano, cuántas se cumplieron («9 de 10», y más chico el acierto de las otras dos ventanas), la probabilidad del modelo con su semáforo y el botón para sumarla a la combinada; con lugar (escritorio) también el gráfico de los últimos 10 y la ventaja. Tocar la fila abre al jugador en esa línea. Un segundo control elige **Principales** (de arranque) o **Todos los mercados**.
- Reglas (iguales en la página y en la foto del historial, `docs/top.js`): solo partidos que no empezaron; **una línea por jugador** (la de mejor acierto; si no, 10 filas podían ser el mismo jugador en pts, PRA y PR); el jugador tiene que tener la ventana **completa** (10, 15 o 20 partidos jugados); a igual acierto gana la de **mayor probabilidad del modelo**; los mercados de un cuarto no entran, ni los jugadores descartados o dudosos (los «cuestionables» quedan, con su etiqueta). Por defecto **mercados principales** (puntos, rebotes, asistencias y sus combos); «Todos» suma triples, robos, tapones, etc.
- **Es un filtro, no una recomendación.** Reconstruido día por día con el historial (18 días, cuota ≥ 1,40):

| Las 10 del día según… | Se cumplieron | Cuota media | Hacía falta | ROI |
|---|---|---|---|---|
| Acierto en los últimos 10 | 62,2 % (180) | 1,51 | 66,2 % | −5,9 % |
| Acierto en los últimos 15 | 64,0 % (172) | 1,52 | 65,8 % | −3,6 % |
| Acierto en los últimos 20 | 62,9 % (167) | 1,52 | 65,8 % | −5,5 % |
| Probabilidad de la casa | 60,6 % (180) | | | |
| Probabilidad del modelo | 70,0 % (180) | 1,42 | 70,4 % | −0,8 % [−11,3; +9,5] |

  Las líneas que vienen 8 o 9 de 10 se cumplen casi exactamente lo que dice la cuota (55,1 % contra 55,5 %); las que vienen **10 de 10**, 54,1 % (37 líneas). La racha ya está en el precio. Lo que mejor ordenó fue la probabilidad del modelo; por eso desempata. Son 18 días: sirve para elegir, no para esperar ganancia.
- **Se mide solo.** La foto pre-partido guarda las tres listas (`top` en `historial/<fecha>.json`; se renueva en cada corrida completa **hasta que empieza el primer partido** y ahí queda fija, porque la primera foto del día sale cuando Betano todavía no publicó la mitad de los partidos) y `resultados.py` las califica: `calibracion.json` trae `top.ventanas.{l10,l15,l20}` con líneas, acierto, lo que esperaba la casa, cuota media y ROI. La nota al pie de la sección muestra ese récord en cuanto junta 30 líneas; hasta entonces muestra la reconstrucción de la tabla. «Cómo se calcula» tiene un apartado nuevo.

### El modelo, revisado otra vez con resultados reales

Con 23 días y 59.523 líneas (18 días de prueba, 49.986 líneas, *walk-forward* por día):

- **La calibración vigente sigue siendo la mejor de todo lo probado** y sigue empatando con la casa: Brier 0,2071 contra 0,2078 (−6,5e-4, intervalo por días [−12,0; −0,6], mejor 13 de 18 días). En la zona que se juega (cuota ≥ 1,40 y probabilidad de la casa ≥ 45 %, 24.367 líneas) la diferencia es −4,4e-4 [−10,4; +2,6]: no se distingue de cero.
- **Se probaron unas 25 variantes y ninguna mejoró** (diferencias de 1e-4 o menos, casi todas en contra): pesos separados para el acierto y la proyección, solo proyección, quiebre en los favoritos, términos por altura de la línea, interceptos por mercado, racha de 10 y de 20, tendencia de minutos, ventanas más cortas, menos regularización, dos regímenes según la probabilidad de la casa y confiar distinto cuando el modelo está por encima o por debajo de la casa. No se cambió ningún parámetro.
- **Sigue algo optimista arriba**: las líneas de cuota ≥ 1,40 y probabilidad ≥ 60 % prometían 63,0 % y se cumplieron 60,6 % (3.070 líneas; la casa esperaba 62,8 %). El ajuste de las sugeridas de la 0.15 ya lo corrige.
- Cuando el modelo está **por encima** de la casa se pierde menos (−6,5 % con 3 puntos o más a favor, 367 líneas) que cuando está por debajo (−15,3 %), pero nunca se gana.

### Corregido: la baja reciente no se marcaba antes del partido

La marca «Sin Apellido» y la tabla «Bajas recientes avisadas antes del partido» dependían del estado de lesión del tablero de LudoProps, pero **el tablero no trae filas de los jugadores que están descartados**: la lista de ausentes salía siempre vacía y `br` valía 0 en las ≈ 11.800 líneas de los 6 días guardados. Ahora los descartados se toman por nombre de las lesiones de ESPN (estado «Out») y del texto de ajuste de LudoProps («Sin X, …»), y se cruzan con el plantel de los box scores (que ahora toma equipo y nombre de la foto completa de cada día: con la liviana, 33 de 137 titulares quedaban sin identificar). Quien figura en el tablero sin estado de baja no cuenta como ausente. Con los datos del 28/12: 213 de 1.072 jugador-mercado marcados (compañeros de Stephen Curry y de Jonathan Kuminga, descartados ese día). La tabla honesta empieza a juntar días desde esta versión.

### Datos

- **`hoy.json`**: `h` y `n` de cada paso traen la ventana nueva `l15`.
- **`historial/<fecha>.json`**: `top` (`{l10, l15, l20}`, cada una una lista de `{id, gid, m, per, L, cu, p, pi, h, n}`); en cada línea principal `ap: [L, cuota más, cuota menos, p]` (**apertura**: la primera foto del día, para medir cuánto se mueve la línea hasta el partido) y `partidos: {gid: {sp, fav, tot}}` (spread, favorito y total pre-partido).
- **`calibracion.json`**: `top: {desde, ventanas: {l10|l15|l20: {dias, n, ganadas, anuladas, tasa, casa, p_media, cuota_media, roi}}}`.

### Lo que dejó la investigación

Se revisaron los modelos caseros publicados (X, GitHub, Reddit), las páginas conocidas (Props.cash, Outlier, PropsHawk, PropAnalytix, RotoWire, LudoProps) y lo publicado sobre mercados de apuestas:

- **Nadie que publique números con muestra grande le gana a su propia casa con datos públicos.** Lo que sobrevive fuera de muestra es comparar casas entre sí, apostar temprano (antes de que la línea se mueva) y evitar las líneas altas de la escalera. Los filtros por racha y la defensa por posición no muestran valor.
- **LudoProps dice lo mismo de su propio modelo**: en su página, «en las líneas de Betano el modelo todavía no le viene ganando a la casa: no cuenta como ventaja». En su tablero del 28/12, 10 puntos más de acierto en los últimos 10 partidos le suben la probabilidad apenas 1 punto.
- **Las combinadas son donde la casa más gana**: en Nueva Jersey se queda con 17 a 19 % en combinadas contra 3 a 5 % en simples (Whelan, 2026). Con patas de cuota 1,40 a 1,50 y el margen de Betano, 3 patas ya cargan unos 20 a 25 puntos de margen.
- **Las páginas de «hit rate»** (PropsHawk, PropAnalytix, Props.cash) no tienen modelo de probabilidad ni publican récord; trabajan con casas de EE. UU. (ninguna trae Stake ni Betano). PropAnalytix aclara que sus tarjetas son «filtros automáticos, no recomendaciones»: la sección nueva sigue ese criterio y además publica su récord.
- **Cuotas de bet365 ya vienen en los datos de LudoProps** y hoy no se usan: la cuota de la línea principal en el tablero (`b365`) y una escalera en las líneas redondas de la ficha (`b365.escalera`). En 28 líneas comparadas, bet365 pagó en mediana 6 % más que Betano.
- **Segunda referencia gratis y sin clave** (comprobado que responden; no se sumaron): Pinnacle (línea principal), Bovada (escaleras completas), ESPN `propBets` (DraftKings, el mismo servidor que ya se usa).
- **Stake**: no tiene API pública. Sus props los arma Swish Analytics; la línea principal coincide con la de Betano en 98 % de los casos pero el precio no (mediana 3,8 % de diferencia entre 1,40 y 2,00; Stake paga algo más entre 1,30 y 1,70 y bastante menos arriba de 2,50). Los proveedores que la traen son de pago (odds-api.io, SportsGameOdds). Los términos de Stake prohíben la captura automática, así que no se consulta desde el workflow.

- **Lesiones al instante (Underdog NBA en X)**: la cuenta ahora es `@UnderdogNBA`. Leerla completa y al segundo solo se puede con la API oficial de X, que es paga por uso (0,005 USD por posteo leído; estimado 9 a 30 USD por mes). Los espejos gratis (Nitter, RSSHub, Bluesky, Telegram) están caídos, bloqueados o incompletos. Lo que sí responde gratis y sin clave: el **reporte oficial de lesiones de la NBA** (un PDF nuevo cada 15 minutos; los posteos «listed out/questionable» de Underdog salen de ahí, segundos después), el JSON de **quintetos e inactivos** de NBA.com con id de jugador, y el feed de noticias de la app de Underdog (RotoWire, 5 a 10 minutos de atraso). Las lesiones de ESPN que usa hoy la app llegan 10 a 15 minutos después o más. No se sumó nada de esto en esta versión.

### Pruebas

`tests/top.test.js` (nuevo, 19 pruebas), 9 pruebas nuevas en `test_resultados.py`, `test_datos.py`, `test_calibracion.py` y `test_cumple.py`, y un paso nuevo en `tests/e2e.js`. Suites: 233 pruebas de Python y 172 de Node (3 salteadas: piden datos reales). El e2e completo con los datos del 28/12 (4 partidos): 83 pasos bien y 3 que fallan igual sin este cambio. La sección se revisó en Chromium a 320, 390 y 1360 px (teclado, lector de pantalla, sin desborde entre 320 y 1600 px).

## Novedades de la 0.15.0: bajas recientes, «qué se cumple más», líneas con barra y sugeridas más honestas

El objetivo no es ganarle a la casa (sigue sin haber ventaja medible), sino **elegir mejor**: ver qué tipo de líneas se cumplen más, dónde la casa se queda con menos margen y cuándo una baja abre una oportunidad. Todo sale de tu propio historial (35 días, 41.321 líneas principales calificadas) y se actualiza solo con cada corrida completa.

### Lo que dice el historial (al 21/12/2026)

| Situación (línea principal) | «Más de» se cumplió | ROI «más» | ROI «menos» |
|---|---|---|---|
| Todas | 48,3 % | −10,0 % | −5,3 % |
| Equipo completo (ninguna baja reciente) | 47,4 % | −11,6 % | −3,6 % |
| Falta un titular (baja reciente) | 49,8 % | −6,9 % | −7,9 % |
| Falta una figura (baja reciente, ≥ 18 pts) | 52,2 % | −2,2 % | −12,0 % |

- **Bajas**: es la señal más fuerte que hay en los datos. Ojo: «falta» se mira en el box score, así que incluye bajas anunciadas después de la foto de cuotas; la diferencia real para quien apuesta es menor. Por eso desde esta versión la foto del historial guarda el aviso que la app mostraba **antes** del partido (`br`), y la tabla «Bajas recientes avisadas antes del partido» va a dar la medida honesta cuando junte días.
- **Cuota**: cuanto más alta, más margen se queda la casa (1,30 a 1,39: −7,4 %; 1,40 a 2,49: entre −9 % y −11 %; 2,50 a 3,99: −16 %; 4,00 o más: −31 %). Subir líneas en la escalera para «mejorar la cuota» es lo que más cuesta.
- **«Menos de»** pierde la mitad que «más de» en la línea principal, salvo cuando falta un titular (ahí se da vuelta).
- **Nada da ganancia esperada positiva con confianza.** Las líneas de un mismo partido se mueven juntas: 2 o 3 puntos de diferencia con pocos días pueden ser azar.

### Pantallas

- **Página del jugador: «Líneas del partido» en un solo cuadro con barra.** Reemplaza a «Líneas cercanas» (una tarjeta por línea, mucho scroll) y a «Probar otra línea» (el campo para escribir una línea ya no está). Una **barra deslizable** (y botones − / +) recorre **todas las líneas desde 20 por debajo hasta 20 por encima de la línea principal de Betano**, tengan cuota o no. Para la línea de la barra se ve, de izquierda a derecha: el **acierto de la temporada, primero y más grande**, después L20, L10 y L5, la tira de los últimos 10 partidos, y (si Betano la publica) cuota, modelo, ventaja, semáforo y «Agregar a la combinada». En la barra, las líneas con cuota van pintadas con su semáforo. Elegir otra línea arriba mueve la barra; la barra recuerda dónde quedó al agregar una pata.
- **Partidos: «Titulares que son baja reciente»** (arriba de «Líneas que mejoran por las bajas»): por equipo, quién falta (minutos y puntos de promedio, si es figura, si es el primer o segundo partido sin él), el acierto real de esa situación en tu historial y un botón «Ver N compañeros» que abre las líneas de ese partido ya filtradas.
- **Líneas**: cada fila de un compañero lleva la marca **«Sin Apellido»** (verde si falta una figura) y en «Más filtros» está **«Solo compañeros de un titular que es baja reciente»**. Cuenta como filtro activo; «Limpiar filtros» lo apaga; «Mis filtros» no lo guarda.
- **Resultados: «Qué se cumple más»**, arriba de todo: tres conclusiones en una línea cada una y siete tablas (más o menos, cuando falta un titular, bajas avisadas antes del partido, tramo de cuota, altura de la línea respecto de la principal, mercado y probabilidad del modelo). Cada fila: líneas, cuánto se cumplió, cuánto esperaba la casa, ROI del «más» y, en la línea principal, ROI del «menos». Va resaltada la fila que menos perdió; con menos de 100 líneas dice «muestra chica».
- **Sugeridas más honestas**: cada tarjeta muestra la **probabilidad ajustada de la propuesta** por lo que de verdad se cumplieron las líneas que pueden entrar en una sugerida (cuota ≥ 1,40 y probabilidad ≥ 60 %: prometían 63,0 % y se cumplieron 61,9 %, 2.738 líneas). El ajuste solo baja, solo se aplica con 500 líneas o más y se recalcula en cada corrida. El récord separa los días **con probabilidades ya calibradas** (desde el 21/12) del total, que mezcla el modelo anterior: reconstruido con la calibración actual, el desvío de las patas elegidas es de 1 a 3 puntos, no los 17 del récord histórico (58,9 % real contra 76,4 % prometido). La Soñadora dice «muy improbable» (0 de 24).

### Datos

- **`scripts/cumple.py`** (nuevo, solo librería estándar): `Plantel` (minutos y puntos por jugador con los box scores guardados), `bloque()` (las tablas) y `ajuste_sugeridas()`.
  - **Titular** = ≥ 27 minutos de promedio en sus últimos 10 partidos jugados (mínimo 5). **Figura** = además ≥ 18 puntos. **Baja reciente** = no juega y su equipo jugó como mucho 1 partido sin él (una baja larga ya está en las cuotas y en los promedios).
- **`hoy.json`**: cada grupo de un compañero trae `br: {q: [{id, j, min, pts, perdidos, fig}]}` y cada partido `bajas_rec: {EQUIPO: [...]}` (las claves no están si no hay bajas). Lo calculan las corridas completas **y las livianas** (cada 30 min) con el estado de lesión de LudoProps + ESPN y `docs/data/resultados/`: una baja nueva aparece marcada en la corrida siguiente. Sin resultados guardados no marca nada.
- **`historial/<fecha>.json`**: cada línea principal guarda `br` (0 sin aviso, 1 titular, 2 figura).
- **`calibracion.json`**: bloques nuevos `cumple` (`{dias, desde, hasta, lineas, tablas: [{id, titulo, nota, filas: [{k, n, dias, chica, tasa, casa, roi, roi_menos}]}]}`), `sugeridas.ajuste` (`{n, prometido, real, delta, aplicado}`; `delta` en escala logit, nunca positivo) y `sugeridas.<nivel>.calibradas`.
- La investigación de otras páginas (Props.cash, Outlier, RotoWire, OddsShopper) y de lo publicado sobre props dejó tres ideas que **no** se hicieron en esta versión: mostrar el margen y el punto de equilibrio de cada línea, mostrar el «menos de» en la lista de Líneas y un panel «con/sin compañero» en la página del jugador. La defensa por posición no tiene ninguna prueba publicada de que prediga props. Comparar cuotas entre casas es lo que más baja el margen, pero Stake no tiene API.

### Pruebas

`tests/test_cumple.py` (18 pruebas), 4 pruebas nuevas en `tests/app.test.js` y los pasos de la barra en `tests/e2e.js` (móvil, 320 px, carga y falla de `tg.json`, escritorio). El e2e se corrió con los datos de ejemplo de 3 partidos hasta el límite de tiempo del entorno (unos 85 pasos): fallan 7 pasos, los mismos que fallan sin este cambio (están pensados para un `hoy.json` real de un día completo); el resto de los pasos de escritorio no se llegó a correr.

## Novedades de la 0.14.0: se priorizan las cuotas de 1,40 o más

Pedido: las cuotas de 1,28 a 1,35 son bajas; se buscan algo más altas. Betano sigue publicando desde 1,30 (la app no muestra las que pagan menos), pero ahora **lo que se prioriza arranca en 1,40**:

- **Líneas**: nuevo filtro **«Cuota mínima»** en «Más filtros» (1,30 · **1,40 de arranque** · 1,50 · 1,60 · 1,80 · 2,00). Con 1,30 se ven todas, como antes. Cuenta como filtro activo si no está en 1,40 y «Limpiar filtros» lo vuelve a 1,40. «Mis filtros» no lo guarda (no cambia el formato de lo ya guardado).
- **Recomendada, «Más segura» y «Mejor valor»** (script y navegador): salen de las líneas que pagan **≥ 1,40**; si el grupo no tiene ninguna (o ninguna verde/amarilla para la recomendada), se usa la regla de siempre con las de 1,30 a 1,39, así ningún jugador se queda sin línea marcada. Se publica `modelo.cuota_pref`.
- **Sugeridas** (Segura, Intermedia, Soñadora), **«Armá tu combinada»**, la **IA** (`buscar_lineas`, `armar_combinada`) y **«Líneas que mejoran por las bajas»**: solo patas de cuota **≥ 1,40** (la IA puede bajar hasta 1,30 si se lo pedís con `cuota_min`; las bajas siguen el filtro de Líneas). Con los datos del 21/12: las sugeridas siguen armándose, con cuotas totales más altas (Segura de 3 patas 2,71 → 3,07; Intermedia de 5 patas 5,20 → 6,66) y algo menos de probabilidad conjunta (Segura 46,2 % → 44,8 %; Intermedia de 5, 21,6 % → 19,0 %, sin contar correlación).
- La página del jugador y «Líneas cercanas» siguen mostrando todas las líneas desde 1,30.
- Sigue valiendo lo de la 0.13.0: una cuota más alta es una línea más exigente, no una línea con ventaja; el color indica solidez de la probabilidad, no «valor».

## Novedades de la 0.13.0: el modelo, revisado con resultados reales

**Conclusión honesta: el modelo sigue sin ventaja real sobre la casa.** Con 18 días hay unos 120 partidos independientes: ninguna mejora de Brier es estadísticamente significativa (haría falta del orden de 2.900 partidos para detectar −0,0005, y 14.000 a 46.000 apuestas independientes para un ROI de +2 %). Lo que sí se mide con claridad: la `p` cruda era peor que la casa (+0,0033 de Brier, IC por día [+0,0012; +0,0056]); casi toda la mejora de la calibración sale de corregir el sesgo de la propia casa (los «más de» de Betano aciertan 48,4 % contra 49,5 % que implica su cuota sin margen), no de información del modelo; ninguna estrategia plana gana plata (ROI de la línea principal: «más» −9,8 %, «menos» −5,4 %). Por eso **el color indica la solidez de la probabilidad, no «valor»**.

- **`scripts/backtest.py`** (stdlib, sin red, ~15 s): reconstruye la tabla de líneas calificadas con la misma lógica de calificación que la app (`resultados.calificar_entrada`), hace *walk-forward* por día (5 de entrenamiento, 13 de prueba) y mide Brier, log-loss, confiabilidad, hit-rate y ROI con intervalos por *bootstrap de días* y comparaciones pareadas. Uso: `python3 scripts/backtest.py [--json salida.json]`. Se probaron unas 14 hipótesis: los intervalos son exploratorios.
- **Aceptado**: (1) peso del acierto histórico `pe` de 0,55 a **0,30** (calibración por defecto a/b/c = −0,054 / 1,085 / 0,20); mejora chica pero consistente (10 de 13 días); (2) **back-to-back y 3-en-4 ya no restan minutos ni limitan el semáforo**; (3) **semáforo por la `p` calibrada**: verde si `p` ≥ 60 %, ≥ 24 min y sin estado de lesión; amarillo si `p` ≥ 55 %; rojo el resto o con alerta dura (lesión, «no sugerir», pocos minutos); siguen los topes a amarillo por blowout alto, modelo básico y sin cuota; las alertas de racha/promedios/historial se muestran pero no deciden el color (a igual `p` calibrada, el amarillo publicado acertaba 2,9 puntos menos que un rojo y el verde no acertaba más). El «menos» de la principal usa la misma regla.
- **Walk-forward, 13 días de prueba (34 mil líneas)**: Brier casa 0,2076; `p` cruda 0,2109; calibración anterior 0,2072; nueva 0,2071 (Δ vs casa −4,2e-4, IC por día [−10,6; +2,3]; mejor que la casa 9 de 13 días). La diferencia nueva vs anterior es mínima y no significativa (−0,4e-4).
- **Habrá más verdes** (unas 2,4 veces más líneas con `p` ≥ 60 %): el verde pasa a significar «alta probabilidad», no «selecto». Con la regla nueva: p ≥ 0,60 acierta 62,2 % (la casa 64,2 %), ROI plano −10,4 %.
- **Descartado** (todo con walk-forward): pesos o calibración por mercado, ensanchar la `sd`, distribución normal/binomial negativa/mezcla, overround por posición de la línea, encoger `mu` por mercado, variables extra (local, rival, descanso, tamaño de la escalera), calibración isotónica. La `sd` publicada está subestimada ~1,2× (la calibración lo absorbe; no se tocó para no mezclar regímenes en el historial).
- **Pendiente / sugerencias**: medir el efecto de bajas y alineaciones (no están en el historial); constantes de minutos por blowout (en el registro la pérdida real es 4,5 / 2,9 / 1,2 min; sin spread histórico no se pudo validar contra precio); mostrar la «ventaja» con su incertidumbre (±2–3 puntos) y ordenar por `p` calibrada; guardar una foto tardía de la cuota para medir CLV propio.

## Novedades de la 0.12.0: combinada desde una imagen, líneas cercanas, logos y `hoy.json` más liviano

- **Pasale a la IA una captura de tu combinada.** En el chat: botón de clip, Ctrl+V o arrastrar y soltar (PNG, JPG, WebP o GIF, hasta 10 MB). La imagen se reduce en tu navegador (máx. 1568 px), se envía a Anthropic con tu clave y **no se guarda** en la página ni en el historial del chat. La IA solo transcribe lo que ve (herramienta `proponer_patas_leidas`); la app resuelve cada pata contra los datos de hoy (jugador por nombre normalizado, mercado y **línea exacta de la escalera**; si no está, ofrece la más cercana con aviso) y te muestra una tarjeta de confirmación (✓ encontrada, ⚠ línea más cercana o jugador ambiguo, ✕ no se puede seguir: «menos de», jugador que no juega hoy, mercado raro). Los números (línea, cuota, probabilidad) son siempre los del sitio; la cuota de la imagen solo se muestra para comparar. Confirmás y se carga en Mi combinada (con Reemplazar/Sumar/Deshacer). *No está probado contra la API real (sin clave en el entorno de desarrollo); sí con la API simulada.*
- **Seguimiento en vivo de la combinada** (panel «En vivo», ESPN cada 45 s, sin gastar tokens de la IA): cada pata dice **Cumplida ✓** (ya superó la línea, aunque el partido siga), **No cumplida ✗** (el partido terminó sin llegar), **En juego** o **Anulada**, y la combinada entera **Va verde** (ninguna pata fallada y falta alguna), **Fallada** o **Cumplida**.
- *(Reemplazado en la 0.15 por «Líneas del partido» con barra.)* **Líneas cercanas en la página del jugador** (también si Betano publica una sola línea): 3 líneas por debajo y 3 por encima de la elegida, con la cuota de Betano si existe («Sin cuota» si no), cuántas veces superó cada una en L5 / L10 / L20 / temporada y una tira de sus últimos 10 partidos (✓ superó, ✗ no). Las líneas sin cuota son **solo historial**: no tienen probabilidad del modelo, ventaja ni semáforo y no se pueden agregar a la combinada. **«Probar otra línea»**: escribí cualquier línea (22,5 o 22.5) y ves al instante cuántas veces la superó.
- **Logos de equipos** junto al código (LAL, PHI…) en Partidos, el top 3 del día, Líneas, Mi combinada, Sugeridas, las combinadas de la IA y la página del jugador. Salen del CDN público de la NBA (`cdn.nba.com/logos/nba/<id>/global/D/logo.svg`, variante para fondo oscuro), igual que las fotos; no se guarda nada en el repo. Si un logo no carga, queda solo el código.
- **«Mis filtros» en Líneas**: dentro de «Más filtros», guardá la combinación actual (probabilidad mínima, semáforo, tipo y mercado, «Solo modelo completo», «Ocultar dudosos y bajas», columna de acierto y orden) con un nombre y volvé a aplicarla con un toque. Hasta 8; renombrables, borrables (con «Deshacer»). No se guardan el partido ni la búsqueda (cambian a diario). Viven en tu navegador (`nba_semaforo_filtros_v1`).
- **«Tus apuestas con este jugador»** en la página del jugador, armado con Mis apuestas: fecha, mercado y línea, cuota y resultado de cada pata, y un resumen (patas, acierto, «muestra chica» con menos de 10 resueltas). Coincide por id o por nombre normalizado.
- **`hoy.json` más liviano**: el registro de partidos de cada jugador (`tg`) salió de `hoy.json` y vive en un único `docs/data/tg.json` (cada grupo con registro lleva `htg: true`; `temp` ya no se publica: son las filas de la temporada). `hoy.json` pasa de ~329 KB a ~196 KB comprimido (−40 %) y el primer partido aparece ~24 % antes en 4G lento; `tg.json` (~97 KB comprimido) se baja una sola vez al abrir la página de un jugador (la primera apertura tarda ~0,7 s más en 4G lento) o cuando la IA pide la ficha de un jugador. La página pide `data/tg.json?h=<tg_hash>`: nunca usa un registro de otra corrida y el navegador lo conserva entre corridas livianas. La corrida liviana lee también el `tg.json` de su base; si falta, está roto o es de otra corrida completa, hace una corrida completa. Sanidad: no se publica si menos del 50 % de los grupos de pts/reb/ast/combos traen registro; `scripts/validar_datos.js` valida `tg.json`. `version.json` suma `tg_hash` y `tg_bytes`. Con un `hoy.json` anterior (con `tg` embebido) la página sigue andando. Para desarrollar sin red: copiar `hoy.ejemplo.json` y `tg.ejemplo.json` a `hoy.json` y `tg.json`; `python3 scripts/separar_tg.py ENTRADA.json docs/data` parte un `hoy.json` viejo.
- **La IA** (`detalle_jugador`) espera la carga del registro y suma `ultimos_partidos` (últimos 10).
- Archivos nuevos: `docs/filtros.js`. Clave nueva de `localStorage`: `nba_semaforo_filtros_v1`.

## Novedades de la 0.11.0: probabilidades calibradas, pantallas más claras y una sola tarjeta de combinada

### Datos y modelo
- **Probabilidades calibradas con tus propios resultados.** La `p` que se publica ya no es la mezcla cruda (55% acierto ponderado + 45% proyección) sino esa cifra calibrada: `logit(p) = a + b·logit(pi) + c·(logit(p_crudo) − logit(pi))`, con `pi` la probabilidad de Betano sin margen. Se contrae hacia la casa (el modelo agregaba poco) y se corrige el margen de las líneas altas.
  - Con los datos del 2 al 20/12 (41.066 líneas): Brier 0,2117 → 0,2082 (casa 0,2087); fuera de muestra, 0,2121 → 0,2090. Verde: esperado 67,5% vs real 61,6% pasó a 65,7% vs 64,0%.
  - **El ROI sigue en torno a −8%**: las probabilidades son honestas, pero el modelo no tiene ventaja real sobre Betano. Hay menos líneas verdes y amarillas, y la Segura de Sugeridas pide ≥ 68% (antes 72%).
  - Los parámetros viven en `docs/data/calibrador.json`; los reajusta `scripts/resultados.py` en cada corrida completa (mínimo 5.000 líneas; si no, valores por defecto de `scripts/calibrador.py`). `calibracion.json` suma el bloque `calibrador` con el antes/después.
- **Margen de la casa**: el overround de la línea principal (≈ 1,08) no es el de toda la escalera; crece con la altura de la línea (≈ 1,15 una línea arriba, ≈ 1,28 cuatro arriba). La calibración lo corrige; la fórmula de `pi` no cambió.
- **Lado «menos»**: su `p` es `1 − p` del «más» ya calibrada, y su color no puede ser más verde que esa `p`.
- **`hoy.json` siempre válido**: se escribe con `allow_nan=False`, se descartan filas/líneas/grupos con NaN, y antes de escribir `actualizar.py` corta con código 3 (sin tocar nada) si hay cuotas pero ningún grupo, si fallaron más del 30% de las fichas o si quedan menos del 50% de los grupos de la base del mismo día. El workflow valida además con `node scripts/validar_datos.js` antes de desplegar. Escritura atómica.
- **`version.json`** (≈ 150 B, junto a `hoy.json`): la página lo consulta cada 10 min para avisar «hay datos nuevos» sin bajar todo `hoy.json` (con fallback).
- **Historial liviano**: `historial/<fecha>.lite.json` (≈ 5 KB en vez de ≈ 1 MB) con lo que usa Resultados; la página cae al completo si falta.
- **Corrida liviana**: la edad de la base se mide por `completo_en` (máximo 6 h; antes 12 h sobre `generado_en`).
- **Workflow y CI**: `.github/workflows/ci.yml` corre Python y Node en cada PR (el e2e de Playwright sigue a mano). `actualizar.yml` ya no asume «legacy» si no puede consultar Pages: reintenta y falla con un mensaje claro; se puede fijar con la variable del repo `PAGES_MODO` (`workflow` o `legacy`). Las corridas completas y las livianas tienen concurrencia separada.
- **`hoy.json` fuera de git** (lo genera el workflow y va a Pages). Para trabajar en local: `python3 scripts/actualizar.py`, o copiar `docs/data/hoy.ejemplo.json` a `docs/data/hoy.json`.
- **Disparo externo para datos más frescos** (`scripts/DISPARO_EXTERNO.md`): el cron de GitHub corre ≈ 4,9 veces por día (mediana de antigüedad 3 h). La guía explica cómo llamar cada 15 min a `workflow_dispatch` con un token fine-grained. Requiere que el dueño cree el token y la cuenta; no está activado.

### Pantallas
- **Partidos**: franja resumen (partidos, líneas verdes, top 3 del día, acceso a la IA); cada tarjeta cuenta sus líneas verdes, explica el riesgo de paliza en simple y es clickeable entera. La explicación de las bajas quedó plegada.
- **Líneas**: ayuda plegada, partido y probabilidad dentro de «Más filtros», **una fila por jugador** con «+N líneas», y las filas «revisá» ya no encabezan el orden por ventaja. Filtro «Ocultar dudosos y bajas».
- **Guía de inicio** de 3 pasos (descartable) y **glosario** (semáforo, cuota, ventaja, paliza, Brier, ROI…) en «Cómo se calcula».
- **Navegación y encabezado**: «Más» agrupado (Herramientas, Lo mío, Ayuda); mini-barra móvil de 44 px con punto de frescura; en escritorio una sola barra fija y la columna «Mi combinada» se oculta mientras está vacía.

### Combinada y apuestas
- **Una sola tarjeta con barra por línea** en Armá tu combinada, Sugeridas, Mi combinada y la IA (`docs/tarjeta.js`). Si el jugador tiene una sola línea publicada dice «única línea publicada».
- **Veredicto honesto**: la combinada no es verde con ventaja > 50% ni con el mismo jugador en 3 patas o más; los avisos graves salen primero.
- **Acierto real** junto al semáforo y en cada sugerida («Segura: 5 de 25 (20%)»); con muestra chica solo dice «muestra chica».
- Mi combinada deja fijos arriba cuota, probabilidad, ventaja y semáforo. Al cargar una sugerida o de la IA con patas armadas pregunta Reemplazar / Sumar / Cancelar, con «Deshacer». Aviso al agregar una pata (respeta «reducir movimiento»).
- **Un único «Registrar apuesta»**, sin cuadros del navegador; registrar dos veces lo mismo no duplica. Tu combinada del día anterior queda en «Combinadas guardadas» («sin registrar») y las apuestas abiertas se siguen en vivo pasada la medianoche ET.
- **Estados unificados** en español (Cuestionable, Dudoso, Probable, Día a día, Baja, «Sin lesión reportada») en filas, ticket, jugador e IA.

### Visual y accesibilidad
- Semáforo con glifos (✓ ! ✕): ya no depende solo del color. Verde sólido solo para la acción principal; cuota y probabilidad de cada pata con el color de su semáforo. Tokens de altura/radio/tamaño; insignias ≥ 11 px.
- Estados vacíos con acción (Reintentar, Limpiar filtros, Ir a Líneas, Ver sugeridas), esqueletos de carga, Resultados con titular y miles en es-AR, Sugeridas con las «no se pudo armar» al final, panel de clave de la IA compacto.
- Accesibilidad: enlace «Saltar al contenido», `h1`, `scroll-padding` para las barras fijas, contraste forzado, objetivos de 44 px en pantallas táctiles, barras del gráfico del jugador con teclado, avisos acotados para lectores de pantalla en la barra de la IA, `lang="en"` en términos en inglés.

### Rendimiento
- El salto de diseño al cargar (CLS) bajó de ~0,14–0,27 a ~0,01. El pedido de `hoy.json` arranca antes que el CSS y las fuentes; Sugeridas se calcula con el navegador libre; al cambiar L5/L10/L20 solo se repinta esa columna. Fuentes: 3 archivos en vez de 5 (el peso 600 se ve como 700) y `preconnect` a `cdn.nba.com`.
- No hecho (requiere decisión): miniaturas propias de fotos, minificado/bundle, service worker/offline, CDN.

### Claves de `localStorage` (por navegador, todo queda en el dispositivo)
`nba_semaforo_ticket_v2` (combinada en armado), `nba_semaforo_guardadas_v2` (guardadas), `nba_semaforo_nombres_v1`, `nba_semaforo_acierto_v1` (ventana de acierto), `nba_semaforo_apuestas_v1` (Mis apuestas), `nba_semaforo_casa_v1`, `nba_semaforo_guia_v1` (guía de inicio descartada) y `nba_semaforo_ia_v1` (clave y modelo de la IA).

### Pruebas
`python3 -m unittest discover -s tests` y `SKIP_DATOS_REALES=1 node --test tests/*.test.js`; el e2e (`tests/e2e.js`, Playwright) se corre a mano.

## Novedades de la 0.10.0: estado de los jugadores cruzado con ESPN

- **Dos fuentes para saber si juega.** El estado (`est`) sigue viniendo de LudoProps (reporte oficial de la NBA: Probable, Cuestionable, Dudoso, Baja, con su hora en `reporte_lesiones`). Ahora cada corrida, completa o liviana, pide además `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries` (**una sola consulta** a un host que el script ya usaba, sin leer HTML) y lo cruza por equipo y nombre (sin tildes, puntos ni Jr./III):
  - Si ESPN dice **Baja** y LudoProps no la tiene, el jugador pasa a **Baja**: la fila queda roja (como siempre con una baja) y no entra en combinadas ni sugeridas.
  - Si ESPN dice **día a día (GTD)** y LudoProps no tiene ningún estado, pasa a **Día a día**.
  - **Nunca se baja la gravedad** de lo que ya había: un «Cuestionable» o «Dudoso» de LudoProps no se pisa con un «día a día» de ESPN, y una baja de LudoProps no se toca.
  - ESPN no distingue Probable, Cuestionable y Dudoso (todo es «GTD»): por eso LudoProps sigue siendo la fuente principal.
  - Se ignoran las anotaciones de ESPN de más de 7 días y los nombres repetidos entre jugadores (no se adivina). Si ESPN no responde, la corrida sigue solo con LudoProps y deja un aviso.
- En `hoy.json`: cada grupo cuyo estado cambió ESPN trae `est_f: "ESPN"` (si no cambió nada, la clave no está) y la raíz trae `lesiones_espn: {hora, filas_cambiadas}`. La tarjeta de la IA lo indica en la ayuda del estado y la IA recibe `estado_fuente`.
- Una corrida liviana pasa de 17 a 18 consultas.
- Prueba real del 21/12: LudoProps tenía a Terrence Shannon Jr. «Cuestionable» y ESPN ya lo daba de baja; con el cruce pasa a Baja (21 filas, 4 con línea). Para el resto, LudoProps ya estaba al día: el cruce es una red de seguridad, no cambia todo.

## Novedades de la 0.9.0: la IA, más simple y con barras para mover las líneas

- **Combinada con una barra por pata.** Lo que arma la IA ya no es una tarjeta fija: cada pata trae una barra (y botones − / +) que recorre la escalera de líneas de ese jugador. Al subir la línea sube la cuota y baja la probabilidad; al bajarla, al revés. La **cuota total** y la **probabilidad conjunta** (con la correlación entre patas del mismo partido o jugador) se recalculan al instante, con la propuesta original al lado y un botón «Volver a la propuesta». También se puede quitar una pata y «Cargar en mi combinada» carga lo que quedó en pantalla. La pista de la barra se pinta con el semáforo de cada línea.
- **Estado del jugador en cada pata**: *Cuestionable*, *Dudoso*, *Probable*, *Día a día*, *Baja* o *Sin reporte* (no figura en ningún reporte de lesiones: se lo da por sano). Sale del campo `est` de `hoy.json` (LudoProps + ESPN). Si alguna pata figura cuestionable, dudosa o baja, la tarjeta lo avisa. La IA también recibe la instrucción de nombrar el estado junto a cada jugador.
- **Chat más simple**: una sola columna, mensajes tuyos en burbuja y respuestas como texto, sugerencias solo al empezar, botón redondo de enviar y la clave/modelo plegados en una barra chica.
- **Arreglo del error en la segunda pregunta.** Cada pregunta ya respondida se guarda solo como texto (tu pregunta y la respuesta final, más una nota con la combinada mostrada): no se reenvían las consultas a herramientas, que pesaban decenas de miles de caracteres y podían pasar el límite por minuto de la API o chocar con bloques que la API no acepta de vuelta. Si la API responde 429 (límite) o 529 (saturada), la página espera lo que ella indica y reintenta sola hasta 2 veces, avisándote; y los errores muestran el detalle que devuelve la API.

## Novedades de la 0.8.0: IA, líneas por las bajas y datos frescos

- **Preguntale a la IA** (`#/asistente`, tarjeta arriba de Partidos y en «Más»). Un chat para consultar los datos del día («¿qué líneas de rebotes tienen más ventaja?», «¿cómo viene OKC?») y para pedir combinadas («armame una de cuota 4 con 3 patas, solo verdes»).
  - **Cómo funciona**: la página es estática (GitHub Pages), así que **no hay servidor ni clave compartida**. El navegador llama directo a la API de Claude (`api.anthropic.com`, con el encabezado `anthropic-dangerous-direct-browser-access`) con **tu propia clave**, que se pega una vez y se guarda **solo en tu navegador** (`localStorage`, o solo en la pestaña si desmarcás «Recordar»). Nunca pasa por la página ni por otro servidor. Cada pregunta la paga tu cuenta de Anthropic: creá una clave con límite de gasto. Modelos a elegir: Opus 5.5 (por defecto), Sonnet 5.5 o Haiku 5.5.
  - **La IA no inventa números**: tiene siete herramientas que leen `hoy.json` y usan el mismo optimizador de las sugeridas: `partidos_del_dia`, `buscar_lineas`, `detalle_jugador`, `bajas_y_beneficiados`, `armar_combinada`, `evaluar_combinada` y `combinadas_sugeridas_del_dia`. La cuota total y la probabilidad conjunta (con correlación) las calcula el código, no el modelo. Cada combinada que arma o evalúa aparece como una tarjeta con el botón «Cargar en mi combinada» (la IA no toca tu combinada por su cuenta: cargar es siempre un toque tuyo).
  - **Seguridad**: lo que escribe la IA se escapa antes de mostrarse (no se ejecuta HTML), los textos que devuelven las herramientas se tratan como datos y no hay forma de que la IA mande algo fuera de `api.anthropic.com`. Código: `docs/asistente.js` (herramientas puras, probadas con `node --test tests/asistente.test.js` y una API simulada; interfaz aparte).
- **Líneas que mejoran por las bajas** (pantalla principal, arriba de los partidos). Cuando falta un compañero (por ejemplo, no juega la figura), sube la proyección de otros. LudoProps ya calcula ese cambio por jugador y mercado; ahora `actualizar.py` lo publica como `bj` en cada grupo (`{v, min, sin, t}`: cambio de la proyección en la unidad del mercado, cambio de minutos, ausentes y tipo de ajuste real/mezcla/estimado). La sección muestra, para cada jugador, su mercado principal (puntos, rebotes, asistencias o combos) con **más subida respecto de la línea** (≥ 4 %), con su línea de «mejor valor» (o la recomendada) si es verde o amarilla, de ≥ 55 % y con cuota ≥ 1,30, sin jugadores dudosos ni partidos empezados; se ordenan por subida y luego por ventaja. La probabilidad del modelo **ya incluye** ese ajuste (viene en la proyección): la sección solo lo hace visible. Importante: LudoProps no publica estadísticas de los ausentes, así que «bajas importantes» se mide por cuánto mueven a los demás, no por el promedio de quien falta.
- **Datos frescos**: si la página queda abierta, cada 10 minutos (y al volver a la pestaña) mira si el servidor ya tiene una corrida más nueva y avisa con un botón «Recargar la página». El aviso de datos viejos (más de 2 h) ahora dice cuánto tienen en realidad.

### Cada cuánto se actualiza de verdad (revisado el 18/12/2026)

La promesa es «cada 30 minutos», pero lo publicado se atrasó 3 a 4 horas. Hay dos causas, ninguna en el código de la página:

1. **Pages sigue en «Deploy from a branch» (`legacy`)**: en ese modo las corridas livianas **no publican** (ver «Publicación y cambio de Pages»), así que el sitio solo se renueva con las completas, que son cada 3 h. **Solución: pasar Pages a «GitHub Actions»** (Settings → Pages → Build and deployment → Source) y lanzar una corrida completa (pasos en «Cambiar a GitHub Actions»). El workflow detecta el modo solo; no hace falta tocarlo.
2. **Los `schedule` de GitHub se saltean corridas** (best effort): el 18/12 hubo huecos de 3 a 4 horas sin ninguna corrida (la completa de las 15:15 UTC no corrió). Con Pages por «GitHub Actions» cada corrida liviana que sí llegue publica, pero el hueco sigue. Si hace falta más regularidad: un disparador externo gratuito (por ejemplo cron-job.org) que llame cada 30 minutos a `POST /repos/<usuario>/Nba/actions/workflows/actualizar.yml/dispatches` con `{"ref":"main","inputs":{"modo":"liviano"}}` y un token con permiso de Actions (el workflow ya acepta `workflow_dispatch`). Ojo con la carga sobre LudoProps: solo disparar livianas.

## Novedades de la 0.7.0: la página, al estilo props.cash

- **Tema oscuro** (fondo casi negro, verde para lo que suma, rojo para lo que no llega, ámbar para el amarillo del semáforo) con números grandes en Barlow Condensed; sin red se usan las fuentes del sistema.
- **Lista de Líneas** (`#/lineas`): una fila por jugador y mercado con **Jugador** (foto, equipo, rival, la línea «Más de X», la píldora «Betano 1,85» y las insignias **Más segura** / **Mejor valor**), **Últimos 10** (barras verdes si superó la línea y rojas si no, línea punteada; los de la temporada pasada, apagados), **acierto** de la ventana elegida en la cabecera «L10 ▾» (L5, L10, L20, Temp o Últ. 50, con «x/n» debajo; se recuerda en el navegador), **Modelo** (probabilidad, con el color del semáforo) y **Ventaja**. Se ordena por Ventaja (por defecto), Modelo, Acierto, Cuota o Minutos, desde el selector o tocando los encabezados «Modelo» y «Vent.». Tocar la fila (o el nombre) abre la página del jugador; «+» la suma a la combinada.
- **Ventaja** = Modelo − probabilidad de Betano sin margen, en puntos («+5,5» = el modelo la ve 5,5 puntos más probable que la casa). En la página del jugador también se ve el **valor esperado** (Modelo × cuota − 1).
- **Honestidad de la lista:**
  - La lista arranca en el chip **Principales** (puntos, rebotes, asistencias y combos P+R+A, P+R, P+A, R+A). Son los mercados que más se apuestan y los únicos con registro de toda la temporada y los últimos 50 partidos (`tg`). «Todos», cada mercado por separado y «Otros» siguen a un toque.
  - Los demás mercados (triples, libres, tiros, faltas, robos, tapas, pérdidas…) solo traen sus últimos ~20 partidos: sus tasas y su ventaja son más ruidosas y se marcan **«Historial corto»** (con la explicación para el lector de pantalla y al pasar el mouse). Ordenando por ventaja, sin este filtro, arriba quedaban faltas y libres con +20 puntos.
  - Una ventaja de **más de 15 puntos** lleva **«revisá»** en ámbar (y en la página del jugador, el aviso completo): casi siempre es ruido de pocos partidos, una lesión o una cuota mal cargada.
- **Página del jugador** (`#/jugador/<id>?m=<mercado>&L=<línea>`; la dirección se puede compartir y «Volver» regresa a la lista con su scroll):
  - **Cabecera**: foto (o iniciales si no carga), nombre, equipo con récord, posición, próximo partido con hora, spread, riesgo de paliza, lesión, back-to-back / 3 en 4, rol y minutos proyectados.
  - **Pestañas de mercado**: puntos, rebotes, asistencias y combos primero; después el resto.
  - **Líneas de Betano** como píldoras («+21,5 · 1,90») con el color del semáforo arriba y las marcas **Betano** (la principal), **Más segura**, **Mejor valor** y **Recomendada**. Elegir otra línea recolorea el gráfico y las tasas sin recargar.
  - **Partido a partido**: barras de cada partido con su valor, verdes si superó la línea elegida y rojas si no, la línea punteada, rival y fecha abajo (se muestran salteados cuando no entran), y los partidos de la temporada pasada rayados y apagados. Ventanas L5, L10, L20, **Temporada** (solo los de esta temporada) y **Últ. 50**. En el celular el gráfico se desliza de costado dentro de su recuadro y arranca mostrando lo más reciente. Tocar una barra muestra el partido (minutos, margen, back-to-back).
  - **Acierto de la línea**: L5, L10, L20, Temp y Últ. 50 con «x/n».
  - **Acierto vs. cuota**: Betano sin margen, acierto ponderado, proyección y Modelo, en barras con la marca de Betano, más la ventaja y el valor esperado explicados en castellano («por cada $100 a 1,90, el modelo espera recuperar $…»).
  - **Todas las líneas**: tabla con cuota, L5, L10, L20, Temp, Modelo y Ventaja, y «+» para sumar cada una (opcional: el «menos de» de la principal).
  - **Contexto**: promedio, mediana, máximo y los splits (local, visitante, paliza, parejo, back-to-back, minutos normales) de la **Temporada** o de los **Últimos 50**, con las situaciones de hoy resaltadas.
  - **Alertas y lesiones** del jugador y del partido.
  - Mercados sin registro (`tg`): el gráfico muestra los últimos 10 sin fecha ni rival, las tasas salen de lo que publica el script y la página lo avisa («Historial corto»).
- **Rendimiento** (390×844, CPU 4× más lenta, servidor local): primeras filas de Líneas ≈ 0,74 s desde la navegación (el JSON de 3,8 MB llega a los ≈ 0,2 s), abrir un jugador ≈ 0,14 s y cambiar de mercado ≈ 0,05 s. Solo se pinta la sección visible, las filas fuera de pantalla no se dibujan (`content-visibility`) y la lista se pagina de a 30.

## Novedades en datos y modelo de la 0.7.0

- **Probabilidad por tasas de acierto, como props.cash.** Cada línea de la escalera mezcla lo que hizo el jugador en sus últimos 50 partidos (ponderados por antigüedad y temporada, con la cuota de Betano como punto de partida) con la proyección de siempre (minutos, blowout, back-to-back, compañeros ausentes). Ver «Cómo funciona el semáforo».
- **Registro de hasta 50 partidos** (`tg`) en cada grupo de puntos, rebotes, asistencias, PRA, PR, PA y RA: esta temporada y la anterior, solo temporada regular, con fecha, rival, minutos, local, margen, back-to-back y temporada. Sale de las mismas consultas de siempre (la ficha ahora se pide con `rango=50` en vez de `rango=temp`), y de la ficha de puntos salen también los registros de PRA, PR, PA y RA sin consultas extra.
- **Tasas de acierto por ventana** en cada línea: últimos 5, 10 y 20, esta temporada y los 50 partidos (`h`), con la cantidad de partidos de cada ventana (`n`).
- **Mejores líneas** por jugador y mercado (`mejor`): la más segura, la de más valor esperado y la recomendada.
- **Ventaja y valor esperado** por línea: `edge` = probabilidad − probabilidad de Betano sin margen; `ev` = probabilidad × cuota − 1.

## Novedades de la 0.6.1

- **Cuota mínima 1,30 en todos lados.** No se muestran líneas que paguen menos de 1,30: el script ya no las guarda (`CUOTA_MIN` en `scripts/actualizar.py`) y la página también las saca al cargar un `hoy.json` viejo (y recalcula la línea recomendada de cada jugador). Las combinadas sugeridas (Segura, Intermedia y Soñadora) y «Armá tu combinada» usan patas de al menos 1,30.
- **Menos ruido en los números.** Ya no se muestra la cuota que haría el modelo (1 / probabilidad) en las filas, la escalera, las sugeridas, el armador ni la combinada: se comparan probabilidad, cuota de Betano y acierto.
- **Filas como LudoProps**, también en el celular: una sola fila con **Jugador** (foto, nombre, equipo y posición, la línea, la píldora «Betano 1,83» y minutos con rol), **Últimos 10** (barras verdes si superó la línea y rojas si no, con la línea punteada; los partidos de la temporada pasada van más apagados), **Modelo** (la probabilidad, con el color del semáforo) y el **acierto** de la línea. La cabecera «Últ. 10 ▾» cambia esa columna entre los últimos 10 y la temporada (se recuerda en el navegador). Tocar la fila (o «N líneas ▾») abre la escalera; «+ Agregar» queda abajo del gráfico y las etiquetas, chicas, abajo de todo.
- **Fotos de los jugadores** desde el CDN público de la NBA (`cdn.nba.com/headshots`; los ids de jugador son los de la NBA), con carga diferida. Si una foto no carga se ven las iniciales en un círculo.

## Novedades de la 0.6

- **Resultados y calibración** (`#/resultados`, en «Más»): cuánto acertó cada color del semáforo frente a lo que prometía, un gráfico de calibración por tramo de probabilidad (los tramos con menos de 30 casos se marcan como poco confiables), Brier del modelo contra la casa, ROI de la escalera a cuota de Betano y el récord de las combinadas sugeridas. Elegí un día para ver sus sugeridas pata por pata (✓, ✗, anulada o pendiente, con lo que hizo cada jugador) y las líneas verdes con su resultado. Con pocos días corregidos la página lo dice: todavía no hay conclusiones.
- **Mis apuestas** (`#/apuestas`): en la combinada, «Registrar apuesta» guarda la casa (Betano, Stake u otra), el monto y la cuota real (se escribe con coma, «1,85»). La sección corrige cada apuesta y cada pata con los box scores (ganada, perdida, anulada o pendiente), resume apostado, cobrado, neto, ROI y aciertos, también por casa, y permite marcar una apuesta a mano o borrarla. Las apuestas viven en el navegador: **Exportar / Importar** las pasa a otro dispositivo como archivo JSON.
- **Combinada en vivo**: si una pata de tu combinada (o de una apuesta de hoy) está en un partido en juego, arriba de la combinada aparece el panel «En vivo» con lo que lleva cada jugador frente a su línea («lleva 7 · le faltan 4»), minutos, faltas, marcador y reloj; ✓ cuando pasa la línea y ✗ si el partido termina sin pasarla. Usa el resumen público de ESPN: una consulta por partido en juego cada 45 segundos, solo mientras la combinada está a la vista (botón «Actualizar» para pedirlo ya).
- **Armá tu combinada** (arriba de las sugeridas): elegí cuota objetivo, cantidad de patas, probabilidad mínima por pata, colores, máximo de patas por partido y mercados, y el optimizador de las sugeridas arma la de mayor probabilidad que llega a esa cuota. «Otra opción» busca otra con jugadores distintos; si no se puede, explica por qué y qué aflojar.
- **Contexto** en la escalera de puntos, rebotes y asistencias: cómo le fue al jugador en la temporada con la línea que estás mirando como local, visitante, en palizas, en partidos parejos, en back-to-back y con sus minutos normales (partidos, promedio y % que la superó). Las situaciones de hoy van resaltadas y las muestras de menos de 5 partidos, atenuadas. Es contexto, no una predicción.
- **Cinco pestañas**: la nueva **Más** reúne Resultados, Mis apuestas y Cómo se calcula.

## Qué trae

- **Cinco secciones**: **Partidos** (inicio), **Líneas**, **Sugeridas**, **Seguimiento** y **Más**. En el celular se cambian con la barra de pestañas de abajo; en escritorio van arriba. Cada sección tiene su dirección (`#/partidos`, `#/lineas?partido=…`, `#/jugador/<id>?m=…&L=…`, `#/sugeridas`, `#/seguimiento`, `#/mas`, `#/resultados`, `#/metodo`), así que el botón «Atrás» y los marcadores funcionan, y cada sección conserva su scroll.
- **Las 10 que más vienen saliendo** (inicio), con una pestaña por mercado, y la **tarjeta del jugador** al tocar una fila (0.20).
- **Partidos del día**: spread, total, moneyline, probabilidad de blowout (medidor con zonas fijas), back-to-back / 3 en 4 y lesiones. «Ver líneas ›» abre las líneas de ese partido. Los partidos que ya empezaron dicen **En juego** o **Final**: sus líneas no entran en las sugeridas.
- **Líneas con cuota de Betano de 1,30 o más (Líneas arranca filtrando a 1,40 desde la 0.14)**, en una tabla tipo LudoProps: foto y jugador con la cuota de Betano, gráfico de los últimos 10 con la línea punteada, tasa de acierto (L5, L10, L20, temporada o últimos 50, a elección), probabilidad del modelo y ventaja. Según el día son entre ≈850 y ≈2.400 jugador-mercado (depende de cuántos partidos hay y de cuántos mercados publica Betano: el 2/12/2026, con 11 partidos y 19 mercados, fueron 2.358 con ≈4.400 líneas). Para cada jugador se muestra la **línea más alta que cumple la probabilidad mínima** que elijas (55 % a 90 %, o la recomendada por el semáforo) y, en la página del jugador, **todas las líneas de Betano** (+4,5, +5,5…) con cuota, probabilidad, tasas de acierto, ventaja y semáforo.
- **Solo «más de» por defecto.** Los «menos» se pueden ver, solo para la línea principal, en la tabla «Todas las líneas» de la página del jugador («Ver «menos de»» o «Más filtros»).
- **Semáforo** 🟢🟡🔴 por línea, con filtros por partido, tipo de mercado (principales —el de arranque—, todos, puntos, rebotes, asistencias, combos, otros), probabilidad mínima, semáforo y búsqueda (sin importar tildes); mercado exacto, orden, «solo modelo completo» y «menos» están en «Más filtros». El % de probabilidad lleva el color del semáforo de su línea, y el color también se anuncia como texto para lectores de pantalla.
- **Armá tu combinada** (arriba de las sugeridas): elegís cuota, patas, probabilidad mínima, colores, mercados y máximo por partido, y el optimizador arma la de mayor probabilidad que llega a esa cuota. «Ver otra opción» busca otra con jugadores distintos.
- **Combinadas sugeridas del día** (solo «más de», con cuota de al menos 1,40 en cada pata (0.14; antes 1,30) y modelo completo): 🟢 **Segura** (3 y 4 patas, cuota ≥ 1,99; solo líneas verdes de ≥ 72 %, una pata por partido), 🟡 **Intermedia** (4 y 5 patas, cuota ≥ 5; verdes y amarillas de ≥ 60 %) y 🟣 **Soñadora** (7 patas, cuota ≥ 20; de ≥ 50 %). Cada una muestra sus patas, la cuota y la probabilidad («1 de N»). Se resuelven como una mochila: maximizar la probabilidad conjunta sujeta a la cuota mínima (relajación de Lagrange + mejora local, `docs/sugeridas.js`).

## Fuentes de datos

| Dato | Fuente | Clave |
|---|---|---|
| Líneas, promedios, minutos, lesiones y cuotas de Betano | [LudoProps](https://ludoprops.com) | no |
| Spread, total, moneyline, calendario (back-to-back), lesiones por partido | ESPN (`site.api.espn.com`, DraftKings) | no |
| Reporte oficial de lesiones (un PDF cada 15 minutos) | NBA (`ak-static.cms.nba.com/referee/injury/Injury-Report_<fecha>_<hora>.pdf`) | no |
| Quintetos previstos y confirmados, e inactivos | NBA (`stats.nba.com/js/data/leaders/00_daily_lineups_<fecha>.json`) | no |
| Cuotas de bet365 (solo para comparar con Betano) | [LudoProps](https://ludoprops.com), en el mismo tablero y las mismas fichas: ninguna consulta extra | no |

La escalera de cuotas de Betano se baja para **puntos, rebotes y asistencias** (≈ 1 consulta por jugador y mercado, unas 330 a 420 por corrida, 3 a 5 minutos). La misma consulta (`ficha?…&rango=50`) trae los últimos 50 partidos del jugador con puntos, rebotes y asistencias de cada uno, así que el registro de partidos y los de los combos no suman consultas. En los demás mercados se muestra solo la línea principal. Para bajar más mercados: `--mercados pts,reb,ast,pra,pr,pa,ra` (o `todos`).

### Por qué hay jugadores o líneas sin cuota de Betano

- **Mercados que Betano no ofrece** (o no siempre): primer cuarto, rebotes ofensivos y defensivos y, algunos días, tiros, pérdidas, faltas y dobles. Sin cuota no se muestran.
- **Jugadores con pocos minutos:** Betano publica props sobre todo para titulares y rotación fija (≈ 28 min de promedio). Los que no tienen cuota juegan ≈ 21 min. En puntos hay 118 de 153 jugadores con cuota.
- **Líneas muy bajas:** Betano publica unas 6 líneas por jugador alrededor de la principal. Una línea muy segura (por ejemplo +2,5 rebotes cuando el promedio es 6) suele no estar porque pagaría menos de ~1,15, y las que Betano publica por debajo de **1,30** no se muestran (no aportan a una combinada).

**Stake** no tiene API pública y sus términos prohíben la captura automática; los proveedores que la ofrecen son de pago (ver «Lo que dejó la investigación» en la 0.16.0). Por eso la cuota de Stake se escribe a mano en cada pata de la combinada, o se carga con la foto del cupón desde la IA.

## Uso

```bash
python3 scripts/resultados.py          # califica los días anteriores y recalcula docs/data/calibracion.json
python3 scripts/actualizar.py          # corrida COMPLETA: baja los datos de hoy (≈3 min) y escribe docs/data/hoy.json
python3 scripts/actualizar.py --liviano   # corrida LIVIANA (≈17 consultas, segundos): refresca lo que cambia rápido; ver más abajo
node scripts/foto_sugeridas.js         # guarda las combinadas sugeridas y el top 10 pre-partido en el historial del día
python3 -m http.server -d docs 8000    # abrir http://localhost:8000
```

Para probar cambios del modelo sin cargar a LudoProps (es un servidor gratuito de un amigo) ni a ESPN, usá una **copia local** de las respuestas (apagada por defecto; el workflow no la usa y la carpeta nunca se sube):

- `python3 scripts/actualizar.py --cache /tmp/cache_ludo --salida /tmp/salida` (o `NBA_CACHE=/tmp/cache_ludo`): lo que ya está en la carpeta se lee de ahí y lo que falta se consulta y se guarda. La segunda corrida no hace ninguna consulta.
- `--guardar-crudo DIR` consulta todo y lo guarda; `--repetir DIR` recalcula desde esa copia sin red, con la fecha y la hora de la corrida original (falla si falta una respuesta).

Los tres modos usan la misma carpeta (un archivo `<sha1 de la URL>.json` por respuesta) y al final la corrida dice cuántas consultas reales hizo. Ojo: con la copia, el tablero y las cuotas son los de cuando se guardaron; usar `--salida` fuera de `docs/data` para no publicar datos viejos.

Solo usa la librería estándar de Python 3.9+. No hay dependencias que instalar.

El workflow `.github/workflows/actualizar.yml` regenera los datos cada 30 minutos (dos velocidades, ver abajo) y los publica. Para ver la página en línea, activá GitHub Pages (con la carpeta `/docs` de la rama principal, o con «GitHub Actions», que es lo recomendado: ver «Publicación y cambio de Pages»).

### Actualización de datos: tres velocidades

Desde la 0.17.0 hay una tercera velocidad, **Lesiones** (minutos 16 y 46, `16,46 * * * *`, y a mano con `modo = lesiones`): corre `scripts/lesiones.py`, que lee el reporte oficial de lesiones de la NBA y los quintetos (2 archivos de nba.com), escribe `docs/data/lesiones.json` y vuelve a publicar el sitio tal como estaba (baja `version.json`, `hoy.json` y `tg.json` del sitio publicado y los sube de nuevo sin tocarlos). **No hace ninguna consulta a LudoProps ni a ESPN**, no corre el modelo y no toca git. La liviana y la completa también corren `lesiones.py` antes de `actualizar.py`, así que el reporte, que la NBA publica cada 15 minutos, se lee en los minutos 0, 15/16, 30 y 46.

- **No pisa datos más nuevos**: antes de publicar vuelve a leer `version.json`; si cambió (otra corrida publicó mientras tanto) o si hay una corrida completa en curso, no publica nada. Si el sitio no se pudo bajar completo, tampoco, y la corrida no se marca como fallida (en 15 minutos hay otra).
- **Si la NBA no responde**, queda el `lesiones.json` anterior con el error anotado en `fuentes`; la página avisa cuando el reporte tiene más de 45 minutos y `actualizar.py` no usa uno de más de 3 horas.
- **Concurrencia**: va en el grupo de las livianas (las dos publican el sitio) pero no cancela a la que está corriendo: espera.
- **Cada cuánto corre de verdad**: los `schedule` de GitHub son *best effort*. Medido el 29/12/2026 sobre las últimas 100 corridas, este workflow corrió ≈ 7 veces por día (mediana de 2 h 35 min entre corridas, máximo de 9 h 40 min). Para tener las lesiones cada 15 minutos de verdad hay que activar el disparador externo gratuito con `modo = lesiones` (pasos en `scripts/DISPARO_EXTERNO.md`): es el único disparo que no le suma carga a LudoProps.

Lo que sigue describe las otras dos velocidades.

Los datos se refrescan **cada 30 minutos**, pero no todo cuesta lo mismo. La mayor parte de las consultas (≈ 410 de ≈ 430) son las fichas de LudoProps, una por jugador y mercado, que traen la escalera de cuotas de Betano y los últimos 50 partidos. Eso cambia poco en media hora, así que se baja cada 3 horas.

| | **Liviana** (`--liviano`) | **Completa** |
|---|---|---|
| Cuándo | cada 30 min (`0,30 * * * *`) | cada 3 h (minuto 15: 00:15, 03:15, … 21:15 UTC) y a mano |
| Baja | versión y tablero de LudoProps (líneas principales y cuotas de Betano de la línea principal, promedios, minutos y estado de lesión de cada jugador) y, de ESPN, spread, total, moneyline, lesiones, últimos 5 y estado de los partidos | todo lo de la liviana + la ficha de cada jugador y mercado (escalera de Betano y últimos 50 partidos) |
| Consultas | ≈ 17 (con 11 partidos; con 7 fueron 13) | ≈ 430 |
| Recalcula | todas las probabilidades y semáforos con los datos frescos | ídem |
| Historial (`historial/`) | **no lo toca** | lo escribe (solo partidos que no empezaron) |
| `resultados.py`, `foto_sugeridas.js` | no | sí |

**Cómo arma los grupos la liviana.** Toma como *base* el `hoy.json` publicado (`--base`, por defecto `https://fedesierra-ux.github.io/Nba/data/hoy.json`; una ruta local también sirve, para probar: `--base docs/data/hoy.json`) y, para cada jugador, mercado y período que están en la base, reconstruye la entrada de la escalera con sus `pasos` (`{línea: cuota}`) y reutiliza su `tg` y `temp`. Con eso corre la misma `construir_grupo` que una completa, así que el resultado tiene la misma estructura (sin cambios en el tablero ni en ESPN, es idéntico: hay una prueba que lo verifica). Reglas:

- **La línea principal y su cuota son siempre las de ahora**: la cuota fresca del tablero pisa a la de la escalera en esa misma línea.
- **Las demás líneas de la escalera conservan la cuota de la última corrida completa**, aunque ya no sea la línea principal (si la principal se movió, la línea vieja queda como un paso más de la escalera). Se prefirió no inventar cuotas ni descartar líneas; el encabezado de la página lo dice: «actualizado hace 5 min · escaleras de hace 2 h». Una cuota de una línea secundaria puede tener hasta ≈ 3 h; verificala en Betano antes de apostar.
- **Jugador-mercado que aparece después de la última completa** (no está en la base): solo su línea principal, sin escalera ni registro de partidos (como cuando una ficha falla). La próxima completa lo completa. La corrida lo informa por consola.
- El resto (lesiones, estado, spread, blowout, back-to-back, probabilidades y colores) se recalcula con los datos de ahora.

**Cuándo la liviana cae a una corrida completa** (lo avisa en `avisos` de `hoy.json`, que la página muestra, y por consola; no pierde datos, solo hace más consultas):

- la base no se puede leer (sin red, 404, JSON roto o que no es un `hoy.json`);
- la base es de otra `fecha` que la del tablero (típico: el primer rato después de medianoche en Nueva York);
- la base tiene más de 12 h (`generado_en`);
- la base no tiene jugadores y hoy hay líneas.

Los dos campos nuevos de `hoy.json` son `modo` (`"completo"` o `"liviano"`) y `completo_en` (hora UTC de la última corrida completa; en una liviana se copia de la base, y si la base no lo trae, vale su `generado_en`). La página agrega «· escaleras de hace Y» al encabezado cuando el modo es liviano (o cuando `completo_en` difiere de `generado_en` en más de 5 minutos) y avisa si los datos tienen más de **2 horas** (antes 6): con corridas cada 30 minutos, es señal de que la actualización está fallando.

**Carga sobre LudoProps** (un servidor gratuito de un amigo; es lo que hay que cuidar):

| | Consultas por día |
|---|---|
| 48 livianas × ≈ 17 | ≈ 820 (de ellas, solo 2 por corrida son a LudoProps; el resto es ESPN) |
| 8 completas × ≈ 430 | ≈ 3.440 |
| **Total** | **≈ 4.300** (a LudoProps, ≈ 3.400) |
| Si todas las corridas fueran completas: 48 × ≈ 430 | ≈ 20.600 |

Es decir, ≈ 4,8 veces menos que correr todo cada 30 minutos: el equivalente a ≈ 10 corridas completas por día (antes eran 3 o 4). Las lesiones nuevas (por ejemplo, las del reporte oficial de las 17:00 ET) las toma la siguiente liviana, porque el estado de cada jugador viene en el tablero.

**Programación de GitHub.** Los `schedule` de GitHub Actions son *best effort*: una corrida puede demorarse (más en horas pico, sobre todo en el minuto 0) o saltearse. Además, GitHub guarda como máximo una corrida en espera por grupo de concurrencia; si hay una completa corriendo (≈ 5 min), las livianas que lleguen se pisan entre sí. Una completa también podría ser pisada por una liviana si quedara en espera; la siguiente completa, 3 h después, lo corrige. La página avisa si pasan más de 2 horas sin datos nuevos. Si hace falta una completa ya: Actions → «Actualizar datos NBA» → «Run workflow» → `modo = completo`.

### Publicación y cambio de Pages

El workflow detecta solo cómo está configurado Pages (`gh api repos/<repo>/pages --jq .build_type`, con el permiso `pages: read`; si no puede consultarlo, asume el modo de siempre). También se puede forzar con la variable de repositorio `PAGES_MODO` = `workflow` o `legacy`.

| Pages → Source | Qué hace cada corrida |
|---|---|
| **Deploy from a branch** (`legacy`, la configuración de antes) | **Completa**: sube todo `docs/data` a la rama, como siempre. **Liviana**: genera y corre las pruebas, pero no publica (avisa con una nota), así el repositorio no crece mientras no se cambie Pages. El sitio se actualiza cada 3 h. |
| **GitHub Actions** (`workflow`) | **Todas**: suben `docs/` como artefacto de Pages (con el `hoy.json` recién generado, que no está en git) y lo despliegan (`actions/deploy-pages`, entorno `github-pages`). **Completa**: además sube a git, solo si cambiaron, `docs/data/historial/`, `docs/data/resultados/` y `docs/data/calibracion.json` (≈ 14 MB por día de `hoy.json` que ya no entran al historial de git). |

**Cambiar a «GitHub Actions» (una sola vez):**

1. En un commit, sumá este cambio (que ya ignora `docs/data/hoy.json` en `.gitignore`) y sacá `hoy.json` de git: `git rm --cached docs/data/hoy.json` (conserva tu copia local para `tests/e2e.js` y para desarrollar). Hacelo justo antes de cambiar Pages (paso 2). Si entre medio corre una completa en modo legacy, vuelve a subir `hoy.json` con `git add -f`; no pasa nada, pero tendrás que sacarlo de nuevo con `git rm --cached` (con Pages por workflow el archivo que haya en git queda como está y no se vuelve a actualizar).
2. Settings → Pages → Build and deployment → **Source: GitHub Actions**.
3. Actions → «Actualizar datos NBA» → «Run workflow» → **`modo = completo`**. La primera publicación tiene que ser una completa: una liviana usa como base el `hoy.json` desplegado, y mientras no haya un despliegue no tiene de dónde sacar las escaleras. (Si se te pasa y corre una liviana sin base, el workflow no se rompe: `actualizar.py` cae solo a una completa, avisa en `avisos` y esa corrida despliega el sitio.)
4. Desde ahí, cada 30 minutos se despliega el sitio y cada 3 h se guardan historial, resultados y calibración en git.

Para volver atrás, Source → «Deploy from a branch» y `git add -f docs/data/hoy.json` en el próximo commit (o esperá la próxima completa: sube `hoy.json` solo, con `git add -f`).

**Si la base no está disponible** (sitio caído, recién cambiado, sin red del runner): la liviana hace una corrida completa y lo avisa; el costo es ≈ 430 consultas ese rato. Si la base falla seguido, mirá que el sitio responda (`curl -I https://<usuario>.github.io/<repo>/data/hoy.json`) y el último despliegue en Actions. Ojo: con la base rota, cada liviana se convierte en una completa (≈ 430 consultas a las 48 corridas diarias serían ≈ 20.000 al día), así que conviene resolverlo rápido.

### Archivos de datos (`docs/data/`)

| Archivo | Qué guarda |
|---|---|
| `hoy.json` | Partidos (`partidos[]`, con `espn`: id del partido en ESPN) y jugador-mercado (`grupos[]`) con su escalera de líneas (`pasos[]`, solo cuotas ≥ 1,30) y su registro de partidos (`tg`). Detalle abajo. Con Pages por workflow **no está en git** (está en `.gitignore`): lo genera cada corrida y se despliega directo; para desarrollar, `python3 scripts/actualizar.py`. |
| `historial/<fecha>.json` | Foto pre-partido del día (solo partidos que no empezaron; las corridas tardías no pisan lo anterior): `lineas` (línea principal, con `p` del modelo y `pk` de la casa sin margen), `escalera` (todas las líneas `{id, gid, m, per, L, cu, p, pi, pe, pp, c}`; `pi`, `pe` y `pp` desde la 0.7, para poder calibrar la mezcla) `sugeridas` (las combinadas del día, la primera foto pre-partido gana) y, desde la 0.16, `top` (las 10 que más vienen saliendo por ventana; fijo desde que empieza el primer partido), `ap` en cada línea (apertura) y `partidos` (spread y total). |
| `resultados/<fecha>.json` | Box score de los días terminados: `partidos` (estado y marcador) y `jugadores` (minutos y estadísticas; 0 minutos = no jugó). `completo` es falso hasta que terminan todos los partidos; se reintenta (últimos 7 días). |
| `lesiones.json` | Reporte oficial de lesiones de la NBA y quintetos, leídos por `scripts/lesiones.py`: `reporte` (`fecha`, `hora` del este, `url`, `publicado`), `jugadores[]` (`j`, `k` nombre normalizado, `id` NBA o null, `eq`, `dia` del partido, `partido`, `hora`, `est` Out / Doubtful / Questionable / Probable / Available, `motivo`, `gl` = 1 si está en la G League, `desde` y `antes`, y si se lo pudo identificar `min`, `pts`, `tit`, `fig`, `perdidos`), `sin_enviar[]` (equipos que todavía no mandaron su reporte), `quintetos` (por equipo: `est` Expected / Confirmed, `tit[]`, `inact[]`), `cambios[]` (las novedades de las últimas 36 h, hasta 150: cambio de estado con `de`, `a`, `primera`, o quinteto confirmado; `t` es la hora del reporte y `visto` cuándo lo detectó el script) y `fuentes` (`ok` o el error de cada fuente). No está en git (`.gitignore`): se despliega directo, como `hoy.json`. Si falta, la página funciona igual, sin la sección de lesiones. |
| `seguimiento.json` | Desde la 0.18: las apuestas ficticias de cada día y cómo les fue, en tres tableros (`simples`, `dobles`, `sonadora`) con banco de 100 unidades. Lo escribe `scripts/seguimiento.py` en cada corrida con las fotos que traen `seg` y los resultados; no usa la red y **no está en git**. Arriba `desde`, `banco_inicial`, `regla`, `muestra_min`; `tableros.<tablero>` = apuestas, ganadas, perdidas, anuladas, pendientes, apostado, neto, rendimiento, error, acierto, cuota media, equilibrio, banco, peor caída y desgloses; `dias[]` (del más viejo al más nuevo) con cada apuesta, su stake, resultado, valor real y neto. |
| `calibracion.json` | Acierto esperado vs. observado por color y por tramo de probabilidad (líneas principales y escalera), Brier del modelo vs. la casa, ROI de apuesta plana por color, récord de las combinadas sugeridas por nivel y, desde la 0.16, récord del top 10 por ventana (`top`). |

#### `hoy.json` en detalle

- Arriba: `fecha`, `generado_en`, `modo` (`"completo"` | `"liviano"`), `completo_en` (hora UTC de la última corrida completa: de ahí vienen las escaleras y los registros), `ludo_version`, `reporte_lesiones`, `avisos`, `modelo` (parámetros, incluido `acierto`: vida media, peso de la temporada pasada, `k_prior`, mezcla, techo y cuota mínima), `temporada` (`{"actual": "2026-27", "inicio": "2026-10-01", "anterior_desde": "2025-10-01"}`), `partidos` y `grupos`.
- **Grupo** (`grupos[]`, uno por jugador y mercado con cuota de Betano; ordenados por color de la línea recomendada y, dentro del color, por partido y jugador): `id` (id NBA, sirve para la foto), `j`, `eq`, `riv`, `loc`, `gid`, `pos`, `m`, `mn`, `per`, `L` (línea principal), `mu` (proyección), `pt` y `p10` (promedios de temporada y últimos 10), `n` (partidos jugados esta temporada según el tablero), `ult` (últimos 10 valores, del mismo registro que las tasas; en triples, `fch` trae `[fecha, rival, local]` de cada uno), `min`, `rol`, `est`, `cruce`, `dvp` (0.20: puesto de la defensa del rival en ese mercado, de 1, la que más permite, a 30), `mod`, `fl`, `rec` (línea recomendada), `mejor`, `pasos`, `menos` (la línea principal «menos de», si Betano la ofrece) y, en puntos, rebotes, asistencias, PRA, PR, PA y RA sin período, `tg` y `temp`. Desde la 0.8, `bj` (solo si hay ausentes que muevan al jugador): `{v, min, sin, t}` = cambio de la proyección en la unidad del mercado, cambio de minutos, compañeros ausentes y tipo de ajuste de LudoProps (`real`, `mezcla` o `estimado`).
  - `tg`: un partido por fila, del más viejo al más nuevo, hasta 50: `[valor, minutos, local (1/0), margen, b2b (1/0), "AAAA-MM-DD", rival, temporada (1 esta / 0 la anterior)]`. Las cinco primeras columnas son las de siempre (la página las usa para el panel «Contexto»). `margen` = puntos del equipo − puntos del rival; `b2b` = 1 si el jugador jugó el día anterior. En los combos `valor` es la suma (PRA = pts + reb + ast, PR = pts + reb, PA = pts + ast, RA = reb + ast) y el resto de las columnas es igual que en puntos.
    - Solo **temporada regular**: los partidos de pretemporada, play-in, playoffs y la final de la NBA Cup se descartan (`tipo` de la ficha distinto de «Regular Season»; sin `tipo`, por el prefijo del id de partido). Como la ficha `rango=50` trae los últimos 50 partidos de cualquier tipo, después de sacar los playoffs pueden quedar menos de 50.
    - Solo esta temporada (desde el 1 de octubre de su primer año) y la anterior; las más viejas no entran.
    - Solo partidos jugados: los de 0 minutos (o sin minutos) no entran, ni en `tg` ni en las tasas.
    - Ya avanzada la temporada (más de 50 partidos), «esta temporada» en las tasas son los partidos de esta temporada que están entre esos 50.
  - `temp`: los valores de esta temporada (las filas de `tg` con temporada = 1). Se mantiene porque la página lo muestra.
  - `mejor` = `{"segura": línea de mayor probabilidad con cuota ≥ 1,40 (o ≥ 1,30 si ninguna llega), "valor": línea de mayor valor esperado entre las de probabilidad ≥ 55 % y valor esperado positivo (o null), "rec": la recomendada}`.
- **bet365** (desde la 0.17): cada paso lleva `b3`, la cuota de bet365 para esa misma línea, solo cuando LudoProps la trae (el día de la prueba, 222 de 1.861 pasos: casi siempre la línea principal), y el grupo lleva `b3u`, el enlace a esa apuesta en bet365 (solo si empieza con `https://www.bet365.`). No entran al modelo ni a ningún filtro: son para comparar. La foto del historial guarda `b3` en `escalera`. `est_f` puede valer `"ESPN"` o `"NBA"` (el reporte oficial subió la gravedad del estado), y arriba `lesiones_nba` = `{jugadores, filas_cambiadas}` dice cuánto aportó el reporte oficial en esa corrida.
- **Paso** (`pasos[]`, solo cuotas ≥ 1,30, de la línea más baja a la más alta): `L`, `cu` (cuota de Betano), `p` (probabilidad final), `c` (semáforo), `ju` (1/p), `r10` y `rt` (acierto en los últimos 10 y en la temporada; `rt` es null con menos de 6 partidos en la temporada), `pi` (probabilidad de Betano sin margen), `pe` (acierto ponderado con la cuota como punto de partida), `pp` (proyección), `edge` (p − pi), `ev` (p × cu − 1), `h` (acierto por ventana: `l5`, `l10`, `l15` (0.16), `l20`, `t`, `u50`; null si no hay partidos), `n` (partidos de cada ventana, mismas claves) y `fl` (avisos de esa línea, si hay).
- Sin registro de la ficha (mercados sin escalera, o si la ficha falló), las tasas salen de los últimos 20 valores del tablero (`ult20`); `h.t` se conoce solo si esos 20 cubren toda la temporada (si no, en la línea principal se usa el acierto de temporada del tablero).
- **Claves que no se publican** (nadie las lee en `hoy.json`; `aj` es el texto del ajuste por ausentes, que se publica estructurado en `bj`): `aj`, `min_ult`, `sd`, `cu_mas` y `cu_menos` (las cuotas están en `pasos` y en `menos`); y en cada paso `pm` y `pk` pasaron a llamarse `pp` y `pi`. La foto del historial conserva `sd`, `cu_mas`, `cu_menos` y `pk`.
- Tamaño: con `tg` en cada grupo, un día de 11 partidos pesa unos 3,8 MB (≈ 0,5 MB comprimido con gzip, que es lo que viaja: GitHub Pages lo sirve comprimido).

**Cómo se califica** (todas las líneas son «más de»): gana si el valor supera la línea (con líneas x,5 no hay empate; con una línea entera el empate se anula). Si el jugador no jugó (0 minutos o no figura en el box score), la pata se **anula**, no se pierde. Combos: PRA = puntos + rebotes + asistencias; PR, PA y RA igual. Una **combinada** pierde si pierde una pata; una pata anulada cuenta como ganada a cuota 1,00 (se paga con las demás, como hacen las casas) y si se anulan todas se devuelve la apuesta. Las patas de partidos suspendidos o sin terminar y las de un período (1er cuarto) no se califican. El ROI es de apuesta plana (1 unidad por línea) a la cuota de Betano; las anuladas no cuentan.

`resultados.py` hace 1 consulta a LudoProps por día (`dia`) y 1 por partido con líneas (`box`), espaciadas, solo para días sin resultados completos.

### Pruebas

```bash
python3 -m unittest discover -s tests
node --test tests/*.test.js
```

Prueba de punta a punta de la página (Playwright + Chromium, en 390×844 y 1360×900; no consulta nada externo: calibración, historial, resultados salen de `tests/fixtures/`, y las fotos del CDN de la NBA se responden con un PNG de prueba o con 404 para probar las iniciales):

```bash
python3 -m http.server 8776 -d docs &
PORT=8776 NODE_PATH=$(npm root -g) node tests/e2e.js     # SHOTS=carpeta guarda capturas de cada sección
```

La prueba de punta a punta lee `docs/data/hoy.json`: si ya no está en git, generalo antes (`python3 scripts/actualizar.py`, o bajá el publicado: `curl -o docs/data/hoy.json https://fedesierra-ux.github.io/Nba/data/hoy.json`). Las pruebas de `node --test` del workflow usan `SKIP_DATOS_REALES=1` y no lo necesitan.

### Datos del navegador (`localStorage`)

| Clave | Qué guarda |
|---|---|
| `nba_semaforo_nombres_v1` | Nombres de jugadores por id: el historial y los resultados solo guardan ids, y no todos los jugadores juegan hoy. |
| `nba_semaforo_acierto_v1` | La ventana de la columna de acierto de Líneas: `"l5"`, `"l10"`, `"l20"`, `"t"` (temporada) o `"u50"` (los `"r10"` / `"rt"` de la 0.6 se leen como `"l10"` / `"t"`). |
| `nba_semaforo_avisos_v1` | Avisos de lesiones del navegador: si están activados y cuál fue la última novedad avisada. |
| `nba_semaforo_les_visto_v1` | Hasta qué novedad de «Lesiones al minuto» ya viste (para el punto de «hay novedades» en la pestaña Partidos). |
| `nba_semaforo_seg_v1` | El tablero elegido en Seguimiento: `"simples"`, `"dobles"` o `"sonadora"`. |
| `nba_semaforo_top_v1` | Lo elegido en «Las 10 que más vienen saliendo»: `{ventana: "l10" \| "l15" \| "l20", pestana: "pts" \| "reb" \| "ast" \| "fg3m" \| "todos"}`. |

La página ya no usa `nba_semaforo_ticket_v2`, `nba_semaforo_guardadas_v2`, `nba_semaforo_apuestas_v1` ni `nba_semaforo_casa_v1` (combinadas y apuestas de versiones anteriores): no las borra. `nba_semaforo_ia_v1` (la clave de la IA) sí se borra al abrir.

## Cómo funciona el semáforo

1. **Proyección** (`pp`): promedio de la estimación del sitio (proyección con minutos y rol) y una propia (proyección ± variabilidad de los últimos 10 partidos; binomial negativa para cifras bajas).
2. **Ajustes de contexto** sobre los minutos proyectados:
   - *Blowout*: spread → probabilidad de que el margen final supere 14,5 puntos (margen ~ Normal(spread, 12)). Se resta la parte por encima de la probabilidad típica (27 %), porque los promedios de temporada ya incluyen paliza.
   - *Back-to-back*: **ya no resta minutos** (0.13): en los resultados reales, quien jugó en back-to-back rindió igual o mejor que la proyección, y las patas de quien descansa se anulan. Se sigue mostrando como dato.
3. **Escalera**: la proyección de cada línea de Betano usa la misma distribución que la línea principal, desplazada con su corrección.
4. **Tasas de acierto (como props.cash)**: para cada línea L se mira en cuántos de sus partidos el jugador hizo **más de L**, en los últimos 5, 10 y 20, en la temporada y en los 50 del registro (`h`). Los partidos de 0 minutos no cuentan.
5. **Acierto ponderado con la cuota como punto de partida** (`pe`): no todos los partidos pesan igual. Un partido pesa 0,5^(antigüedad / 15): el último pesa 1, el de hace 15 partidos la mitad y el de hace 30 un cuarto. Los de la temporada pasada pesan además 0,6. La probabilidad de Betano sin margen (`pi` = (1 / cuota) / sobreprecio de la línea principal; 1,05 si falta la cuota del «menos») entra como 6 partidos «virtuales»: `pe = (Σ peso × acierto + 6 × pi) / (Σ peso + 6)`. Con pocos partidos manda la casa; con muchos, el historial. Si Betano publica una escalera desordenada (una línea más alta que paga menos), `pi` se recorta al de la línea anterior para que la probabilidad nunca suba al subir la línea.
6. **Probabilidad final**: `p_crudo = 0,30 × pe + 0,70 × pp` (0.13; antes 0,55/0,45: en el backtest la proyección aportó más que el acierto histórico), con techo de 96 %, y luego calibrada con los resultados propios (ver «Novedades de la 0.11.0» y «de la 0.13.0»). Así la probabilidad combina lo que hizo el jugador, lo que espera la casa y el contexto de hoy (paliza, back-to-back, compañeros ausentes), que el historial no ve. `edge` = p − pi (cuánto ve el modelo por encima de la casa) y `ev` = p × cuota − 1 (ganancia esperada por unidad apostada).
7. **Mejores líneas** (`mejor`): la **segura** es la de mayor probabilidad entre las que pagan al menos 1,40 (0.14; si ninguna llega, entre las de 1,30 o más); la de **valor**, la de mayor `ev` entre las de probabilidad ≥ 55 % y `ev` positivo (puede no haber); la **recomendada** es la más alta de mejor color.
8. **Colores** (para cada línea de la escalera; 0.13): el color indica la **solidez de la probabilidad calibrada**, no «valor».
   - 🟢 `p` ≥ 60 %, al menos 24 minutos proyectados y sin estado de lesión.
   - 🟡 `p` ≥ 55 %.
   - 🔴 el resto; automático con una alerta dura (estado de lesión, «no sugerir» del sitio o pocos minutos).
   - Topes a amarillo: riesgo de blowout alto, modelo básico (historial corto) y línea sin cuota. Ninguna línea supera 96 %.
   - Las alertas de racha, promedios o historial en contra se muestran como texto pero no cambian el color.
9. **Combinadas**: la probabilidad conjunta usa una cópula gaussiana. Como partidos distintos son independientes, se calcula por partido: dos patas del mismo partido con la normal bivariada exacta (algoritmo de Genz) y tres o más con Monte Carlo de semilla fija (`docs/correlacion.js`). Patas del mismo jugador se correlacionan según las estadísticas que comparten; las del mismo partido, levemente; entre partidos distintos se asumen independientes.

## Límites

- **La calibración recién empieza.** No hay cuotas históricas públicas: cada corrida guarda una foto pre-partido en `docs/data/historial/` y `scripts/resultados.py` la contrasta con los box scores en `docs/data/calibracion.json` (se ve en «Resultados y calibración»). Con pocos días la muestra es chica.
- Muestra chica: estamos al comienzo de la temporada.
- El defensa-por-posición se muestra solo como contexto; hay poca evidencia de que prediga.
- Las lesiones cambian hasta minutos antes del partido.
- Las fotos se piden al CDN de la NBA desde el navegador de quien abre la página; si lo bloquea o cambia, se ven las iniciales.
- Los datos dependen de LudoProps y de endpoints no oficiales de ESPN, que pueden cambiar sin aviso. Los pedidos son pocos y espaciados (≈ 25 por corrida).
- Es análisis estadístico, no una garantía ni consejo financiero.
