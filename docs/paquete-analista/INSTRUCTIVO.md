# Gobierno Corporativo RJB — Instructivo de archivos mensuales

Para: analista financiero y contadores de las empresas del Grupo RJB.
De: Brian Ciprian (desarrollo). Versión: diciembre de 2026.

Este paquete trae las plantillas de los archivos que cada empresa sube cada mes y las reglas que
el sistema aplica al recibirlos. Las plantillas están en la carpeta `plantillas/` junto a este
documento.

## 1. Qué archivos se suben y cuándo

| Archivo | Plantilla | Periodicidad | Fecha límite | Estado |
|---|---|---|---|---|
| Informe mensual de gestión (formato INFORMES MULTI) | `INFORME_MENSUAL - INFORMES MULTI - plantilla.xlsx` | Mensual, obligatorio | Día 10 del mes siguiente | Se lee y valida automáticamente |
| Pagos por proveedor con NIT | `PAGOS_PROVEEDOR - PROVEEDORES - plantilla.xlsx` | Mensual, opcional | Día 10 del mes siguiente | Se lee y valida automáticamente |
| Cartera por edades y liquidez mínima | `PROPUESTA - cartera por edades y liquidez minima.xlsx` | Mensual | Por definir | **Propuesta**: se confirma con el analista antes de programar la lectura |
| Estados financieros anuales | — | Anual | 28 de enero | Fuera del alcance del demo |

Un archivo por empresa y por mes. La empresa **se elige en el portal al subir**, así que el
archivo no necesita columna "Empresa". El archivo trae todos los meses del año acumulados (enero
hasta el mes de corte): el sistema toma como "último mes" la última columna con algún valor.

## 2. Cómo se sube

1. Entrar a la plataforma con el usuario y contraseña que entrega el administrador (rol **contador**
   para subir; **gerente** o **founder** para ver tableros y chat).
2. Menú **Cargas** → elegir **empresa**, **tipo de archivo**, **periodo** (mes de corte) y
   **carácter** (preliminar o definitivo).
3. Adjuntar el `.xlsx` (máximo 20 MB) y pulsar **Subir archivo**. El archivo va directo al
   almacenamiento cifrado; la revisión tarda menos de un minuto.
4. El resultado aparece en pantalla y en el historial: **aceptado** (con cuántos valores se
   registraron y los KPI calculados) o **rechazado** con el motivo exacto y cómo corregirlo.
5. Para corregir, se sube de nuevo: queda como versión nueva y la anterior deja de ser la vigente.
   Nada se borra.

No hay aprobación manual: pasa lo que cumple las reglas de la sección 4. El Founder ve en cada
dato si la carga es preliminar o definitiva.

## 3. Estructura de cada archivo

### 3.1 INFORME MENSUAL (INFORMES MULTI)

Tres hojas, con estos nombres exactos: **TD**, **cartera** y **TD ING RET**.

**Hoja TD.** Cuatro bloques, cada uno con su título solo en la columna A, en mayúsculas:
`INGRESOS`, `COSTOS Y GASTOS`, `RECAUDO` y `PAGOS`. Debajo de cada título va una tabla:

| Etiqueta (columna A) | ene | feb | mar | … | dic | Total general |
|---|---|---|---|---|---|---|
| EPS, categoría o medio de pago | valor | valor | | | | suma |
| … | | | | | | |
| Total general | suma | suma | | | | |

- El bloque `RECAUDO` lleva **dos tablas** seguidas (recaudo por entidad y recaudo por medio de
  pago) y, después de ellas, una fila cuya columna A dice `TOTAL RECAUDO` con la suma de ambas por
  mes. El sistema la compara contra la suma de las tablas.
- Los meses se reconocen por el encabezado (`ene`, `feb`, … o `ENERO`, `FEBRERO`, …), no por
  posición: se pueden insertar filas o columnas nuevas sin romper la lectura.
- Celdas vacías significan "sin dato". **No escribir ceros** para rellenar.

**Hoja cartera.** Encabezado `NIT | ENTIDAD | ENERO | FEBRERO | … | DICIEMBRE`, una fila por
entidad con el saldo de cartera al cierre de cada mes y una fila final `Total general`. El NIT
solo con dígitos (sin puntos ni dígito de verificación): con él se cruzan las EPS entre empresas.

