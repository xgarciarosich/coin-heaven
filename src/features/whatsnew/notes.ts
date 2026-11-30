/**
 * What each version brought, in the words someone using the app would use.
 * Shipped inside the app so it reads offline; shown once after an update.
 */
export interface Release {
  version: string;
  en: readonly string[];
  es: readonly string[];
}

export const RELEASES: readonly Release[] = [
  {
    version: "1.4.2",
    en: [
      "Clearer charts on the Cash flow overview. Month by month now shows what you kept each month, with money in and out written underneath and a line for your average.",
      "Year on year is a row per year: money in and out, a mark at last year's level, the change in percent, and what you kept.",
    ],
    es: [
      "Gráficos más claros en el resumen de Flujo de caja. Mes a mes muestra lo que te ha sobrado cada mes, con lo que entra y sale escrito debajo y una línea con tu media.",
      "Año a año es una fila por año: lo que entra y sale, una marca con el nivel del año anterior, el cambio en porcentaje y lo que te ha sobrado.",
    ],
  },
  {
    version: "1.4.1",
    en: [
      "Security updates: a newer SQLite and SQLCipher under your encrypted database, and a fix in the Excel reader so a damaged file can no longer crash an import.",
    ],
    es: [
      "Actualizaciones de seguridad: SQLite y SQLCipher más recientes bajo tu base de datos cifrada, y un arreglo en el lector de Excel para que un archivo dañado ya no pueda cerrar la importación.",
    ],
  },
  {
    version: "1.4.0",
    en: [
      "Your year: a full-screen look back at the year, one card at a time, plus a one-page picture to save. Open it with “Your 2026” next to the year on the Cash flow overview.",
      "Compare a month with another, a year with another, or this year so far with the same weeks last year. Click any amount to see the transactions behind it.",
      "Goals in Net worth: a target, an optional date, and the accounts that hold the money. The same money can't count towards two goals, and an opportunity can become one (“Save for this deposit”).",
      "The transaction manager is new: totals on top, one search box, rows grouped by day and details in a side panel. You can add transactions by hand, split one across categories and tag them.",
      "Categories have icons and colours, and picking one has search, with your recent choices first.",
      "“Worth a look” on the Cash flow overview points out categories running high, subscriptions that got dearer, budgets about to go over and cash sitting idle. “Got it” hides a note until its numbers change.",
      "“Upcoming” lists the recurring payments due in the next few weeks, and each one shows when its price changed.",
      "A monthly review in the transaction manager lists what's left to tidy up, with a link to where you do it.",
      "Net worth opens on the total, how it moved, and bars for what you own and owe.",
      "Smaller fixes: amounts always have thousands separators (€7.172, not €7172), placeholders show while figures load, the transaction list is tighter and chart dates are easier to read.",
      "This panel, which appears once after each update.",
    ],
    es: [
      "Tu año: un repaso del año a pantalla completa, tarjeta a tarjeta, y una imagen de una página para guardar. Se abre con «Tu 2026», junto al año en el resumen de Flujo de caja.",
      "Compara un mes con otro, un año con otro, o lo que va de año con las mismas semanas del año pasado. Pulsa cualquier importe para ver los movimientos que hay detrás.",
      "Metas en Patrimonio: un objetivo, una fecha si quieres y las cuentas que guardan el dinero. El mismo dinero no cuenta para dos metas, y una oportunidad puede convertirse en meta («Ahorrar para esta entrada»).",
      "Nuevo gestor de movimientos: totales arriba, una sola búsqueda, filas agrupadas por día y detalles en un panel lateral. Puedes añadir movimientos a mano, repartir uno entre categorías y etiquetarlos.",
      "Las categorías tienen icono y color, y al elegir una puedes buscar, con tus elecciones recientes primero.",
      "«Merece un vistazo», en el resumen de Flujo de caja, avisa de categorías disparadas, suscripciones que suben, presupuestos a punto de pasarse y dinero parado. «Entendido» oculta una nota hasta que cambian sus cifras.",
      "«Próximos» lista los pagos recurrentes de las próximas semanas, y cada uno muestra cuándo cambió su precio.",
      "Un repaso mensual en el gestor de movimientos con lo que queda por ordenar y un enlace a donde se hace.",
      "Patrimonio abre con el total, cómo ha cambiado y barras de lo que tienes y lo que debes.",
      "Arreglos pequeños: importes siempre con separador de miles (€7.172, no €7172), marcadores mientras cargan las cifras, una lista de movimientos más compacta y fechas más claras en los gráficos.",
      "Este panel, que aparece una vez después de cada actualización.",
    ],
  },
];

/** Compare "1.10.0" and "1.9.2" as versions, not as text. */
export function newer(a: string, b: string): boolean {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}