**Hoja TD ING RET.** Movimientos de personal por cargo. Fila de meses (`enero`, `Total enero`,
`febrero`, …), debajo la fila `CARGO | ingreso | retiro | …` y luego una fila por cargo con el
número de personas que ingresaron y se retiraron en cada mes. Termina con `Total general`.

### 3.2 PAGOS POR PROVEEDOR (PROVEEDORES)

Una hoja con el encabezado en la fila 3:

| NIT | PROVEEDORES | CARTERA | CONCEPTO | ene-26 | feb-26 | … | dic-26 |
|---|---|---|---|---|---|---|---|
| 900111222 | Proveedor 1 | 60 | Insumos | valor | valor | | |

- Las columnas de mes son **fechas** (primer día del mes), no texto. Deben venir al menos
  **6 meses anteriores** al mes de corte: la alerta de proveedores compara el mes contra el promedio
  de los 6 meses previos (umbral ±20 %, "Superior" o "Inferior").
- `CARTERA` son los días de cartera del proveedor; `CONCEPTO`, el tipo de compra. Las filas sin NIT
  (arriendo, nómina) se aceptan como categorías. La fila `TOTAL` marca el final de la tabla.
- Fila 2: fecha de corte del archivo.

### 3.3 Propuesta: cartera por edades y liquidez mínima

Estos dos datos los pide el informe de Junta y hoy el INFORMES MULTI no los trae. La plantilla
`PROPUESTA - …` tiene dos hojas para acordar el formato:

- **CARTERA POR EDADES**: `NIT | ENTIDAD | SIN VENCER | 1 - 29 | 30 - 60 | 61 - 90 | 91 - 180 |
  181 - 360 | MAYOR DE 360 | TOTAL` (las mismas edades del archivo "Cuentas x Cobrar" del
  analista; el informe las agrupa en 0–90, 91–180, 181–360 y más de 360).
- **LIQUIDEZ MINIMA**: por concepto y mes, los costos y gastos que se pagan sí o sí cada mes
  (nómina y seguridad social, arriendos, servicios públicos, proveedores críticos, impuestos,
  obligaciones financieras) y la fila `TOTAL LIQUIDEZ MÍNIMA REQUERIDA`. El informe compara el
  recaudo del mes contra este total: excedente o déficit de caja.

Hasta que el formato quede confirmado y programado, esos indicadores salen como **N/D** en el
informe (el sistema nunca inventa un número).

## 4. Reglas que revisa el sistema al recibir un archivo

Rechazan la carga (nivel error):

1. Faltan hojas, títulos de sección o la fila `TOTAL RECAUDO`.
2. Hay texto donde debería haber un número (por ejemplo "N/A" o "-" en una celda de valor).
3. Filas repetidas con el mismo concepto y los mismos valores.
4. `TOTAL RECAUDO` no coincide con la suma de las tablas de recaudo.
5. El último mes con datos de INGRESOS no coincide con el periodo elegido al subir (ni más ni menos).
6. En PROVEEDORES: no hay encabezado NIT / PROVEEDORES con fechas, o no hay valores en el mes.

Quedan como aviso (no bloquean): secciones que llegan hasta un mes anterior (sus KPI quedan en
N/D ese mes), totales de fila que no cuadran con la suma, NIT repetidos o inválidos.

## 5. Qué se calcula con estos datos

KPI mensuales por empresa: ingresos, costos y gastos, excedente entre ingresos y costos/gastos,
% de costos sobre ingresos, total recaudo, eficiencia de recaudo, pagos, flujo neto de caja
operativo, cartera total, variación de cartera, concentración de cartera en los 5 mayores
deudores, ingresos y retiros de personal. Cada KPI muestra su estado (real, calculado, meta o N/D)
y se puede rastrear hasta la hoja, fila y columna del archivo.

Las **metas** por empresa, KPI y mes las define el analista; se cargan en **Administración → Metas**
(en COP millones o porcentaje). Sin meta, el indicador aparece "Sin meta definida" y sin semáforo.

## 6. Contacto

Dudas sobre el formato o rechazos que no se entiendan: escribir a Brian con el nombre del archivo,
la empresa y el mes. El mensaje de rechazo siempre dice qué pasó y cómo corregirlo.
